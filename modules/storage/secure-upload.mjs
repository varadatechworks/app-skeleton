import {createHash,randomUUID} from 'node:crypto';
import {objectKey} from './index.mjs';

export function detectFileMimeType(content){
 if(!(Buffer.isBuffer(content)||content instanceof Uint8Array))throw new Error('File bytes required');
 const b=Buffer.from(content);
 if(b.length>=8&&b.subarray(0,8).equals(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a])))return 'image/png';
 if(b.length>=3&&b[0]===0xff&&b[1]===0xd8&&b[2]===0xff)return 'image/jpeg';
 if(b.length>=5&&b.subarray(0,5).toString('ascii')==='%PDF-')return 'application/pdf';
 if(b.length>=12&&b.subarray(0,4).toString('ascii')==='RIFF'&&b.subarray(8,12).toString('ascii')==='WEBP')return 'image/webp';
 return null;
}

export function validateUploadBytes({content,declaredMimeType},{maxBytes=10_000_000,allowedMimeTypes=['image/jpeg','image/png','image/webp','application/pdf']}={}){
 if(!(Buffer.isBuffer(content)||content instanceof Uint8Array)||content.byteLength<1||content.byteLength>maxBytes)throw new Error('Upload size is not allowed');
 const detectedMimeType=detectFileMimeType(content);
 if(!detectedMimeType||detectedMimeType!==declaredMimeType||!allowedMimeTypes.includes(detectedMimeType))throw new Error('File content does not match an allowed media type');
 const data=Buffer.from(content);
 return Object.freeze({sizeBytes:data.length,mimeType:detectedMimeType,sha256:createHash('sha256').update(data).digest('hex')});
}

/** Authorize against the owning business record, scan bytes, then write to private storage. */
export function createSecureUploadService({storage,scanner,authorize,record,maxBytes=10_000_000}){
 if(typeof storage?.putPrivate!=='function'||typeof storage?.deletePrivate!=='function'||typeof scanner?.scan!=='function'||typeof authorize!=='function'||typeof record!=='function')throw new Error('Private storage, malware scanner, entity authorizer and metadata store required');
 return Object.freeze({async upload({actor,entity,fileName,content,declaredMimeType}){
  if(actor?.verified!==true||!actor.userId||!actor.tenantId||!entity?.id||!entity?.type||entity.tenantId!==actor.tenantId)throw new Error('Document not found');
  if(await authorize(actor,entity,'upload')!==true)throw new Error('Document not found');
  const facts=validateUploadBytes({content,declaredMimeType},{maxBytes});
  const scan=await scanner.scan(content);
  if(scan?.status!=='clean')throw new Error('Upload did not pass malware scanning');
  // Validate the caller's filename, then add an unguessable suffix to prevent accidental overwrites.
  objectKey({tenantId:actor.tenantId,category:entity.type,id:entity.id,fileName});
  const uniqueName=`${randomUUID()}-${fileName.slice(0,80)}`;
  const key=objectKey({tenantId:actor.tenantId,category:entity.type,id:entity.id,fileName:uniqueName});
  await storage.putPrivate({key,content:Buffer.from(content),contentType:facts.mimeType,sha256:facts.sha256,private:true,ifNoneMatch:'*'});
  const metadata={id:randomUUID(),tenantId:actor.tenantId,ownerId:actor.userId,entityType:entity.type,entityId:entity.id,objectKey:key,mimeType:facts.mimeType,sizeBytes:facts.sizeBytes,sha256:facts.sha256,scanStatus:'clean'};
  try{await record(metadata);}catch(error){try{await storage.deletePrivate({key});}catch{}throw error;}
  const {objectKey:privateKey,...publicMetadata}=metadata;
  return Object.freeze(publicMetadata);
 }});
}

/** Return 404-style denial for both absent and unauthorized documents to avoid ID enumeration. */
export async function authorizeDocumentAccess({actor,document,authorize,action='download'}){
 if(actor?.verified!==true||!document?.id||!document?.tenantId||actor.tenantId!==document.tenantId||typeof authorize!=='function'||await authorize(actor,document,action)!==true)throw new Error('Document not found');
 return true;
}
