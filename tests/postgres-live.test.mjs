import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createPgIdempotencyStore} from '../adapters/postgres/idempotency.mjs';
import {createPgSecurityStore} from '../adapters/postgres/security-store.mjs';
import {createRefreshSessionManager} from '../modules/security/sessions.mjs';
import {createAuthRateLimiter} from '../modules/security/index.mjs';
import {createOtpManager} from '../modules/security/otp.mjs';

const migration=path=>readFile(new URL('../sql/postgres/'+path,import.meta.url),'utf8');
test('real PostgreSQL migrations, tenant RLS, idempotency, refresh replay, OTP and shared throttling',{skip:!process.env.SKELETON_PG_TEST_URL},async()=>{
 const pg=await import('pg'),Pool=pg.Pool??pg.default.Pool;
 const admin=new Pool({connectionString:process.env.SKELETON_PG_TEST_URL});let pool;
 try{
  await admin.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public; GRANT ALL ON SCHEMA public TO postgres; GRANT ALL ON SCHEMA public TO public');
  for(const file of ['0001_core.sql','0002_payments.sql','0003_idempotency.sql','0004_outbox_leases.sql','0005_security_sessions.sql'])await admin.query(await migration(file));
  await admin.query("DO $$ BEGIN IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='skeleton_ci_app') THEN CREATE ROLE skeleton_ci_app LOGIN PASSWORD 'ci_local_only'; END IF; END $$");
  await admin.query("ALTER ROLE skeleton_ci_app LOGIN PASSWORD 'ci_local_only' NOSUPERUSER NOBYPASSRLS");
  await admin.query('GRANT USAGE ON SCHEMA public TO skeleton_ci_app');
  await admin.query('GRANT SELECT,INSERT,UPDATE ON skeleton_idempotency TO skeleton_ci_app');
  await admin.query('GRANT SELECT,UPDATE ON app_users TO skeleton_ci_app');
  await admin.query('GRANT SELECT,INSERT,UPDATE ON skeleton_refresh_sessions,skeleton_otp_challenges TO skeleton_ci_app');
  await admin.query('GRANT SELECT,INSERT ON skeleton_refresh_lookup TO skeleton_ci_app');
  await admin.query('GRANT SELECT,INSERT,UPDATE,DELETE ON skeleton_auth_rate_limits TO skeleton_ci_app');
  await admin.query("INSERT INTO tenants(id,name,deployment_mode) VALUES('tenant_a','Tenant A','shared_saas'),('tenant_b','Tenant B','shared_saas')");
  await admin.query("INSERT INTO app_users(id,tenant_id,email,display_name,status,token_version) VALUES('user_a','tenant_a','a@example.test','User A','active',0),('user_b','tenant_b','b@example.test','User B','active',0)");
  const role=await admin.query("SELECT rolsuper,rolbypassrls FROM pg_roles WHERE rolname='skeleton_ci_app'");assert.equal(role.rows[0].rolsuper,false);assert.equal(role.rows[0].rolbypassrls,false);
  const appUrl=new URL(process.env.SKELETON_PG_TEST_URL);appUrl.username='skeleton_ci_app';appUrl.password='ci_local_only';pool=new Pool({connectionString:appUrl.toString(),max:10});

  // Existing durable idempotency contract remains transaction-bound and tenant isolated.
  const a=createPgIdempotencyStore(pool,{verified:true,tenantId:'tenant_a'});let executions=0;
  const outcomes=await Promise.all(Array.from({length:8},()=>a.runOnce('same-event',async client=>{executions++;await client.query('SELECT pg_sleep(0.02)');return {effect:executions};})));
  assert.equal(executions,1);assert.ok(outcomes.every(x=>x.effect===1));
  const b=createPgIdempotencyStore(pool,{verified:true,tenantId:'tenant_b'});assert.deepEqual(await b.runOnce('same-event',async()=>({effect:'tenantB'})),{effect:'tenantB'});
  await assert.rejects(()=>a.runOnce('will-rollback',async()=>{throw new Error('failure');}),/failure/);assert.deepEqual(await a.runOnce('will-rollback',async()=>({effect:'after-rollback'})),{effect:'after-rollback'});

  // The real refresh adapter hashes credentials, rotates once, and invalidates the family on replay.
  const security=createPgSecurityStore(pool),sessions=createRefreshSessionManager({store:security,issueAccessToken:async x=>`access:${x.subject}:${x.tokenVersion}`});
  const first=await sessions.create({userId:'user_a',tenantId:'tenant_a',tokenVersion:0});const second=await sessions.rotate(first.refreshToken);assert.equal(second.accessToken,'access:user_a:0');
  await assert.rejects(()=>sessions.rotate(first.refreshToken),/invalid or expired/);
  const version=await admin.query("SELECT token_version FROM app_users WHERE tenant_id='tenant_a' AND id='user_a'");assert.equal(version.rows[0].token_version,1);
  await assert.rejects(()=>sessions.rotate(second.refreshToken),/invalid or expired/);

  // Shared rate-limit buckets and one-time OTP storage are exercised using the same database.
  const limiter=createAuthRateLimiter({store:security,keySecret:'test-only rate limit secret with more than thirty two bytes',limit:2,windowSeconds:60});
  assert.equal((await limiter.consume({key:'198.51.100.10',scope:'login'})).allowed,true);
  assert.equal((await limiter.consume({key:'198.51.100.10',scope:'login'})).allowed,true);
  assert.equal((await limiter.consume({key:'198.51.100.10',scope:'login'})).allowed,false);
  let sent;const otp=createOtpManager({store:security,rateLimiter:limiter,secret:'test-only OTP HMAC secret with more than thirty two bytes',send:async x=>{sent=x;}});
  await otp.issue({tenantId:'tenant_a',userId:'user_a',purpose:'mfa_step_up',destination:'a@example.test'});
  assert.equal(await otp.verify({tenantId:'tenant_a',userId:'user_a',purpose:'mfa_step_up',code:sent.code}),true);
  await assert.rejects(()=>otp.verify({tenantId:'tenant_a',userId:'user_a',purpose:'mfa_step_up',code:sent.code}));

  // RLS is forced: the non-owner role sees no tenant data without server-set tenant context.
  const appClient=await pool.connect();try{const none=await appClient.query('SELECT * FROM skeleton_refresh_sessions');assert.equal(none.rowCount,0);await appClient.query('BEGIN');await appClient.query("SELECT set_config('app.tenant_id','tenant_b',true)");const hidden=await appClient.query("SELECT * FROM skeleton_refresh_sessions WHERE tenant_id='tenant_a'");assert.equal(hidden.rowCount,0);await appClient.query('ROLLBACK');}finally{appClient.release();}
 }finally{if(pool)await pool.end();await admin.end();}
});
