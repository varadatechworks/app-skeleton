export function createJwtService(options:{keys:Record<string,string>;activeKid:string;issuer:string;audience:string;accessTokenSeconds?:number;clock?:()=>number;clockToleranceSeconds?:number}):{issueAccessToken(input:{subject:string;tenantId:string;tokenVersion?:number;expiresInSeconds?:number}):string;verify(token:string):{subject:string;tenantId:string;tokenVersion:number;issuedAt:number;expiresAt:number;tokenId:string}};
export function createPrincipalResolver(options:{jwt:{verify(token:string):any};loadPrincipal(input:{userId:string;tenantId:string}):Promise<any>}): (request:any)=>Promise<any>;
export function resolveClientAddress(input:{remoteAddress:string;forwardedFor?:string;trustedProxyAddresses?:string[]}):string;
export function createAuthRateLimiter(options:{store:{incrementRateLimit(input:{keyDigest:string;windowStart:number}):Promise<number>};keySecret:string;limit?:number;windowSeconds?:number;clock?:()=>number}):{consume(input:{key:string;scope:string}):Promise<any>};
export function corsDecision(input:{origin?:string;allowedOrigins:string[];credentials?:boolean;production?:boolean}):{allowed:boolean;headers:Record<string,string>};
export function verifyCsrf(input:{method:string;authMode?:'bearer'|'cookie';origin?:string;expectedOrigin?:string;cookieToken?:string;headerToken?:string}):boolean;
export function securityHeaders(input?:{production?:boolean;contentSecurityPolicy?:string|null;cspMode?:'report-only'|'enforce';hstsMaxAge?:number;hstsIncludeSubdomains?:boolean;permissionsPolicy?:string}):Record<string,string>;
export function readBodyLimited(request:Request,options?:{maxBytes?:number}):Promise<Buffer>;
export function assertPasswordPolicy(password:string):true;
export function assertProductionSecurityConfig(input:{jwtKeys:Record<string,string>;rateLimitSecret:string;otpSecret:string;configEncryptionSecret?:string;configEncryptionEnabled?:boolean;allowedOrigins:string[];uploadsEnabled?:boolean;malwareScanEnabled?:boolean;trustedProxyAddresses?:string[]}):true;
export const newCorrelationId:()=>string;

export class AuthenticationError extends Error {status:401;code:'UNAUTHORIZED'};
