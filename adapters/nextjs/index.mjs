import {createSecureFetchHandler} from '../node-http/secure-handler.mjs';
/** Next.js App Router adapter; security controls are applied to success and error responses. */
export function createNextRoute({verifyPrincipal,authorize,feature,action,handler,...security}){
 return createSecureFetchHandler({verifyPrincipal,authorize,feature,action,handler,...security});
}
