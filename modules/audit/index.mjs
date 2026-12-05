const SECRET_KEY=/(password|passcode|otp|token|authorization|cookie|secret|credential|signature|pan|aadhaar|card|cvv|cvc|api.?key|refresh|email|recipient|contact|phone|mobile|address|latitude|longitude|gps|ip.?address|bank|account.?number|ifsc|upi|birth|dob|ssn|raw.?body|presigned|signed.?url|document.?content|file.?content)/i;
const VALUE_PATTERNS=[
 [/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi,'Bearer [REDACTED]'],
 [/\b(?:rzp|sk|pk)_(?:live|test)_[A-Za-z0-9_-]+\b/gi,'[REDACTED_PROVIDER_KEY]'],
 [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,'[REDACTED_JWT]'],
 [/\b(password|passcode|otp|token|secret|api[_-]?key)\s*[:=]\s*[^\s,;]+/gi,'$1=[REDACTED]']
];
export function redact(value,depth=0,seen=new WeakSet()){
 if(depth>6)return '[MAX_DEPTH]';
 if(Array.isArray(value))return value.slice(0,200).map(v=>redact(v,depth+1,seen));
 if(value&&typeof value==='object'&&!(value instanceof Date)){
  if(seen.has(value))return '[CIRCULAR]';seen.add(value);
  const out=Object.fromEntries(Object.entries(value).slice(0,200).map(([key,v])=>[key,SECRET_KEY.test(key)?'[REDACTED]':redact(v,depth+1,seen)]));
  seen.delete(value);return out;
 }
 if(typeof value==='string'){
  let result=value.length>2000?value.slice(0,2000)+'[TRUNCATED]':value;
  for(const [pattern,replacement] of VALUE_PATTERNS)result=result.replace(pattern,replacement);
  return result;
 }
 return value;
}
export function createAuditEvent({id,tenantId,actorId,action,resource,resourceId,outcome='success',metadata={},location=null,occurredAt=new Date().toISOString(),correlationId}){
 const code=/^[a-z][a-z0-9_.:-]{1,99}$/;
 if(!id||!tenantId||!actorId||!code.test(action)||!code.test(resource)||!correlationId||!['success','failure','denied'].includes(outcome)||!Number.isFinite(Date.parse(occurredAt))||!metadata||typeof metadata!=='object')throw new Error('Invalid audit event');
 return Object.freeze({id,tenantId,actorId,action,resource,resourceId:resourceId??null,outcome,metadata:redact(metadata),location:location?redact(location):null,occurredAt,correlationId});
}
export async function appendAudit(store,event){if(typeof store?.append!=='function'||!event?.tenantId||!event?.id)throw new Error('Append-only audit store required');return store.append(event);}
