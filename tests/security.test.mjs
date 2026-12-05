import test from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';
import {createJwtService,createPrincipalResolver,resolveClientAddress,createAuthRateLimiter,corsDecision,verifyCsrf,securityHeaders,readBodyLimited,assertPasswordPolicy,assertProductionSecurityConfig} from '../modules/security/index.mjs';
const secret='a distinct high entropy test secret that is longer than thirty two bytes';
const makeJwt=(clock=()=>Date.now())=>createJwtService({keys:{k1:secret},activeKid:'k1',issuer:'test-issuer',audience:'test-api',clock});

test('JWT validates signature, key id, issuer, audience and lifetime; roles are not trusted from claims',()=>{
 let now=Date.now();const jwt=makeJwt(()=>now);const token=jwt.issueAccessToken({subject:'u1',tenantId:'t1',tokenVersion:2});assert.equal(jwt.verify(token).tokenVersion,2);
 const [h,p,s]=token.split('.');const changed=h+'.'+Buffer.from(JSON.stringify({iss:'other'})).toString('base64url')+'.'+s;assert.throws(()=>jwt.verify(changed));
 assert.throws(()=>jwt.verify(token.slice(0,-1)+'A'));
 now+=631_000;assert.throws(()=>jwt.verify(token));
 assert.throws(()=>createJwtService({keys:{k:'short'},activeKid:'k',issuer:'i',audience:'a'}));
});

test('principal resolver reloads active account, tenant membership, token version and current roles',async()=>{
 const jwt=makeJwt(),token=jwt.issueAccessToken({subject:'u1',tenantId:'t1',tokenVersion:3});
 const resolve=createPrincipalResolver({jwt,loadPrincipal:async()=>({userId:'u1',tenantId:'t1',tokenVersion:3,active:true,roles:['ADMIN','CUSTOMER','bad role']})});
 const actor=await resolve({headers:{authorization:'Bearer '+token}});assert.deepEqual(actor.roles,['ADMIN','CUSTOMER']);assert.equal(actor.verified,true);
 const stale=createPrincipalResolver({jwt,loadPrincipal:async()=>({userId:'u1',tenantId:'t1',tokenVersion:2,active:true,roles:['SUPER_ADMIN']})});await assert.rejects(()=>stale({headers:{authorization:'Bearer '+token}}));
 const inactive=createPrincipalResolver({jwt,loadPrincipal:async()=>({userId:'u1',tenantId:'t1',tokenVersion:3,active:false,roles:['ADMIN']})});await assert.rejects(()=>inactive({headers:{authorization:'Bearer '+token}}));
});

test('trusted proxy resolver ignores spoofed X-Forwarded-For unless peer is trusted',()=>{
 assert.equal(resolveClientAddress({remoteAddress:'198.51.100.2',forwardedFor:'203.0.113.9',trustedProxyAddresses:['10.0.0.1']}),'198.51.100.2');
 assert.equal(resolveClientAddress({remoteAddress:'10.0.0.1',forwardedFor:'203.0.113.9, 10.0.0.2',trustedProxyAddresses:['10.0.0.1','10.0.0.2']}),'203.0.113.9');
 assert.equal(resolveClientAddress({remoteAddress:'10.0.0.1',forwardedFor:'invalid',trustedProxyAddresses:['10.0.0.1']}),'10.0.0.1');
});

test('shared auth rate limiter stores HMAC digests and fails closed on store outage',async()=>{
 const seen=[];let now=120_000;const limiter=createAuthRateLimiter({store:{incrementRateLimit:async x=>{seen.push(x);return seen.length;}},keySecret:secret,limit:2,windowSeconds:60,clock:()=>now});
 assert.equal((await limiter.consume({key:'198.51.100.2',scope:'login'})).allowed,true);assert.equal((await limiter.consume({key:'198.51.100.2',scope:'login'})).allowed,true);assert.equal((await limiter.consume({key:'198.51.100.2',scope:'login'})).allowed,false);assert.match(seen[0].keyDigest,/^[a-f0-9]{64}$/);assert.equal(seen[0].keyDigest.includes('198.51.100.2'),false);
 const broken=createAuthRateLimiter({store:{incrementRateLimit:async()=>{throw Error('db unavailable');}},keySecret:secret});await assert.rejects(()=>broken.consume({key:'client',scope:'login'}),e=>e.status===503);
});

