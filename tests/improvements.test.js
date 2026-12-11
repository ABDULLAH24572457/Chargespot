import test from 'node:test';
import assert from 'node:assert/strict';
import { createECDH, randomBytes, hkdfSync, createDecipheriv, createPublicKey, verify } from 'node:crypto';
import { openDatabase, seed } from '../server/database.js';
import { ChargeSpot } from '../server/service.js';
import { createApp } from '../server/app.js';
import { validateSubscription, sendWebPush, pendingPush } from '../server/push.js';
import { DocumentPDF, receiptPDF, reportPDF } from '../server/pdf.js';

const MIN=60000,base=Date.UTC(2026,11,11,9);
function fixture(t){let now=base;const db=openDatabase(':memory:');seed(db,now);const s=new ChargeSpot(db,{clock:()=>now});t.after(()=>db.close());return {s,driver:s.user(2),admin:s.user(1),advance:m=>{now+=m*MIN;s.tick();}};}
function subscription(){const receiver=createECDH('prime256v1');receiver.generateKeys();const auth=randomBytes(16);return {receiver,auth,value:{endpoint:'https://fcm.googleapis.com/fcm/send/test-device',keys:{p256dh:receiver.getPublicKey().toString('base64url'),auth:auth.toString('base64url')}}};}
function subscribe(s,user=2){const sub=subscription();s.run('INSERT INTO push_subscriptions(user_id,endpoint,p256dh,auth,created_at) VALUES(?,?,?,?,?)',user,sub.value.endpoint,sub.value.keys.p256dh,sub.value.keys.auth,s.now());return sub;}
const booking=(s,start=s.now()+20*MIN)=>({charger_id:1,vehicle_id:1,start_at:start,end_at:start+60*MIN});

test('saved-car filtering checks both connector and power type and protects vehicle ownership',t=>{
  const {s,driver}=fixture(t);
  assert.ok(s.stations(driver,{vehicle_id:1}).every(st=>st.chargers.every(c=>c.connector==='CCS2'&&c.power_type==='DC')));
  const ac=s.vehicle(driver,{name:'AC family car',plate:'AC 123',connector:'Type 2',power_type:'AC',battery:60});
  assert.ok(s.stations(driver,{vehicle_id:ac.id}).every(st=>st.chargers.every(c=>c.connector==='Type 2'&&c.power_type==='AC')));
  const wrongPower=s.vehicle(driver,{name:'DC-only Type 2',plate:'DC 123',connector:'Type 2',power_type:'DC',battery:60});
  assert.equal(s.stations(driver,{vehicle_id:wrongPower.id}).length,0);
  assert.throws(()=>s.stations(driver,{vehicle_id:999}),/not found/);
});

test('confirmed bookings can change inside the former cutoff and during grace; checked-in bookings cannot',t=>{
  const {s,driver,advance}=fixture(t);const r=s.reserve(driver,booking(s,s.now()+MIN));
  assert.equal(s.reserve(driver,{...booking(s,r.start_at),end_at:r.end_at+30*MIN},r.id).code,r.code);
  advance(2);const updated=s.reserve(driver,{...booking(s,r.start_at),end_at:r.end_at+60*MIN},r.id);assert.equal(updated.start_at,r.start_at);
  assert.throws(()=>s.reserve(driver,booking(s,s.now()-MIN/2),r.id),/past/);
  s.checkin(driver,r.id,{code:r.code,charger_id:1,plugged:true,target:20});
  assert.throws(()=>s.reserve(driver,booking(s,s.now()+MIN),r.id),/confirmed/);
});

test('10-minute reminders contain the code, do not fire early, and enqueue once per subscribed device',t=>{
  const {s,driver,advance}=fixture(t);subscribe(s);const r=s.reserve(driver,booking(s));
  advance(9);assert.equal(s.all("SELECT * FROM notifications WHERE title='Charging reminder'").length,0);
  advance(1);const notes=s.all("SELECT * FROM notifications WHERE title='Charging reminder'");assert.equal(notes.length,1);assert.ok(notes[0].message.includes(r.code));assert.match(notes[0].message,/10 minutes/);
  assert.equal(pendingPush(s).length,1);s.tick();assert.equal(pendingPush(s).length,1);
  s.cancel(driver,r.id);assert.equal(pendingPush(s).length,0);
});

test('rescheduling invalidates an old pending reminder and a cancelled booking sends none',t=>{
  const {s,driver,advance}=fixture(t);subscribe(s);const r=s.reserve(driver,booking(s));advance(10);assert.equal(pendingPush(s).length,1);
  s.reserve(driver,booking(s,s.now()+50*MIN),r.id);assert.equal(pendingPush(s).length,0);
  advance(40);assert.equal(pendingPush(s).length,1);s.cancel(driver,r.id);assert.equal(pendingPush(s).length,0);
});

