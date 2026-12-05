import {randomUUID} from 'node:crypto';
const safeCode=value=>typeof value==='string'&&/^[A-Z][A-Z0-9_]{1,63}$/.test(value)?value:'INTERNAL_ERROR';
/** Always generate correlation IDs on the server; never trust a caller-supplied header. */
export function correlationId(){return randomUUID();}
export function safeApiError({status=500,correlationId:cid,code='INTERNAL_ERROR'}={}){
 const messages={400:'Invalid request',401:'Please sign in',403:'You do not have permission',404:'Resource not found',405:'Method not allowed',408:'Request timed out',409:'Request conflicts with current state',413:'Request body is too large',415:'Unsupported media type',422:'Request validation failed',429:'Too many requests',500:'Something went wrong',502:'Upstream service failed',503:'Service temporarily unavailable',504:'Upstream service timed out'};
 const safeStatus=messages[status]?status:500;
 return {status:safeStatus,body:{error:safeCode(code),message:messages[safeStatus],correlationId:typeof cid==='string'&&/^[0-9a-f-]{36}$/i.test(cid)?cid:randomUUID()}};
}
export function requestTelemetry({correlationId:cid,method,path,status,durationMs}){
 if(typeof cid!=='string'||!/^[0-9a-f-]{36}$/i.test(cid)||!['GET','HEAD','POST','PATCH','PUT','DELETE','OPTIONS'].includes(method)||typeof path!=='string'||!path.startsWith('/')||!Number.isInteger(status)||status<100||status>599||!Number.isFinite(durationMs)||durationMs<0)throw new Error('Invalid request telemetry');
 const route=path.split(/[?#]/,1)[0].replace(/[\r\n\0-\x1f]/g,'').replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,':redacted').replace(/\b\+?[0-9][0-9 ()-]{7,}[0-9]\b/g,':redacted').slice(0,250);
 return {correlationId:cid,method,path:route,status,durationMs:Math.min(600000,Math.round(durationMs)),at:new Date().toISOString()};
}
