import { randomBytes, scryptSync, timingSafeEqual, createHmac, createHash } from 'node:crypto';

export function hashPassword(password) {
  const salt=randomBytes(16).toString('hex');
  return `${salt}:${scryptSync(password,salt,64).toString('hex')}`;
}
export function verifyPassword(password,stored) {
  const [salt,hash]=stored.split(':');
  const supplied=scryptSync(password,salt,64);
  return hash?.length===128 && timingSafeEqual(supplied,Buffer.from(hash,'hex'));
}
export const digest = value => createHash('sha256').update(value).digest('hex');
export const opaque = () => randomBytes(24).toString('hex');
const b64 = value => Buffer.from(JSON.stringify(value)).toString('base64url');
export function signJWT(user,secret,now,remember=false) {
  const payload={sub:user.id,role:user.role,ver:user.token_version,iat:Math.floor(now/1000),exp:Math.floor(now/1000)+(remember?604800:28800)};
  const data=`${b64({alg:'HS256',typ:'JWT'})}.${b64(payload)}`;
  return `${data}.${createHmac('sha256',secret).update(data).digest('base64url')}`;
}
export function verifyJWT(token,secret,now) {
  try {
    const parts=token.split('.');
    if(parts.length!==3) return null;
    const data=parts.slice(0,2).join('.');
    const expected=createHmac('sha256',secret).update(data).digest();
    const signature=Buffer.from(parts[2],'base64url');
    if(signature.length!==expected.length || !timingSafeEqual(signature,expected)) return null;
    const header=JSON.parse(Buffer.from(parts[0],'base64url'));
    const payload=JSON.parse(Buffer.from(parts[1],'base64url'));
    return header.alg==='HS256' && payload.exp>now/1000 && Number.isInteger(payload.sub)?payload:null;
  } catch {return null;}
}
