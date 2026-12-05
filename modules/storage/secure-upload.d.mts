export function detectFileMimeType(content:Uint8Array):string|null;
export function validateUploadBytes(input:{content:Uint8Array;declaredMimeType:string},options?:{maxBytes?:number;allowedMimeTypes?:string[]}):{sizeBytes:number;mimeType:string;sha256:string};
export function createSecureUploadService(options:{storage:any;scanner:{scan(content:Uint8Array):Promise<{status:string}>};authorize(actor:any,entity:any,action:string):Promise<boolean>|boolean;record(metadata:any):Promise<void>;maxBytes?:number}):{upload(input:{actor:any;entity:any;fileName:string;content:Uint8Array;declaredMimeType:string}):Promise<any>};
export function authorizeDocumentAccess(input:{actor:any;document:any;authorize(actor:any,document:any,action:string):Promise<boolean>|boolean;action?:string}):Promise<true>;