test('Web Push message decrypts using receiver-side HKDF/AES-GCM and its VAPID signature verifies',async()=>{
  const sub=subscription(),secret='test-signing-secret',payload={title:'Charging reminder',body:'Check-in code: 123456',url:'/?reservation=CS-TEST'};
  validateSubscription(sub.value);
  await sendWebPush(sub.value,payload,secret,async(endpoint,request)=>{
    assert.equal(endpoint.origin,'https://fcm.googleapis.com');assert.equal(request.headers['Content-Encoding'],'aes128gcm');
    const encrypted=request.body,salt=encrypted.subarray(0,16),keyLength=encrypted[20],sender=encrypted.subarray(21,21+keyLength),ciphertext=encrypted.subarray(21+keyLength);
    assert.equal(encrypted.readUInt32BE(16),4096);
    const shared=sub.receiver.computeSecret(sender),info=Buffer.concat([Buffer.from('WebPush: info\0'),sub.receiver.getPublicKey(),sender]);
    const ikm=Buffer.from(hkdfSync('sha256',shared,sub.auth,info,32));
    const cek=Buffer.from(hkdfSync('sha256',ikm,salt,Buffer.from('Content-Encoding: aes128gcm\0'),16));
    const nonce=Buffer.from(hkdfSync('sha256',ikm,salt,Buffer.from('Content-Encoding: nonce\0'),12));
    const decipher=createDecipheriv('aes-128-gcm',cek,nonce);decipher.setAuthTag(ciphertext.subarray(-16));
    const plain=Buffer.concat([decipher.update(ciphertext.subarray(0,-16)),decipher.final()]);assert.equal(plain.at(-1),2);assert.deepEqual(JSON.parse(plain.subarray(0,-1)),payload);
    const [,token,key]=request.headers.Authorization.match(/^vapid t=([^,]+), k=(.+)$/);const [header,claims,signature]=token.split('.');const pub=Buffer.from(key,'base64url');
    const jwk={kty:'EC',crv:'P-256',x:pub.subarray(1,33).toString('base64url'),y:pub.subarray(33).toString('base64url')};
    assert.ok(verify('sha256',Buffer.from(header+'.'+claims),{key:createPublicKey({key:jwk,format:'jwk'}),dsaEncoding:'ieee-p1363'},Buffer.from(signature,'base64url')));
    assert.equal(JSON.parse(Buffer.from(claims,'base64url')).aud,endpoint.origin);return {ok:true,status:201};
  });
  assert.throws(()=>validateSubscription({...sub.value,endpoint:'https://127.0.0.1/admin'}),/provider/);
  assert.throws(()=>validateSubscription({...sub.value,endpoint:'http://fcm.googleapis.com/test'}),/provider/);
});

test('workspace returns one consistent driver/admin directory, all admin stations, and reservation coordinates',async t=>{
  const runtime=createApp({database:':memory:',scheduler:false,clock:()=>base});const {server,service}=runtime;await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
  const origin='http://127.0.0.1:'+server.address().port;
  const call=async(path,method='GET',body,cookie='')=>fetch(origin+'/api'+path,{method,headers:{'Content-Type':'application/json','X-ChargeSpot-Request':'1',Cookie:cookie},...(body?{body:JSON.stringify(body)}:{})});
  const wrong=await call('/auth/login','POST',{email:'driver@chargespot.demo',password:'Driver123!',role:'admin'});assert.equal(wrong.status,403);assert.equal(wrong.headers.get('set-cookie'),null);
  const login=await call('/auth/login','POST',{email:'driver@chargespot.demo',password:'Driver123!',role:'driver'}),dc=login.headers.get('set-cookie').split(';')[0];
  const booked=service.reserve(service.user(2),booking(service));
  const driver=await (await call('/workspace?page=find',undefined,undefined,dc)).json();assert.equal(driver.selectedVehicleId,'1');assert.equal(driver.reservations.find(r=>r.id===booked.id).station_lat,24.766);
  assert.ok(driver.stations.every(s=>s.chargers.every(c=>c.connector==='CCS2')));
  const adminLogin=await call('/auth/login','POST',{email:'admin@chargespot.demo',password:'Admin123!',role:'admin'}),ac=adminLogin.headers.get('set-cookie').split(';')[0];
  const admin=await (await call('/workspace?page=stations&lat=0&lng=0&radius=1&vehicle_id=999',undefined,undefined,ac)).json();assert.equal(admin.stations.length,6);assert.deepEqual(admin.stationDirectory,driver.stationDirectory);assert.equal(admin.stationDirectory.length,14);
  const receipt=await call('/receipts/DEMO-RECEIPT',undefined,undefined,dc);assert.equal(receipt.headers.get('content-type'),'application/pdf');assert.match(receipt.headers.get('content-disposition'),/\.pdf/);assert.ok(Buffer.from(await receipt.arrayBuffer()).subarray(0,8).toString().startsWith('%PDF-'));
  const report=await call('/admin/report?period=weekly&format=pdf',undefined,undefined,ac);assert.equal(report.headers.get('content-type'),'application/pdf');
  assert.equal((await call('/admin/report?period=weekly&format=pdf',undefined,undefined,dc)).status,403);
  const st=subscription();assert.equal((await call('/push/subscription','POST',st.value,dc)).status,200);assert.equal(service.one('SELECT count(*) n FROM push_subscriptions').n,1);
  assert.equal((await call('/push/subscription','DELETE',{endpoint:st.value.endpoint},dc)).status,200);assert.equal(service.one('SELECT count(*) n FROM push_subscriptions').n,0);
});

test('PDF exports include embedded fonts, Unicode and multiple A4 pages without HTML output',t=>{
  const {s,driver,admin}=fixture(t),payment=s.own('payments','DEMO-RECEIPT',driver),session=s.own('sessions',payment.session_id,driver);
  const receipt=receiptPDF(payment,session,s.charger(1),{...driver,name:'عبدالله / Abdullah'});assert.ok(receipt.subarray(0,8).toString().startsWith('%PDF-'));assert.match(receipt.toString('latin1'),/\/FontFile2/);
  const report=reportPDF(s.report(admin,'weekly'));assert.ok(report.length>10000);
  const pdf=new DocumentPDF('Stress report','Long names and repeated table headers','CS 1350 / Test');pdf.table(['Station','Count'],Array.from({length:100},(_,i)=>['Very long station name repeated for sensible wrapping '+i,i]),[400,111]);
  const bytes=pdf.bytes();assert.ok((bytes.toString('latin1').match(/\/Type \/Page\b/g)||[]).length>2);
});