test('CORS requires exact allowlisted HTTPS origin and rejects wildcard configuration',()=>{
 assert.equal(corsDecision({origin:'https://app.example.com',allowedOrigins:['https://app.example.com'],production:true}).allowed,true);
 assert.equal(corsDecision({origin:'https://evil.example',allowedOrigins:['https://app.example.com'],production:true}).allowed,false);
 assert.throws(()=>corsDecision({origin:'http://app.example.com',allowedOrigins:['http://app.example.com'],production:true}));
 assert.throws(()=>corsDecision({origin:'https://a',allowedOrigins:['*']}));
});

test('cookie sessions require origin and double-submit CSRF; bearer APIs do not',()=>{
 assert.equal(verifyCsrf({method:'POST',authMode:'cookie',origin:'https://app.example',expectedOrigin:'https://app.example',cookieToken:'abc',headerToken:'abc'}),true);
 assert.equal(verifyCsrf({method:'POST',authMode:'cookie',origin:'https://evil.example',expectedOrigin:'https://app.example',cookieToken:'abc',headerToken:'abc'}),false);
 assert.equal(verifyCsrf({method:'DELETE',authMode:'cookie',origin:'https://app.example',expectedOrigin:'https://app.example',cookieToken:'abc',headerToken:'abd'}),false);
 assert.equal(verifyCsrf({method:'POST',authMode:'bearer'}),true);
});

test('security headers add HSTS only in production and CSP is opt-in',()=>{
 const dev=securityHeaders();assert.equal(dev['x-content-type-options'],'nosniff');assert.match(dev['permissions-policy'],/geolocation=\(self\)/);assert.equal(dev['cross-origin-opener-policy'],'same-origin-allow-popups');assert.equal(dev['strict-transport-security'],undefined);
 const prod=securityHeaders({production:true,contentSecurityPolicy:"default-src 'self'"});assert.match(prod['strict-transport-security'],/max-age/);assert.ok(prod['content-security-policy-report-only']);
});

test('request body reader enforces content-length and streamed byte ceilings',async()=>{
 assert.equal((await readBodyLimited(new Request('https://x.test',{method:'POST',body:'abc'}),{maxBytes:3})).toString(),'abc');
 await assert.rejects(()=>readBodyLimited(new Request('https://x.test',{method:'POST',headers:{'content-length':'9'},body:'abc'}),{maxBytes:3}),e=>e.status===413);
 await assert.rejects(()=>readBodyLimited(new Request('https://x.test',{method:'POST',body:'abcd'}),{maxBytes:3}),e=>e.status===413);
});

test('password and production startup policies fail closed',()=>{
 assert.equal(assertPasswordPolicy('correct horse battery staple!'),true);assert.throws(()=>assertPasswordPolicy('short'));
 assert.equal(assertProductionSecurityConfig({jwtKeys:{k1:secret},rateLimitSecret:'a separate rate limit HMAC secret with more than thirty two bytes',otpSecret:'another independent OTP secret with more than thirty two bytes',allowedOrigins:['https://app.example.com'],uploadsEnabled:true,malwareScanEnabled:true,trustedProxyAddresses:['10.0.0.1']}),true);
 assert.throws(()=>assertProductionSecurityConfig({jwtKeys:{k1:secret},rateLimitSecret:secret,otpSecret:'another independent OTP secret with more than thirty two bytes',allowedOrigins:['*']}));
 assert.throws(()=>assertProductionSecurityConfig({jwtKeys:{k1:secret},rateLimitSecret:'a separate rate limit HMAC secret with more than thirty two bytes',otpSecret:'another independent OTP secret with more than thirty two bytes',configEncryptionEnabled:true,allowedOrigins:['https://app.example.com']}));
 assert.throws(()=>assertProductionSecurityConfig({jwtKeys:{k1:secret},rateLimitSecret:'a separate rate limit HMAC secret with more than thirty two bytes',otpSecret:'another independent OTP secret with more than thirty two bytes',configEncryptionEnabled:true,configEncryptionSecret:secret,allowedOrigins:['https://app.example.com']}));
});
