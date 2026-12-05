import {allowedSimple} from '../modules/authorization/index.mjs';
import {tenantContext} from '../modules/tenant/index.mjs';
import {calculateQuote} from '../modules/billing/index.mjs';
const c=tenantContext({mode:'shared_saas',tenantId:'t',verified:true});
const allowed:boolean=allowedSimple({roles:['ADMIN'],roleGrants:{ADMIN:{users:['view']}},resource:'users',action:'view'});
const total:number=calculateQuote({tenantId:c.tenantId,unitPriceMinor:100}).totalMinor;
void allowed;void total;

import {createJwtService,createPrincipalResolver,createAuthRateLimiter,assertProductionSecurityConfig} from '../modules/security/index.mjs';
import {createRefreshSessionManager} from '../modules/security/sessions.mjs';
const jwt=createJwtService({keys:{v1:'01234567890123456789012345678901'},activeKid:'v1',issuer:'test',audience:'test-api'});
const token:string=jwt.issueAccessToken({subject:'u',tenantId:'t',tokenVersion:0});
const resolver=createPrincipalResolver({jwt,loadPrincipal:async()=>({userId:'u',tenantId:'t',active:true,tokenVersion:0,roles:['ADMIN']})});
const sessions=createRefreshSessionManager({store:{} as any,issueAccessToken:claims=>jwt.issueAccessToken(claims)});
void token;void resolver;void sessions;void createAuthRateLimiter;void assertProductionSecurityConfig;
