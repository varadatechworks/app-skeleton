import {corsDecision,verifyCsrf,securityHeaders,readBodyLimited,newCorrelationId} from '../../modules/security/index.mjs';
import {safeApiError} from '../../modules/observability/index.mjs';

function cookieValue(header,name){for(const part of String(header??'').split(';')){const [key,...rest]=part.trim().split('=');if(key===name)return rest.join('=');}return null;}
function errorResponse(status,code,cid,headers,extra={}){const shaped=safeApiError({status,code,correlationId:cid});const out=new Headers(headers);out.set('cache-control','private, no-store');for(const [k,v] of Object.entries(extra))out.set(k,String(v));return new Response(JSON.stringify(shaped.body),{status:shaped.status,headers:out});}

/**
 * Fetch-standard server boundary for Node 20+, Next route handlers and compatible runtimes.
 * Rate limiting requires a caller-supplied client key derived from the socket/known ingress;
 * X-Forwarded-For is never read here.
 */
export function createSecureFetchHandler({verifyPrincipal,authorize,feature,action,handler,resolveTarget=()=>null,allowedMethods=['GET','HEAD','POST','PUT','PATCH','DELETE'],rateLimiter=null,resolveClientKey=null,rateLimitScope='api',authMode='bearer',expectedOrigin=null,allowedOrigins=[],production=false,contentSecurityPolicy=null,permissionsPolicy='camera=(self), microphone=(), geolocation=(self)',maxBodyBytes=1_000_000,logger=null}){
 if(typeof verifyPrincipal!=='function'||typeof authorize!=='function'||typeof handler!=='function'||!feature||!action||typeof resolveTarget!=='function'||!['bearer','cookie'].includes(authMode))throw new Error('Secure route configuration invalid');
 const methodSet=['GET','HEAD','POST','PUT','PATCH','DELETE'];if(!Array.isArray(allowedMethods)||!allowedMethods.length||allowedMethods.some(x=>!methodSet.includes(x))||new Set(allowedMethods).size!==allowedMethods.length)throw new Error('Route methods are invalid');
 if(rateLimiter&&(!resolveClientKey||typeof resolveClientKey!=='function'))throw new Error('Rate-limited routes require a trusted socket client-key resolver');
 if(authMode==='cookie'&&(!expectedOrigin||!Array.isArray(allowedOrigins)||!allowedOrigins.includes(expectedOrigin)))throw new Error('Cookie authentication requires an allowlisted exact expected origin');
 if(!Number.isSafeInteger(maxBodyBytes)||maxBodyBytes<1||maxBodyBytes>50_000_000)throw new Error('Request body limit is invalid');
 // Validate CORS configuration at startup, not on the first browser request.
 corsDecision({allowedOrigins,credentials:authMode==='cookie',production});
 const baseHeaders=securityHeaders({production,contentSecurityPolicy,permissionsPolicy});
 return async function secureRoute(request,context={}){
  const cid=newCorrelationId(),headers=new Headers({...baseHeaders,'content-type':'application/json','x-correlation-id':cid});
  const origin=request?.headers?.get?.('origin');
  let cors;try{cors=corsDecision({origin,allowedOrigins,credentials:authMode==='cookie',production});}catch{return errorResponse(500,'SECURITY_CONFIGURATION_ERROR',cid,headers);}
  if(!cors.allowed)return errorResponse(403,'ORIGIN_FORBIDDEN',cid,headers);
  for(const [key,value] of Object.entries(cors.headers))headers.set(key,value);
  if(request.method==='OPTIONS'){
   const requestedMethod=request.headers.get('access-control-request-method');
   const methods=allowedMethods;
   if(requestedMethod&&!methods.includes(requestedMethod.toUpperCase()))return errorResponse(403,'PREFLIGHT_METHOD_FORBIDDEN',cid,headers);
   const requestedHeaders=(request.headers.get('access-control-request-headers')??'').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean);
   if(requestedHeaders.some(x=>!['authorization','content-type','x-csrf-token'].includes(x)))return errorResponse(403,'PREFLIGHT_HEADER_FORBIDDEN',cid,headers);
   headers.set('access-control-allow-methods',methods.join(', '));
   headers.set('access-control-allow-headers','Authorization, Content-Type, X-CSRF-Token');
   headers.set('access-control-max-age','600');
   return new Response(null,{status:204,headers});
  }
  if(!allowedMethods.includes(request.method))return errorResponse(405,'METHOD_NOT_ALLOWED',cid,headers,{'allow':allowedMethods.join(', ')});
  if(rateLimiter){
   try{const key=await resolveClientKey(request,context);const result=await rateLimiter.consume({key,scope:rateLimitScope});if(!result.allowed)return errorResponse(429,'RATE_LIMITED',cid,headers,{'retry-after':result.retryAfterSeconds});}
   catch(error){if(error?.status===503)return errorResponse(503,'RATE_LIMIT_UNAVAILABLE',cid,headers);return errorResponse(503,'RATE_LIMIT_UNAVAILABLE',cid,headers);}
  }
  if(!verifyCsrf({method:request.method,authMode,origin,expectedOrigin,cookieToken:cookieValue(request.headers.get('cookie'),'csrf'),headerToken:request.headers.get('x-csrf-token')}))return errorResponse(403,'CSRF_REJECTED',cid,headers);
  let secureRequest=request;
  if(!['GET','HEAD','OPTIONS'].includes(request.method)){
   try{const body=await readBodyLimited(request,{maxBytes:maxBodyBytes});secureRequest=new Request(request.url,{method:request.method,headers:new Headers(request.headers),body:body.length?body:undefined,redirect:request.redirect,credentials:request.credentials,mode:request.mode,cache:request.cache,referrer:request.referrer,referrerPolicy:request.referrerPolicy,integrity:request.integrity,keepalive:request.keepalive,signal:request.signal});}
   catch(error){return errorResponse(error?.status===413?413:400,error?.code??'INVALID_BODY',cid,headers);}
  }
  let principal;try{principal=await verifyPrincipal(secureRequest);}catch(error){if(error?.status===401||error?.code==='UNAUTHORIZED')return errorResponse(401,'UNAUTHORIZED',cid,headers);logger?.error?.({correlationId:cid,errorType:error?.name??'Error'});return errorResponse(error?.status===503?503:500,'AUTHENTICATION_SERVICE_ERROR',cid,headers);}
  if(principal?.verified!==true)return errorResponse(401,'UNAUTHORIZED',cid,headers);
  let target;try{target=await resolveTarget(secureRequest,principal,context);}catch(error){logger?.error?.({correlationId:cid,errorType:error?.name??'Error'});return errorResponse(error?.status===503?503:500,'RESOURCE_RESOLUTION_ERROR',cid,headers);}
  try{if(await authorize(principal,feature,action,target)!==true)return errorResponse(403,'FORBIDDEN',cid,headers);}
  catch(error){logger?.error?.({correlationId:cid,errorType:error?.name??'Error'});return errorResponse(error?.status===503?503:500,'AUTHORIZATION_SERVICE_ERROR',cid,headers);}
  try{
   const result=await handler(secureRequest,principal,{...context,correlationId:cid,target});
   if(!(result instanceof Response))throw new Error('Secure route handler must return Response');
   const responseHeaders=new Headers(result.headers);
   // A route handler cannot weaken CORS or the security policy established at this boundary.
   for(const key of ['access-control-allow-origin','access-control-allow-credentials','access-control-allow-methods','access-control-allow-headers','access-control-expose-headers','content-security-policy','content-security-policy-report-only'])responseHeaders.delete(key);
   const contentType=result.headers.get('content-type')??headers.get('content-type');
   for(const [k,v] of headers)if(k!=='content-type')responseHeaders.set(k,v);
   if(contentType)responseHeaders.set('content-type',contentType);
   responseHeaders.set('cache-control','private, no-store');
   return new Response(result.body,{status:result.status,statusText:result.statusText,headers:responseHeaders});
  }catch(error){logger?.error?.({correlationId:cid,errorType:error?.name??'Error'});return errorResponse(500,'INTERNAL_ERROR',cid,headers);}
 };
}
