import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { dirname, join, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDatabase, seed, secretFor } from './database.js';
import { ChargeSpot, AppError, ensure, publicUser, text } from './service.js';
import { signJWT, verifyJWT, hashPassword } from './security.js';

const project=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const escape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const csv=value=>`"${String(value).replaceAll('"','""')}"`;
export function createApp(options={}) {
  const dataDir=resolve(options.dataDir||process.env.DATA_DIR||join(project,'data'));
  const production=options.production??process.env.NODE_ENV==='production';
  const db=openDatabase(options.database||join(dataDir,'chargespot.sqlite'));
  if(!production&&options.seed!==false)seed(db);
  if(production&&!db.prepare('SELECT id FROM users LIMIT 1').get()){
    ensure(process.env.ADMIN_EMAIL&&process.env.ADMIN_PASSWORD&&process.env.ADMIN_PHONE,'Set ADMIN_EMAIL, ADMIN_PASSWORD and ADMIN_PHONE on first production startup.');
    db.prepare("INSERT INTO users(name,email,phone,password,role,created_at) VALUES('Administrator',?,?,?,'admin',?)").run(process.env.ADMIN_EMAIL,process.env.ADMIN_PHONE,hashPassword(process.env.ADMIN_PASSWORD),Date.now());
  }
  const secret=options.secret||process.env.JWT_SECRET||secretFor(dataDir);
  const service=new ChargeSpot(db,{dataDir,...options});
  const sessions=options.rateLimits||new Map();
  const send=(res,status,body,headers={})=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...headers});res.end(typeof body==='string'||Buffer.isBuffer(body)?body:JSON.stringify(body));};
  const cookie=(token,remember)=>`chargespot=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${token?(remember?604800:28800):0}${(options.secureCookies??production)?'; Secure':''}`;
  const authenticate=req=>{
    const bearer=req.headers.authorization?.startsWith('Bearer ')?req.headers.authorization.slice(7):null;
    const token=bearer||req.headers.cookie?.split(';').map(s=>s.trim()).find(s=>s.startsWith('chargespot='))?.slice(11);
    const p=token&&verifyJWT(token,secret,Date.now());ensure(p,'Sign in to continue.',401);const u=service.user(p.sub);
    ensure(u.status==='active'&&u.token_version===p.ver&&u.role===p.role,'Your session has ended. Sign in again.',401);return u;
  };
  const readBody=async req=>{let value='',size=0;for await(const part of req){size+=part.length;ensure(size<=65536,'Request is too large.',413);value+=part;}if(!value)return {};ensure(req.headers['content-type']?.includes('application/json'),'Send JSON content.',415);try{return JSON.parse(value);}catch{throw new AppError('Request body is not valid JSON.');}};
  const server=createServer(async(req,res)=>{
    res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','strict-origin-when-cross-origin');res.setHeader('X-Frame-Options','DENY');res.setHeader('Permissions-Policy','geolocation=(self), camera=(), microphone=()');
    res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' https://unpkg.com; style-src 'self' 'unsafe-inline' https://unpkg.com; img-src 'self' data: https://*.basemaps.cartocdn.com https://*.tile.openstreetmap.org https://unpkg.com; connect-src 'self'; frame-src https://www.openstreetmap.org; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'");
    if(production)res.setHeader('Strict-Transport-Security','max-age=31536000');
    try{
      const url=new URL(req.url,'http://localhost'),path=url.pathname,method=req.method;
      if(!path.startsWith('/api/')){
        ensure(method==='GET'||method==='HEAD','Method not allowed.',405);
        const relative=path==='/'?'index.html':decodeURIComponent(path).slice(1),file=resolve(project,'public',relative);
        ensure(file.startsWith(resolve(project,'public')+'/')||file.startsWith(resolve(project,'public')+'\\'),'File not found.',404);
        ensure(existsSync(file)&&statSync(file).isFile(),'File not found.',404);
        const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'}[extname(file)]||'application/octet-stream';
        return send(res,200,method==='HEAD'?'':readFileSync(file),{'Content-Type':mime});
      }
      const mutate=!['GET','HEAD'].includes(method);
      if(mutate){ensure(req.headers['x-chargespot-request']==='1','Request verification failed.',403);if(req.headers.origin)ensure(new URL(req.headers.origin).host===req.headers.host,'Origin not allowed.',403);}
      const b=mutate?await readBody(req):{},q=Object.fromEntries(url.searchParams);
      const limitKey=`${req.socket.remoteAddress}:${path}`;
      if(['/api/auth/login','/api/auth/register','/api/auth/recover','/api/auth/resend'].includes(path)){
        const record=sessions.get(limitKey)||{count:0,until:Date.now()+15*60000};if(record.until<Date.now()){record.count=0;record.until=Date.now()+15*60000;}record.count++;sessions.set(limitKey,record);ensure(record.count<50,'Too many attempts. Try again later.',429);
      }
      if(path==='/api/health'&&method==='GET')return send(res,200,{status:'ok'});
      if(path==='/api/auth/login'&&method==='POST'){const u=service.login(b);return send(res,200,{user:publicUser(u)},{'Set-Cookie':cookie(signJWT(u,secret,Date.now(),b.remember===true),b.remember===true)});}
      if(path==='/api/auth/register'&&method==='POST'){ensure(!production,'Public registration requires a configured email delivery adapter in production.',503);return send(res,201,service.register(b));}
      if(path==='/api/auth/verify'&&method==='POST'){const u=service.verify(b.token);return send(res,200,{user:u},{'Set-Cookie':cookie(signJWT(service.user(u.id),secret,Date.now()),false)});}
      if(path==='/api/auth/recover'&&method==='POST'){ensure(!production,'Password recovery requires a configured email delivery adapter.',503);return send(res,200,service.recover(b));}
      if(path==='/api/auth/resend'&&method==='POST'){ensure(!production,'Verification delivery adapter is not configured.',503);return send(res,200,service.recover(b,'verify'));}
      if(path==='/api/auth/reset'&&method==='POST')return send(res,200,service.reset(b));
      const u=authenticate(req);
      if(path==='/api/auth/logout'&&method==='POST'){service.run('UPDATE users SET token_version=token_version+1 WHERE id=?',u.id);return send(res,200,{message:'Signed out.'},{'Set-Cookie':cookie('',false)});}
      if(path==='/api/state'&&method==='GET'){service.tick();return send(res,200,{user:publicUser(service.user(u.id)),now:service.now(),config:service.config,prototype:!production,vehicles:service.all('SELECT * FROM vehicles WHERE user_id=?',u.id),methods:service.all('SELECT * FROM methods WHERE user_id=?',u.id),notifications:service.all('SELECT * FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT 100',u.id),...service.history(u)});}
      if(path==='/api/profile'&&method==='PUT')return send(res,200,service.updateProfile(u,b));
      if(path==='/api/vehicles'&&method==='POST')return send(res,201,service.vehicle(u,b));
      let m=path.match(/^\/api\/vehicles\/(\d+)$/);
      if(m&&method==='PUT')return send(res,200,service.vehicle(u,b,m[1]));
      if(m&&method==='DELETE'){service.own('vehicles',Number(m[1]),u);ensure(!service.one('SELECT id FROM reservations WHERE vehicle_id=?',Number(m[1])),'A vehicle with booking history must be retained.');service.run('DELETE FROM vehicles WHERE id=?',Number(m[1]));return send(res,200,{message:'Vehicle removed.'});}
      if(path==='/api/methods'&&method==='POST')return send(res,201,service.method(u,b));
      m=path.match(/^\/api\/methods\/(\d+)$/);if(m&&method==='DELETE'){service.own('methods',Number(m[1]),u);service.run('DELETE FROM methods WHERE id=?',Number(m[1]));return send(res,200,{message:'Test method removed.'});}
      if(path==='/api/stations'&&method==='GET')return send(res,200,service.stations(u,q));
      if(path==='/api/geocode'&&method==='GET'){
        const query=text(q.q,'Address',3,200);const local=service.all('SELECT name,address,lat,lng FROM stations').filter(s=>`${s.name} ${s.address}`.toLowerCase().includes(query.toLowerCase()));if(local.length)return send(res,200,local);
        try{const result=await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}&limit=4&countrycodes=sa`,{headers:{'User-Agent':'ChargeSpot-Student-Prototype/1.0'},signal:AbortSignal.timeout(2500)});ensure(result.ok,'Address lookup unavailable.',503);const data=await result.json();return send(res,200,data.map(p=>({name:p.display_name,address:p.display_name,lat:Number(p.lat),lng:Number(p.lon)})));}catch{return send(res,503,{error:'Address lookup is unavailable. Use a listed Riyadh area, device location, or manual coordinates.'});}
      }
      if(path==='/api/reservations'&&method==='POST')return send(res,201,service.reserve(u,b));
      m=path.match(/^\/api\/reservations\/([^/]+)(?:\/(cancel|checkin))?$/);
      if(m&&method==='PUT'&&!m[2])return send(res,200,service.reserve(u,b,m[1]));
      if(m&&method==='POST'&&m[2]==='cancel')return send(res,200,service.cancel(u,m[1]));
      if(m&&method==='POST'&&m[2]==='checkin')return send(res,200,service.checkin(u,m[1],b));
      m=path.match(/^\/api\/sessions\/([^/]+)\/(stop|pay|dispute|extend)$/);
      if(m&&method==='POST'){
        if(m[2]==='stop')return send(res,200,service.stop(u,m[1]));if(m[2]==='pay')return send(res,200,service.pay(u,m[1],b));if(m[2]==='extend')return send(res,200,service.extend(u,m[1],b));
        const s=service.own('sessions',m[1],u);ensure(s.status==='unpaid','Only unpaid sessions can be disputed.');const reason=text(b.reason,'Dispute reason',5,300);service.tx(()=>{service.run('UPDATE sessions SET disputed=1 WHERE id=?',s.id);service.audit(u.id,'payment.disputed',s.id,{reason});});return send(res,200,{message:'Dispute sent to administrator. Payment is paused.'});
      }
      m=path.match(/^\/api\/receipts\/([^/]+)$/);
      if(m&&method==='GET'){const payment=service.own('payments',m[1],u);ensure(payment.status==='paid','Payment has not succeeded.');const session=service.own('sessions',payment.session_id,u);const c=service.charger(session.charger_id);return send(res,200,`<!doctype html><html><meta charset="utf-8"><title>ChargeSpot Receipt</title><body style="font:16px system-ui;max-width:640px;margin:60px auto;padding:24px"><h1>ChargeSpot</h1><h2>Simulated payment receipt</h2><p>${escape(payment.id)}</p><p>${escape(u.name)} · ${escape(u.email)}</p><p>${escape(c.station_name)} · ${escape(c.label)}</p><hr><p>Energy: ${session.energy.toFixed(3)} kWh</p><p>Tariff: SAR ${(session.tariff/100).toFixed(2)}/kWh</p><h2>Total: SAR ${(payment.amount/100).toFixed(2)}</h2><p>Test method ending ${escape(payment.last4)}</p><p>${escape(new Date(payment.created_at).toLocaleString('en-GB',{timeZone:'Asia/Riyadh'}))} (Riyadh)</p><hr><p>No real money was transferred.</p></body></html>`,{'Content-Type':'text/html; charset=utf-8','Content-Disposition':`attachment; filename="receipt-${payment.id}.html"`});}
      if(path==='/api/notifications/read'&&method==='POST'){service.run('UPDATE notifications SET read=1 WHERE user_id=?',u.id);return send(res,200,{message:'Notifications marked read.'});}
      if(path.startsWith('/api/admin/')){
        service.admin(u);
        if(path==='/api/admin/dashboard'&&method==='GET')return send(res,200,service.dashboard(u));
        if(path==='/api/admin/stations'&&method==='POST')return send(res,201,service.saveStation(u,b));
        m=path.match(/^\/api\/admin\/stations\/(\d+)$/);if(m&&method==='PUT')return send(res,200,service.saveStation(u,b,m[1]));
        if(path==='/api/admin/chargers'&&method==='POST')return send(res,201,service.saveCharger(u,b));
        m=path.match(/^\/api\/admin\/chargers\/(\d+)(?:\/(status|telemetry))?$/);if(m&&method==='PUT')return send(res,200,m[2]==='status'?service.status(u,m[1],b):m[2]==='telemetry'?service.telemetry(u,m[1],b):service.saveCharger(u,b,m[1]));
        if(path==='/api/admin/maintenance'&&method==='POST')return send(res,201,service.scheduleMaintenance(u,b));
        if(path==='/api/admin/users'&&method==='GET')return send(res,200,service.all('SELECT * FROM users').map(publicUser));
        m=path.match(/^\/api\/admin\/users\/(\d+)$/);if(m&&method==='PUT')return send(res,200,service.manageUser(u,m[1],b));
        if(path==='/api/admin/report'&&method==='GET'){const report=service.report(u,q.period);if(q.format==='csv'){const columns=['station','charger','sessions','kwh','hours','utilization','revenue'];return send(res,200,[columns.join(','),...report.rows.map(row=>columns.map(c=>csv(row[c])).join(','))].join('\r\n'),{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':`attachment; filename="chargespot-${report.period}.csv"`});}return send(res,200,report);}
        if(path==='/api/admin/simulator'&&method==='GET')return send(res,200,{now:service.now(),events:service.iot.events});
        if(path==='/api/admin/advance'&&method==='POST'){ensure(!production,'Clock controls are disabled in production.');return send(res,200,service.advance(u,b.minutes));}
        if(path==='/api/admin/backups'&&method==='GET')return send(res,200,service.backups(u));
        if(path==='/api/admin/backups'&&method==='POST')return send(res,201,service.backup(u));
        if(path==='/api/admin/restore'&&method==='POST')return send(res,200,service.restore(u,b));
        m=path.match(/^\/api\/admin\/backups\/([^/]+)$/);if(m&&method==='GET'){ensure(service.backups(u).some(f=>f.name===m[1]),'Backup not found.',404);return send(res,200,readFileSync(join(dataDir,'backups',m[1])),{'Content-Type':'application/vnd.sqlite3','Content-Disposition':`attachment; filename="${m[1]}"`});}
        if(path==='/api/admin/audit'&&method==='GET')return send(res,200,service.all('SELECT * FROM audit ORDER BY id DESC LIMIT 300'));
        m=path.match(/^\/api\/admin\/reservations\/([^/]+)\/cancel$/);if(m&&method==='POST'){const r=service.one('SELECT * FROM reservations WHERE id=?',m[1]);ensure(r&&r.status==='confirmed','Confirmed reservation not found.',404);service.tx(()=>service.cancelRecord(r,'cancelled',text(b.reason,'Operational reason',3,200),u.id));return send(res,200,{message:'Reservation cancelled without penalty.'});}
        m=path.match(/^\/api\/admin\/sessions\/([^/]+)\/(resolve|stop)$/);if(m&&method==='POST'){const s=service.one('SELECT * FROM sessions WHERE id=?',m[1]);ensure(s,'Session not found.',404);if(m[2]==='stop'){ensure(s.status==='charging','Session already ended.');service.tx(()=>service.finish(s,'Stopped by administrator'));}else{service.run('UPDATE sessions SET disputed=0 WHERE id=?',s.id);service.audit(u.id,'payment.dispute_resolved',s.id,{reason:text(b.reason,'Resolution',3,300)});service.notify(s.user_id,'Dispute reviewed',`${s.id}: ${b.reason}`);}return send(res,200,{message:'Session updated.'});}
        if(path==='/api/admin/disputes'&&method==='GET')return send(res,200,service.all('SELECT se.*,u.name user_name FROM sessions se JOIN users u ON u.id=se.user_id WHERE se.disputed=1'));
      }
      throw new AppError('Endpoint not found.',404);
    }catch(e){const integrity=/constraint|UNIQUE|already reserved|overlapping reservation/i.test(e.message);const status=e.status||(integrity?409:500);if(status===500)console.error(e);if(!res.headersSent)send(res,status,{error:status===500?'The request could not be completed. Please try again.':e.message});else res.end();}
  });
  const timer=options.scheduler===false?null:setInterval(()=>{try{service.tick();if(service.clock()-service.lastBackup>86400000)service.backup();if(sessions.size>2000)sessions.clear();}catch(e){console.error('Scheduled task failed:',e.message);}},2000);
  timer?.unref();
  server.on('close',()=>{if(timer)clearInterval(timer);db.close();});
  return {server,service,db};
}
