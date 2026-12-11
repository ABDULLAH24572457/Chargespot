import { randomInt, randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { hashPassword, verifyPassword, digest, opaque } from './security.js';
import { SimulatedIoT, MockPayments, distanceKm } from './adapters.js';

export class AppError extends Error {constructor(message,status=400){super(message);this.status=status;}}
export const ensure=(test,message,status=400)=>{if(!test)throw new AppError(message,status);};
export const text=(value,label,min=1,max=200)=>{ensure(typeof value==='string'&&value.trim().length>=min&&value.trim().length<=max,`${label} must contain ${min}–${max} characters.`);return value.trim();};
export const number=(value,label,min,max)=>{ensure(value!==''&&value!==null&&value!==undefined,`${label} is required.`);const n=Number(value);ensure(Number.isFinite(n)&&n>=min&&n<=max,`${label} must be between ${min} and ${max}.`);return n;};
const choices=(v,options,label)=>{ensure(options.includes(v),`Invalid ${label}.`);return v;};
const id=prefix=>`${prefix}-${randomUUID().slice(0,8).toUpperCase()}`;
const MIN=60000,HOUR=60*MIN,DAY=24*HOUR;
export const publicUser=u=>({id:u.id,name:u.name,email:u.email,phone:u.phone,role:u.role,status:u.status,reason:u.reason,no_shows:u.no_shows,suspended_until:u.suspended_until});
export class ChargeSpot {
  constructor(db,{dataDir,clock=()=>Date.now(),iot=new SimulatedIoT(),payments=new MockPayments()}={}){
    this.db=db;this.dataDir=dataDir;this.clock=clock;this.iot=iot;this.payments=payments;
    this.offset=Number(this.one("SELECT value FROM settings WHERE key='clock_offset'")?.value||0);
    this.lastTick=this.now();this.lastBackup=0;
    this.config={minMinutes:30,maxMinutes:240,horizonDays:7,graceMinutes:15,chargeNowGraceMinutes:5,maxActive:2,modifyCutoffMinutes:0,reminderMinutes:10,lateCancellationFee:0,noShowThreshold:3,noShowSuspensionHours:24};
  }
  now(){return this.clock()+this.offset;}
  one(sql,...args){return this.db.prepare(sql).get(...args);}
  all(sql,...args){return this.db.prepare(sql).all(...args);}
  run(sql,...args){return this.db.prepare(sql).run(...args);}
  tx(fn){this.db.exec('BEGIN IMMEDIATE');try{const result=fn();this.db.exec('COMMIT');return result;}catch(e){this.db.exec('ROLLBACK');throw e;}}
  audit(actor,action,entity,detail={}){this.run('INSERT INTO audit(actor_id,action,entity,detail,created_at) VALUES(?,?,?,?,?)',actor||null,action,String(entity),JSON.stringify(detail),this.now());}
  notify(user,title,message){return Number(this.run('INSERT INTO notifications(user_id,title,message,created_at) VALUES(?,?,?,?)',user,title,message,this.now()).lastInsertRowid);}
  user(uid){const u=this.one('SELECT * FROM users WHERE id=?',Number(uid));ensure(u,'Account not found.',404);return u;}
  driver(u){ensure(u.role==='driver','This action requires a driver account.',403);}
  admin(u){ensure(u.role==='admin','Administrator access required.',403);}
  own(table,recordId,u){const row=this.one(`SELECT * FROM ${table} WHERE id=?`,recordId);ensure(row&&row.user_id===u.id,'Record not found.',404);return row;}
  contact(b){const email=text(b.email,'Email',5,254).toLowerCase(),phone=text(b.phone,'Mobile number',9,18);ensure(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),'Enter a valid email.');ensure(/^\+?[\d ]{9,17}$/.test(phone),'Enter a valid mobile number.');return {email,phone:phone.replaceAll(' ','')};}
  password(value){const p=text(value,'Password',8,128);ensure(/[a-z]/.test(p)&&/[A-Z]/.test(p)&&/\d/.test(p),'Password needs uppercase, lowercase, and a number.');return p;}
  issueToken(uid,purpose){const token=opaque();this.run('DELETE FROM tokens WHERE user_id=? AND purpose=?',uid,purpose);this.run('INSERT INTO tokens(token_hash,user_id,purpose,expires_at) VALUES(?,?,?,?)',digest(token),uid,purpose,this.now()+(purpose==='verify'?DAY:30*MIN));return token;}
  register(b){ensure(b.terms===true,'Accept the prototype terms to continue.');const {email,phone}=this.contact(b);const name=text(b.name,'Name',2,80),password=this.password(b.password);
    ensure(!this.one('SELECT id FROM users WHERE email=? OR phone=?',email,phone),'Email or mobile is already registered.',409);
    return this.tx(()=>{const uid=Number(this.run("INSERT INTO users(name,email,phone,password,role,status,created_at) VALUES(?,?,?,?,'driver','pending',?)",name,email,phone,hashPassword(password),this.now()).lastInsertRowid);const verificationToken=this.issueToken(uid,'verify');this.audit(uid,'account.registered',uid);return {verificationToken,message:'Simulated email delivered. Open the verification link to activate your account.'};});
  }
  verify(token){return this.tx(()=>{const t=this.one("SELECT * FROM tokens WHERE token_hash=? AND purpose='verify'",digest(text(token,'Token',10,200)));ensure(t&&t.expires_at>this.now(),'Verification link is invalid or expired.');this.run("UPDATE users SET status='active' WHERE id=? AND status='pending'",t.user_id);this.run('DELETE FROM tokens WHERE token_hash=?',t.token_hash);this.notify(t.user_id,'Account verified','Add your vehicle to find compatible chargers.');return publicUser(this.user(t.user_id));});}
  recover(b,purpose='reset'){
    const email=text(b.email,'Email',5,254).toLowerCase();const u=this.one('SELECT * FROM users WHERE email=?',email);
    // Local simulated mail is exposed only in prototype mode; production never returns reset tokens.
    return {message:'If an eligible account exists, a simulated email has been prepared.',...(u&&(purpose==='reset'||u.status==='pending')?{deliveryToken:this.issueToken(u.id,purpose)}:{})};
  }
  reset(b){const t=this.one("SELECT * FROM tokens WHERE token_hash=? AND purpose='reset'",digest(text(b.token,'Token',10,200)));ensure(t&&t.expires_at>this.now(),'Reset link is invalid or expired.');const password=this.password(b.password);this.tx(()=>{this.run('UPDATE users SET password=?,failures=0,locked_until=0,token_version=token_version+1 WHERE id=?',hashPassword(password),t.user_id);this.run('DELETE FROM tokens WHERE user_id=?',t.user_id);this.audit(t.user_id,'account.password_reset',t.user_id);});return {message:'Password changed. Sign in again.'};}
  login(b){
    const email=text(b.email,'Email',3,254).toLowerCase(),password=text(b.password,'Password',1,128);const u=this.one('SELECT * FROM users WHERE email=?',email);
    ensure(!u||u.locked_until<=this.clock(),'Too many attempts. Try again in 15 minutes or reset your password.',429);
    if(!u||!verifyPassword(password,u.password)){if(u)this.run('UPDATE users SET failures=failures+1,locked_until=? WHERE id=?',u.failures+1>=5?this.clock()+15*MIN:0,u.id);throw new AppError('Email or password is incorrect.',401);}
    ensure(u.status!=='pending','Verify your account before signing in.',403);ensure(u.status==='active',`Account suspended: ${u.reason||'Contact your administrator.'}`,403);
    if(b.role!==undefined){choices(b.role,['driver','admin'],'sign-in role');ensure(u.role===b.role,`This account is a ${u.role==='admin'?'administrator':'driver'}. Select the matching sign-in option.`,403);}
    this.run('UPDATE users SET failures=0,locked_until=0 WHERE id=?',u.id);return this.user(u.id);
  }
  updateProfile(u,b){this.driver(u);const {email,phone}=this.contact(b);const name=text(b.name,'Name',2,80);ensure(!this.one('SELECT id FROM users WHERE (email=? OR phone=?) AND id<>?',email,phone,u.id),'Email or mobile is already in use.',409);this.run('UPDATE users SET name=?,email=?,phone=? WHERE id=?',name,email,phone,u.id);this.audit(u.id,'profile.updated',u.id);return publicUser(this.user(u.id));}
  vehicle(u,b,vid){this.driver(u);if(vid)this.own('vehicles',Number(vid),u);const v=[text(b.name,'Vehicle name',2,80),text(b.plate,'License plate',2,30),choices(b.connector,['CCS2','Type 2','CHAdeMO','NACS'],'connector'),choices(b.power_type,['AC','DC'],'power type'),number(b.battery,'Battery capacity',1,300)];
    if(vid){ensure(!this.one("SELECT id FROM reservations WHERE vehicle_id=? AND status IN ('confirmed','checked_in')",Number(vid)),'Vehicle has an active booking. Change its vehicle in the booking first.');this.run('UPDATE vehicles SET name=?,plate=?,connector=?,power_type=?,battery=? WHERE id=?',...v,Number(vid));}else vid=Number(this.run('INSERT INTO vehicles(name,plate,connector,power_type,battery,user_id) VALUES(?,?,?,?,?,?)',...v,u.id).lastInsertRowid);return this.own('vehicles',Number(vid),u);
  }
  method(u,b){this.driver(u);const last4=text(b.last4,'Last four test digits',4,4);ensure(/^\d{4}$/.test(last4),'Use exactly four test digits.');const mid=Number(this.run('INSERT INTO methods(user_id,label,last4,outcome) VALUES(?,?,?,?)',u.id,text(b.label,'Method label',2,60),last4,choices(b.outcome,['success','declined','timeout'],'test payment result')).lastInsertRowid);return this.own('methods',mid,u);}
  charger(cid){const c=this.one('SELECT c.*,s.name station_name,s.active station_active,s.hours,s.lat,s.lng,s.address FROM chargers c JOIN stations s ON s.id=c.station_id WHERE c.id=?',Number(cid));ensure(c,'Charger not found.',404);return c;}
  chargerView(c){const now=this.now();let status=c.physical_status;
    if(!c.active||!c.station_active||c.manual_fault||now-c.last_heartbeat>=90000||this.one('SELECT id FROM maintenance WHERE charger_id=? AND start_at<=? AND end_at>?',c.id,now,now))status='out_of_service';
    else if(this.one("SELECT id FROM sessions WHERE charger_id=? AND status='charging'",c.id))status='occupied';
    else if(status==='available'&&this.one("SELECT id FROM reservations WHERE charger_id=? AND status='confirmed' AND start_at<=? AND end_at>?",c.id,now,now))status='reserved';
    const booked=this.all("SELECT start_at,end_at,status FROM reservations WHERE charger_id=? AND status IN ('confirmed','checked_in') AND end_at>? ORDER BY start_at",c.id,now);
    return {...c,status,booked,maintenance:this.all('SELECT * FROM maintenance WHERE charger_id=? AND end_at>? ORDER BY start_at',c.id,now),price_sar:c.price/100,expected_free:booked.find(r=>r.start_at<=now)?.end_at||null};
  }
  stations(u,query={}){
    const lat=number(query.lat??24.766,'Latitude',-90,90),lng=number(query.lng??46.643,'Longitude',-180,180),radius=number(query.radius??100,'Distance',0.1,20000);
    const max=number(query.maxPrice??100,'Maximum price',0,100),connector=query.connector||'',search=(query.q||'').toLowerCase();
    const vehicle=query.vehicle_id?this.own('vehicles',Number(query.vehicle_id),u):null;
    return this.all(`SELECT * FROM stations ${u.role==='admin'?'':'WHERE active=1'}`).map(s=>{
      const chargers=this.all('SELECT * FROM chargers WHERE station_id=?',s.id).map(c=>this.chargerView({...c,station_active:s.active}));
      const match=chargers.filter(c=>(u.role==='admin'||c.active)&&(!connector||c.connector===connector)&&(!vehicle||c.connector===vehicle.connector&&c.power_type===vehicle.power_type)&&c.price_sar<=max&&(!query.available||query.available==='false'||c.status==='available'));
      const distance=distanceKm(lat,lng,s.lat,s.lng);return {...s,chargers:u.role==='admin'?chargers:match,booking_chargers:chargers.filter(c=>c.active),distance:Math.round(distance*10)/10,travel_minutes:Math.max(1,Math.round(distance/35*60)),matching:match.length,available:match.filter(c=>c.status==='available').length,min_price:match.length?Math.min(...match.map(c=>c.price_sar)):null};
    }).filter(s=>(u.role==='admin'||s.distance<=radius)&&(!search||`${s.name} ${s.address}`.toLowerCase().includes(search))&&(u.role==='admin'||s.matching>0)).sort((a,b)=>a.distance-b.distance);
  }
  validateWindow(start,end){const now=this.now();ensure(start>=now-1000,'Start time cannot be in the past.');const duration=(end-start)/MIN;ensure(duration>=this.config.minMinutes&&duration<=this.config.maxMinutes,'Choose a duration of 30 minutes to 4 hours.');ensure(start<=now+this.config.horizonDays*DAY,'Bookings can be made up to 7 days ahead.');}
  openHours(c,start,end){const [open,close]=c.hours.split('-').map(x=>{const [h,m]=x.split(':').map(Number);return h*60+m;});const local=t=>new Date(t+3*HOUR);const a=local(start),b=local(end-1);const am=a.getUTCHours()*60+a.getUTCMinutes(),bm=b.getUTCHours()*60+b.getUTCMinutes();ensure(a.toISOString().slice(0,10)===b.toISOString().slice(0,10)||open===0&&close===1440,'Time window crosses the station opening hours.');ensure(am>=open&&bm<close,'Selected time is outside station opening hours (Riyadh time).');}
  eligible(u,exclude){
    const current=this.user(u.id);ensure(current.status==='active','Account is inactive.',403);ensure(current.suspended_until<=this.now(),'Booking temporarily suspended after repeated no-shows.');
    ensure(!this.one("SELECT id FROM sessions WHERE user_id=? AND status='unpaid' AND cost>0",u.id),'Pay your outstanding balance in History before making another reservation.');
    ensure(this.one("SELECT count(*) n FROM reservations WHERE user_id=? AND status IN ('confirmed','checked_in') AND id<>?",u.id,exclude||'').n<this.config.maxActive,'Maximum 2 active reservations allowed.');
  }
  validateBooking(u,b,exclude){
    this.driver(u);this.eligible(u,exclude);const c=this.charger(b.charger_id),v=this.own('vehicles',Number(b.vehicle_id),u);
    const start=b.charge_now===true?this.now():Number(b.start_at),end=b.charge_now===true?start+number(b.duration??60,'Duration',30,240)*MIN:Number(b.end_at);
    ensure(Number.isFinite(start)&&Number.isFinite(end),'Enter a valid start and end time.');
    const previous=exclude?this.own('reservations',exclude,u):null;
    // A confirmed booking may retain its original start during the check-in
    // grace period. Moving the start still requires a current/future time.
    if(previous&&previous.start_at===start&&start<this.now()){
      ensure(end>this.now(),'The reservation has ended.');
      ensure(end-start>=30*MIN&&end-start<=240*MIN,'Choose a duration of 30 minutes to 4 hours.');
    }else this.validateWindow(start,end);
    this.openHours(c,start,end);
    ensure(v.connector===c.connector&&v.power_type===c.power_type,`Vehicle ${v.connector} / ${v.power_type} is incompatible with charger ${c.connector} / ${c.power_type}.`);
    ensure(c.active&&c.station_active&&!c.manual_fault&&c.physical_status==='available'&&this.now()-c.last_heartbeat<90000,'Charger is unavailable or sensor data is stale.',409);
    ensure(!this.one('SELECT id FROM maintenance WHERE charger_id=? AND start_at<? AND end_at>?',c.id,end,start),'Charger is scheduled for maintenance during this window.',409);
    ensure(!this.one("SELECT id FROM reservations WHERE charger_id=? AND id<>? AND status IN ('confirmed','checked_in') AND start_at<? AND end_at>?",c.id,exclude||'',end,start),'This charger is already reserved for that time. Select another window.',409);
    ensure(!this.one("SELECT id FROM reservations WHERE user_id=? AND id<>? AND status IN ('confirmed','checked_in') AND start_at<? AND end_at>?",u.id,exclude||'',end,start),'You already have an overlapping reservation.',409);
    ensure(this.iot.command(c,'lock',this.now()),'Charger did not acknowledge the lock. Nothing was booked; try another charger.',409);
    return {c,v,start,end};
  }
  reserve(u,b,rid){this.sweep();return this.tx(()=>{
    let old;if(rid){old=this.own('reservations',rid,u);ensure(old.status==='confirmed','Only a confirmed reservation can be modified.');}
    const {c,v,start,end}=this.validateBooking(u,b,rid);const reservationId=rid||id('CS'),code=old?.code||String(randomInt(100000,1000000));
    const grace=b.charge_now===true?5:15,tariff=old?.charger_id===c.id?old.tariff:c.price;
    if(rid)this.run('UPDATE reservations SET charger_id=?,vehicle_id=?,start_at=?,end_at=?,tariff=?,grace=?,reminder_sent=? WHERE id=?',c.id,v.id,start,end,tariff,grace,old.start_at===start?old.reminder_sent:0,rid);
    else this.run('INSERT INTO reservations(id,user_id,charger_id,vehicle_id,start_at,end_at,code,tariff,grace,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)',reservationId,u.id,c.id,v.id,start,end,code,tariff,grace,this.now());
    this.audit(u.id,old?'reservation.modified':'reservation.created',reservationId,{charger:c.id,start,end,tariff});this.notify(u.id,old?'Reservation updated':'Reservation confirmed',`${reservationId} · ${c.station_name}, ${c.label}. Check in within ${grace} minutes of your start time. Code ${code}.`);
    return this.own('reservations',reservationId,u);
  });}
  cancelRecord(r,status='cancelled',reason='Cancelled by driver',actor){
    this.run('UPDATE reservations SET status=?,reason=? WHERE id=?',status,reason,r.id);this.audit(actor,status==='no_show'?'reservation.no_show':'reservation.cancelled',r.id,{reason});this.notify(r.user_id,status==='no_show'?'Reservation released':'Reservation cancelled',`${r.id}: ${reason}`);
    this.iot.command(this.charger(r.charger_id),'unlock',this.now());
  }
  cancel(u,rid){return this.tx(()=>{const r=this.own('reservations',rid,u);ensure(r.status==='confirmed','Only a confirmed reservation can be cancelled.');this.cancelRecord(r,'cancelled','Cancelled by driver. No fee is charged in this prototype.',u.id);return {message:'Reservation cancelled and time window released.'};});}
  checkin(u,rid,b){this.driver(u);this.sweep();return this.tx(()=>{
    const r=this.own('reservations',rid,u);ensure(r.status==='confirmed','Reservation is no longer eligible for check-in.');ensure(this.now()>=r.start_at,'Check-in opens at your reservation start time.');ensure(this.now()<Math.min(r.end_at,r.start_at+r.grace*MIN),'Check-in grace period has expired.');
    ensure(String(b.code)===r.code,'Check-in code is incorrect.');ensure(Number(b.charger_id)===r.charger_id,'This is the wrong charger. Check your reserved charger number.');
    const c=this.charger(r.charger_id);ensure(['available','reserved'].includes(this.chargerView(c).status),'Charger is not ready. Contact the administrator.',409);
    ensure(this.iot.command(c,'unlock',this.now()),'Charger did not acknowledge unlock. Check-in was not completed.',409);
    ensure(b.plugged===true,'Plug in the vehicle, then confirm check-in. Your no-show timer remains active.');
    const v=this.own('vehicles',r.vehicle_id,u),target=number(b.target??v.battery*0.8,'Target energy',0.1,v.battery);
    const sid=id('SE');this.run("UPDATE reservations SET status='checked_in' WHERE id=?",rid);this.run("UPDATE chargers SET physical_status='occupied' WHERE id=?",c.id);
    this.run("INSERT INTO sessions(id,reservation_id,user_id,charger_id,start_at,meter_start,meter_end,tariff,target,status) VALUES(?,?,?,?,?,?,?,?,?,'charging')",sid,rid,u.id,c.id,this.now(),c.meter,c.meter,r.tariff,target);
    this.iot.publish(`chargespot/${c.sensor_id}/telemetry`,{status:'occupied',meter:c.meter,timestamp:this.now()});this.notify(u.id,'Charging started',`${c.station_name} · ${c.label}. Your booked tariff is fixed at SAR ${(r.tariff/100).toFixed(2)}/kWh.`);this.audit(u.id,'session.started',sid);return this.own('sessions',sid,u);
  });}
  finish(s,reason='Stopped by driver'){
    const c=this.charger(s.charger_id),energy=Math.max(0,s.meter_end-s.meter_start),cost=Math.round(energy*s.tariff);
    this.run("UPDATE sessions SET end_at=?,energy=?,cost=?,status=?,stop_reason=? WHERE id=?",this.now(),energy,cost,cost===0?'settled':'unpaid',reason,s.id);
    this.run("UPDATE reservations SET status='completed' WHERE id=?",s.reservation_id);
    this.run("UPDATE chargers SET physical_status=CASE WHEN manual_fault=1 THEN 'out_of_service' ELSE 'available' END WHERE id=?",c.id);
    this.notify(s.user_id,'Charging complete',`${energy.toFixed(3)} kWh delivered · SAR ${(cost/100).toFixed(2)}. ${cost?'Complete the simulated payment in History.':'No payment due.'}`);this.audit(s.user_id,'session.completed',s.id,{energy,cost,reason});
  }
  stop(u,sid){this.sweep();return this.tx(()=>{const s=this.own('sessions',sid,u);ensure(s.status==='charging','Session has already ended.');this.finish(s);return this.own('sessions',sid,u);});}
  extend(u,sid,b){this.sweep();return this.tx(()=>{const s=this.own('sessions',sid,u);ensure(s.status==='charging','Session has already ended.');const r=this.own('reservations',s.reservation_id,u),end=Number(b.end_at);ensure(Number.isFinite(end)&&end>r.end_at&&end-r.start_at<=240*MIN,'Extension must stay within 4 hours of the original start.');const c=this.charger(s.charger_id);this.openHours(c,r.start_at,end);ensure(!this.one("SELECT id FROM reservations WHERE id<>? AND charger_id=? AND status IN ('confirmed','checked_in') AND start_at<? AND end_at>?",r.id,c.id,end,r.end_at),'Another driver holds the next slot.',409);ensure(!this.one("SELECT id FROM reservations WHERE id<>? AND user_id=? AND status IN ('confirmed','checked_in') AND start_at<? AND end_at>?",r.id,u.id,end,r.end_at),'Extension overlaps your next reservation.',409);ensure(!this.one('SELECT id FROM maintenance WHERE charger_id=? AND start_at<? AND end_at>?',c.id,end,r.end_at),'Maintenance blocks the extension.');this.run('UPDATE reservations SET end_at=? WHERE id=?',end,r.id);return {message:'Session extended at the same tariff.'};});}
  pay(u,sid,b){return this.tx(()=>{const s=this.own('sessions',sid,u),existing=this.one("SELECT * FROM payments WHERE session_id=? AND status='paid'",sid);if(existing)return existing;
    ensure(s.status==='unpaid','Session is not awaiting payment.');ensure(!s.disputed,'Payment is paused while the administrator reviews your dispute.');const method=this.own('methods',Number(b.method_id),u);const result=this.payments.pay(s,method);const pid=result.status==='paid'?result.reference:id('PAY');
    this.run('INSERT INTO payments(id,session_id,user_id,amount,status,last4,created_at) VALUES(?,?,?,?,?,?,?)',pid,sid,u.id,s.cost,result.status,method.last4,this.now());
    if(result.status==='paid'){this.run("UPDATE sessions SET status='settled' WHERE id=?",sid);this.notify(u.id,'Payment confirmed',`Receipt ${pid} · SAR ${(s.cost/100).toFixed(2)}. No real money was charged.`);}else this.notify(u.id,'Payment incomplete',`${sid}: ${result.status==='timeout'?'Gateway timed out. It did not charge your test method.':'Test payment declined.'} Try another test method in History.`);
    this.audit(u.id,'payment.'+result.status,pid);return this.one('SELECT * FROM payments WHERE id=?',pid);
  });}
  history(u){return {reservations:this.all('SELECT r.*,c.label charger_label,c.station_id,s.name station_name,s.lat station_lat,s.lng station_lng,s.address station_address,v.name vehicle_name FROM reservations r JOIN chargers c ON c.id=r.charger_id JOIN stations s ON s.id=c.station_id JOIN vehicles v ON v.id=r.vehicle_id WHERE r.user_id=? ORDER BY r.created_at DESC',u.id),sessions:this.all('SELECT se.*,c.label charger_label,c.power,s.name station_name,r.end_at planned_end FROM sessions se JOIN chargers c ON c.id=se.charger_id JOIN stations s ON s.id=c.station_id JOIN reservations r ON r.id=se.reservation_id WHERE se.user_id=? ORDER BY se.start_at DESC',u.id),payments:this.all('SELECT * FROM payments WHERE user_id=? ORDER BY created_at DESC',u.id)};}
  cancelCharger(cid,reason,actor){for(const r of this.all("SELECT * FROM reservations WHERE charger_id=? AND status='confirmed'",cid))this.cancelRecord(r,'cancelled',reason,actor);}
  saveStation(u,b,sid){this.admin(u);if(sid)ensure(this.one('SELECT id FROM stations WHERE id=?',Number(sid)),'Station not found.',404);
    const hours=text(b.hours,'Opening hours',11,11);ensure(/^([01]\d|2[0-3]):[0-5]\d-(([01]\d|2[0-3]):[0-5]\d|24:00)$/.test(hours),'Use opening hours HH:MM-HH:MM.');const [a,z]=hours.split('-');ensure(a<z,'Closing time must follow opening time. Overnight hours use 00:00-24:00.');
    const values=[text(b.name,'Station name',2,100),text(b.address,'Address',3,200),number(b.lat,'Latitude',-90,90),number(b.lng,'Longitude',-180,180),hours,text(b.amenities??'','Amenities',0,300),b.active===false?0:1];
    return this.tx(()=>{if(sid){const held=this.one("SELECT count(*) n FROM reservations r JOIN chargers c ON c.id=r.charger_id WHERE c.station_id=? AND r.status IN ('confirmed','checked_in')",Number(sid)).n;
      if(held&&values[6]===0)ensure(b.confirm===true,'Deactivation affects active reservations. Confirm cancellation before continuing.',409);
      if(held&&values[6]===1){const old=this.one('SELECT * FROM stations WHERE id=?',Number(sid));ensure(hours===old.hours,'Opening hours cannot change while the station has active bookings.');}
      this.run('UPDATE stations SET name=?,address=?,lat=?,lng=?,hours=?,amenities=?,active=? WHERE id=?',...values,Number(sid));
      if(!values[6])for(const c of this.all('SELECT id FROM chargers WHERE station_id=?',Number(sid))){this.cancelCharger(c.id,'Station deactivated by administrator. No fee.',u.id);for(const s of this.all("SELECT * FROM sessions WHERE charger_id=? AND status='charging'",c.id))this.finish(s,'Station deactivated');}
    }else sid=Number(this.run('INSERT INTO stations(name,address,lat,lng,hours,amenities,active,created_at) VALUES(?,?,?,?,?,?,?,?)',...values,this.now()).lastInsertRowid);
      this.audit(u.id,'station.saved',sid,b);return this.one('SELECT * FROM stations WHERE id=?',Number(sid));});
  }
  saveCharger(u,b,cid){this.admin(u);const old=cid?this.charger(cid):null;const station=number(b.station_id,'Station',1,1e9);ensure(this.one('SELECT id FROM stations WHERE id=?',station),'Station not found.');
    const connector=choices(b.connector,['CCS2','Type 2','CHAdeMO','NACS'],'connector'),powerType=choices(b.power_type,['AC','DC'],'power type');
    if(old&&this.one("SELECT id FROM reservations WHERE charger_id=? AND status IN ('confirmed','checked_in')",old.id))ensure(station===old.station_id&&connector===old.connector&&powerType===old.power_type&&Number(b.power)===old.power,'Cannot change charger specifications while bookings are active. Price changes are allowed.');
    const values=[station,text(b.label,'Charger identifier',2,40),connector,powerType,number(b.power,'Power rating',1,500),Math.round(number(b.price_sar,'Price per kWh',0,100)*100),text(b.sensor_id,'Sensor identifier',2,80)];
    return this.tx(()=>{if(cid)this.run('UPDATE chargers SET station_id=?,label=?,connector=?,power_type=?,power=?,price=?,sensor_id=? WHERE id=?',...values,Number(cid));else cid=Number(this.run('INSERT INTO chargers(station_id,label,connector,power_type,power,price,sensor_id) VALUES(?,?,?,?,?,?,?)',...values).lastInsertRowid);this.audit(u.id,'charger.saved',cid,b);return this.chargerView(this.charger(cid));});
  }
  status(u,cid,b){this.admin(u);const c=this.charger(cid);return this.tx(()=>{
    if(b.active!==undefined){if(!b.active){ensure(b.confirm===true,'Confirm charger deactivation and cancellation of its bookings.');this.cancelCharger(c.id,'Charger deactivated. No fee.',u.id);const s=this.one("SELECT * FROM sessions WHERE charger_id=? AND status='charging'",c.id);if(s)this.finish(s,'Charger deactivated');}this.run('UPDATE chargers SET active=? WHERE id=?',b.active?1:0,c.id);}
    if(b.online!==undefined)this.run('UPDATE chargers SET online=? WHERE id=?',b.online?1:0,c.id);
    if(b.lock_ack!==undefined)this.run('UPDATE chargers SET lock_ack=? WHERE id=?',b.lock_ack?1:0,c.id);
    if(b.status){const value=choices(b.status,['available','occupied','out_of_service'],'physical status');const running=this.one("SELECT * FROM sessions WHERE charger_id=? AND status='charging'",c.id);ensure(!running||value==='out_of_service'||value==='occupied','Stop the active session before making this charger available.');this.run('UPDATE chargers SET physical_status=?,manual_fault=?,last_heartbeat=? WHERE id=?',value,value==='out_of_service'?1:0,this.now(),c.id);if(value==='out_of_service'){this.cancelCharger(c.id,'Charger out of service. No fee.',u.id);if(running)this.finish(running,'Charger fault');}}
    this.audit(u.id,'charger.status',c.id,b);this.iot.publish(`chargespot/${c.sensor_id}/telemetry`,{...b,timestamp:this.now(),source:'admin'});return this.chargerView(this.charger(cid));});
  }
  telemetry(u,cid,b){this.admin(u);const c=this.charger(cid);ensure(text(b.sensor_id,'Sensor ID',2,80)===c.sensor_id,'Sensor identity does not match.',403);const timestamp=number(b.timestamp,'Timestamp',this.now()-90000,this.now()+5000);ensure(timestamp>=c.last_heartbeat,'Stale sensor message rejected.');const meter=number(b.meter,'Meter reading',c.meter,1e9);const physical=choices(b.status,['available','occupied','out_of_service'],'sensor status');
    return this.tx(()=>{let active=this.one("SELECT * FROM sessions WHERE charger_id=? AND status='charging'",c.id);if(active){const v=this.one('SELECT v.battery FROM reservations r JOIN vehicles v ON v.id=r.vehicle_id WHERE r.id=?',active.reservation_id);ensure(meter-active.meter_start<=v.battery,'Sensor energy exceeds vehicle battery capacity.');}
      this.run('UPDATE chargers SET last_heartbeat=?,meter=?,physical_status=CASE WHEN manual_fault=1 THEN \'out_of_service\' ELSE ? END WHERE id=?',timestamp,meter,physical,c.id);
      if(active){this.run('UPDATE sessions SET meter_end=?,energy=?,cost=? WHERE id=?',meter,meter-active.meter_start,Math.round((meter-active.meter_start)*active.tariff),active.id);active=this.one('SELECT * FROM sessions WHERE id=?',active.id);if(physical!=='occupied'||active.energy>=active.target)this.finish(active,physical==='out_of_service'?'Sensor fault':physical==='available'?'Vehicle unplugged':'Target reached');}
      if(physical==='out_of_service')this.cancelCharger(c.id,'Sensor reported charger fault. No fee.',u.id);this.iot.publish(`chargespot/${c.sensor_id}/telemetry`,{status:physical,meter,timestamp});this.audit(u.id,'sensor.telemetry',c.id,{status:physical,meter,timestamp});return this.chargerView(this.charger(cid));});
  }
  scheduleMaintenance(u,b){this.admin(u);const c=this.charger(b.charger_id),start=number(b.start_at,'Start time',this.now(),this.now()+365*DAY),end=number(b.end_at,'End time',start+MIN,start+30*DAY);return this.tx(()=>{const bookings=this.all("SELECT * FROM reservations WHERE charger_id=? AND status IN ('confirmed','checked_in') AND start_at<? AND end_at>?",c.id,end,start);ensure(!bookings.some(r=>r.status==='checked_in'),'An active charging session overlaps maintenance.');ensure(!bookings.length||b.confirm===true,'Confirm cancellation of overlapping bookings.',409);for(const r of bookings)this.cancelRecord(r,'cancelled','Scheduled charger maintenance. No fee.',u.id);this.run('INSERT INTO maintenance(charger_id,start_at,end_at,reason) VALUES(?,?,?,?)',c.id,start,end,text(b.reason,'Maintenance reason',3,200));this.audit(u.id,'maintenance.scheduled',c.id,b);return {message:'Maintenance scheduled.'};});}
  sweep(){const now=this.now();return this.tx(()=>{
    for(const r of this.all("SELECT * FROM reservations WHERE status='confirmed' AND start_at+grace*60000<=?",now)){
      const c=this.charger(r.charger_id),state=this.chargerView(c).status;
      if(state==='occupied'){if(!r.review){this.run('UPDATE reservations SET review=1 WHERE id=?',r.id);this.audit(null,'reservation.review',r.id,{reason:'Occupied without check-in'});this.notify(r.user_id,'Reservation needs review','The charger reports a connected vehicle without check-in. An administrator will review it.');}continue;}
      if(state==='out_of_service'){this.cancelRecord(r,'cancelled','Charger unavailable. No no-show penalty.');continue;}
      this.cancelRecord(r,'no_show',`No check-in within ${r.grace} minutes.`);this.run('UPDATE users SET no_shows=no_shows+1 WHERE id=?',r.user_id);const user=this.user(r.user_id);if(user.no_shows>=this.config.noShowThreshold)this.run('UPDATE users SET suspended_until=? WHERE id=?',now+this.config.noShowSuspensionHours*HOUR,user.id);
    }
    for(const r of this.all("SELECT r.*,s.name station_name,c.label charger_label FROM reservations r JOIN chargers c ON c.id=r.charger_id JOIN stations s ON s.id=c.station_id WHERE r.status='confirmed' AND r.reminder_sent=0 AND r.start_at-?<=? AND r.start_at>?",10*MIN,now,now)){
      const minutes=Math.max(1,Math.ceil((r.start_at-now)/MIN));
      const nid=this.notify(r.user_id,'Charging reminder',`${r.station_name} / ${r.charger_label} starts in ${minutes} minutes. Check-in code: ${r.code}. Reservation ${r.id}.`);
      this.run('INSERT OR IGNORE INTO push_deliveries(subscription_id,notification_id,reservation_id,start_at) SELECT id,?,?,? FROM push_subscriptions WHERE user_id=?',nid,r.id,r.start_at,r.user_id);
      this.run('UPDATE reservations SET reminder_sent=1 WHERE id=?',r.id);
    }
    for(const u of this.all("SELECT id FROM users WHERE status='pending' AND created_at<?",now-7*DAY)){this.run('DELETE FROM tokens WHERE user_id=?',u.id);this.run('DELETE FROM users WHERE id=?',u.id);}
  });}
  tick(){const now=this.now(),last=this.lastTick;this.lastTick=now;
    this.tx(()=>{for(const c of this.all('SELECT * FROM chargers WHERE online=1')){this.run("UPDATE chargers SET last_heartbeat=?,physical_status=CASE WHEN last_heartbeat=0 AND manual_fault=0 THEN 'available' ELSE physical_status END WHERE id=?",now,c.id);this.iot.publish(`chargespot/${c.sensor_id}/heartbeat`,{timestamp:now,status:c.physical_status});}
      for(const s of this.all("SELECT se.*,r.end_at planned_end,c.power,c.online,c.manual_fault FROM sessions se JOIN reservations r ON r.id=se.reservation_id JOIN chargers c ON c.id=se.charger_id WHERE se.status='charging'")){
        const until=Math.min(now,s.planned_end),from=Math.max(last,s.start_at),delta=Math.max(0,until-from);
        const energy=s.online&&!s.manual_fault?Math.min(s.target,s.energy+delta/HOUR*s.power):s.energy;
        const meter=s.meter_start+energy;this.run('UPDATE sessions SET energy=?,meter_end=?,cost=? WHERE id=?',energy,meter,Math.round(energy*s.tariff),s.id);this.run('UPDATE chargers SET meter=? WHERE id=?',meter,s.charger_id);
        const current=this.one('SELECT * FROM sessions WHERE id=?',s.id),c=this.charger(s.charger_id);
        this.iot.publish(`chargespot/${c.sensor_id}/telemetry`,{status:'occupied',meter,timestamp:now});
        if(now>=s.planned_end||energy>=s.target||s.manual_fault||now-c.last_heartbeat>=90000)this.finish(current,s.manual_fault?'Charger fault':now-c.last_heartbeat>=90000?'Sensor connection lost':energy>=s.target?'Target reached':'Reservation window ended');
      }
    });this.sweep();
  }
  advance(u,minutes){this.admin(u);this.offset+=number(minutes,'Advance minutes',1,10080)*MIN;this.run("INSERT INTO settings(key,value) VALUES('clock_offset',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",String(this.offset));this.tick();this.audit(u.id,'simulator.clock',u.id,{minutes});return {now:this.now()};}
  dashboard(u){this.admin(u);const rows=this.all('SELECT c.*,s.active station_active FROM chargers c JOIN stations s ON s.id=c.station_id').map(c=>this.chargerView(c));const dayStart=now=>Math.floor((now+3*HOUR)/DAY)*DAY-3*HOUR;return {stations:this.one('SELECT count(*) n FROM stations WHERE active=1').n,chargers:rows.filter(c=>c.active).length,available:rows.filter(c=>c.status==='available').length,occupied:rows.filter(c=>c.status==='occupied').length,reserved:rows.filter(c=>c.status==='reserved').length,out_of_service:rows.filter(c=>c.status==='out_of_service').length,reservations:this.one("SELECT count(*) n FROM reservations WHERE status='confirmed'").n,active_sessions:this.one("SELECT count(*) n FROM sessions WHERE status='charging'").n,today_sessions:this.one('SELECT count(*) n FROM sessions WHERE start_at>=?',dayStart(this.now())).n,cancellations:this.one("SELECT count(*) n FROM reservations WHERE status='cancelled'").n,revenue:this.one("SELECT coalesce(sum(amount),0) n FROM payments WHERE status='paid'").n/100,outstanding:this.one("SELECT coalesce(sum(cost),0) n FROM sessions WHERE status='unpaid'").n/100,review:this.all("SELECT r.*,u.name user_name,c.label charger_label FROM reservations r JOIN users u ON u.id=r.user_id JOIN chargers c ON c.id=r.charger_id WHERE r.review=1 AND r.status='confirmed'"),sessions:this.all("SELECT se.*,u.name user_name,c.label charger_label,st.name station_name FROM sessions se JOIN users u ON u.id=se.user_id JOIN chargers c ON c.id=se.charger_id JOIN stations st ON st.id=c.station_id WHERE se.status='charging'"),recent:this.all('SELECT * FROM audit ORDER BY id DESC LIMIT 15')};}
  report(u,period='daily'){this.admin(u);const days={daily:1,weekly:7,monthly:30}[period];ensure(days,'Choose daily, weekly, or monthly.');const end=this.now(),start=end-days*DAY;
    const rows=this.all('SELECT c.*,s.name station_name FROM chargers c JOIN stations s ON s.id=c.station_id').map(c=>{
      const sessions=this.all('SELECT * FROM sessions WHERE charger_id=? AND start_at<? AND coalesce(end_at,?)>?',c.id,end,end,start);
      const hours=sessions.reduce((sum,s)=>sum+Math.max(0,Math.min(s.end_at||end,end)-Math.max(s.start_at,start))/HOUR,0);
      const energy=sessions.reduce((sum,s)=>{const duration=(s.end_at||end)-s.start_at;const fraction=duration>0?Math.max(0,Math.min(s.end_at||end,end)-Math.max(s.start_at,start))/duration:0;return sum+s.energy*fraction;},0);
      const revenue=this.one("SELECT coalesce(sum(p.amount),0) n FROM payments p JOIN sessions s ON s.id=p.session_id WHERE s.charger_id=? AND p.status='paid' AND p.created_at>=? AND p.created_at<?",c.id,start,end).n/100;
      const capacityStart=Math.max(start,this.one('SELECT created_at FROM stations WHERE id=?',c.station_id).created_at),capacity=Math.max(0,(end-capacityStart)/HOUR);
      return {station:c.station_name,charger:c.label,sessions:sessions.length,kwh:Math.round(energy*1000)/1000,hours:Math.round(hours*100)/100,utilization:capacity?Math.round(hours/capacity*10000)/100:0,revenue};
    });return {period,start,end,definition:'Rolling 1 / 7 / 30 days. Utilization is occupied hours divided by elapsed installed station-hours in the period. Energy crossing a boundary is prorated by duration; revenue follows successful payment time.',rows,totals:{sessions:rows.reduce((s,r)=>s+r.sessions,0),kwh:rows.reduce((s,r)=>s+r.kwh,0),revenue:rows.reduce((s,r)=>s+r.revenue,0)}};
  }
  manageUser(u,uid,b){this.admin(u);const target=this.user(uid);ensure(target.role==='driver','Administrator accounts cannot be changed here.');return this.tx(()=>{if(b.status){choices(b.status,['active','suspended'],'account status');if(b.status==='suspended'){ensure(!this.one("SELECT id FROM sessions WHERE user_id=? AND status='charging'",target.id),'End the active charging session before suspending this driver.');for(const r of this.all("SELECT * FROM reservations WHERE user_id=? AND status='confirmed'",target.id))this.cancelRecord(r,'cancelled','Account suspended by administrator. No fee.',u.id);}this.run('UPDATE users SET status=?,reason=?,token_version=token_version+1 WHERE id=?',b.status,text(b.reason||'','Reason',b.status==='suspended'?3:0,200),target.id);}if(b.reset_no_shows)this.run('UPDATE users SET no_shows=0,suspended_until=0 WHERE id=?',target.id);this.audit(u.id,'user.updated',target.id,b);return publicUser(this.user(target.id));});}
  backup(u){if(u)this.admin(u);const dir=join(this.dataDir,'backups');mkdirSync(dir,{recursive:true});const name=`chargespot-${Date.now()}-${randomInt(1000,9999)}.sqlite`;this.db.prepare('VACUUM INTO ?').run(join(dir,name));this.audit(u?.id,'backup.created',name);this.lastBackup=this.clock();return {name,size:statSync(join(dir,name)).size};}
  backups(u){this.admin(u);const dir=join(this.dataDir,'backups');mkdirSync(dir,{recursive:true});return readdirSync(dir).filter(n=>/^chargespot-\d+-\d+\.sqlite$/.test(n)).sort().reverse().map(name=>({name,size:statSync(join(dir,name)).size,created_at:statSync(join(dir,name)).mtimeMs}));}
  restore(u,b){this.admin(u);ensure(b.confirm==='RESTORE','Type RESTORE to confirm.');ensure(this.backups(u).some(x=>x.name===b.name),'Backup not found.',404);const path=join(this.dataDir,'backups',b.name),source=new DatabaseSync(path,{readOnly:true});
    try{ensure(source.prepare('PRAGMA integrity_check').get().integrity_check==='ok','Backup integrity check failed.');ensure(source.prepare('PRAGMA foreign_key_check').all().length===0,'Backup has invalid relationships.');for(const t of ['users','tokens','vehicles','methods','stations','chargers','reservations','maintenance','sessions','payments','notifications','audit','settings'])ensure(JSON.stringify(source.prepare(`PRAGMA table_info(${t})`).all().map(c=>[c.name,c.type]))===JSON.stringify(this.all(`PRAGMA table_info(${t})`).map(c=>[c.name,c.type])),'Backup schema is not compatible.');}finally{source.close();}
    const currentVersion=this.one('SELECT coalesce(max(token_version),0) n FROM users').n;
    const safety=this.backup(u);this.db.prepare('ATTACH DATABASE ? AS restored').run(path);
    const tables=['users','tokens','vehicles','methods','stations','chargers','reservations','maintenance','sessions','payments','notifications','audit','settings'];
    // Device subscriptions are intentionally revoked on restore. Old queued
    // reminders must not be delivered for a restored/cancelled booking.
    try{this.tx(()=>{this.db.exec('PRAGMA defer_foreign_keys=ON');this.run('DELETE FROM push_deliveries');this.run('DELETE FROM push_subscriptions');for(const t of [...tables].reverse())this.db.exec(`DELETE FROM main.${t}`);for(const t of tables)this.db.exec(`INSERT INTO main.${t} SELECT * FROM restored.${t}`);const nextVersion=Math.max(currentVersion,this.one('SELECT coalesce(max(token_version),0) n FROM users').n)+1;this.run('UPDATE users SET token_version=?',nextVersion);this.audit(u.id,'backup.restored',b.name,{safety:safety.name});});}finally{this.db.exec('DETACH DATABASE restored');}
    this.offset=Number(this.one("SELECT value FROM settings WHERE key='clock_offset'")?.value||0);this.lastTick=this.now();this.tick();return {message:'Backup restored and all sessions signed out.',safety:safety.name};
  }
}
