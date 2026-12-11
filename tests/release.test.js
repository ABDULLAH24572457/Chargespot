import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase,seed } from '../server/database.js';
import { ChargeSpot } from '../server/service.js';
import { createApp } from '../server/app.js';

const MIN=60000,HOUR=60*MIN,DAY=24*HOUR;
function fixture(t){let now=Date.UTC(2026,11,9,9);const db=openDatabase(':memory:');seed(db,now);const s=new ChargeSpot(db,{clock:()=>now});t.after(()=>db.close());return {s,driver:s.user(2),admin:s.user(1),advance:m=>{now+=m*MIN;s.tick();}};}
const booking=(s,cid=1,start=s.now()+2*HOUR)=>({charger_id:cid,vehicle_id:1,start_at:start,end_at:start+HOUR});

test('release UC-23: create, view, edit, deactivate and reactivate a station without deleting its record',t=>{
  const {s,driver,admin}=fixture(t);
  let station=s.saveStation(admin,{name:'Release Test Station',address:'Riyadh test location',lat:24.766,lng:46.643,hours:'00:00-24:00',amenities:'Parking',active:true});
  s.saveCharger(admin,{station_id:station.id,label:'DC-TEST',connector:'CCS2',power_type:'DC',power:50,price_sar:1,sensor_id:'RELEASE-STATION-SENSOR'});s.tick();
  assert.ok(s.stations(driver).some(x=>x.id===station.id));
  station=s.saveStation(admin,{...station,name:'Updated Release Station',active:true},station.id);assert.equal(s.one('SELECT name FROM stations WHERE id=?',station.id).name,'Updated Release Station');
  s.saveStation(admin,{...station,active:false},station.id);assert.ok(!s.stations(driver).some(x=>x.id===station.id));assert.ok(s.one('SELECT id FROM stations WHERE id=?',station.id));
  s.saveStation(admin,{...station,active:true},station.id);assert.ok(s.stations(driver).some(x=>x.id===station.id));
  assert.ok(s.one("SELECT id FROM audit WHERE entity=? AND action='station.saved'",String(station.id)));
});

test('release UC-24: register and edit charger specifications and reject duplicate identifiers',t=>{
  const {s,admin}=fixture(t);const input={station_id:1,label:'DC-NEW',connector:'CCS2',power_type:'DC',power:50,price_sar:0.9,sensor_id:'RELEASE-CHARGER-SENSOR'};
  const charger=s.saveCharger(admin,input);assert.equal(charger.status,'out_of_service');s.tick();assert.equal(s.chargerView(s.charger(charger.id)).status,'available');
  const edited=s.saveCharger(admin,{...input,power:75,price_sar:1.2},charger.id);assert.equal(edited.power,75);assert.equal(edited.price,120);
  assert.throws(()=>s.saveCharger(admin,{...input,sensor_id:'RELEASE-DUPLICATE-SENSOR'}),/UNIQUE/);
  assert.throws(()=>s.saveCharger(admin,{...input,label:'DC-BAD',sensor_id:'RELEASE-BAD',price_sar:-1}),/between/);
});

test('release UC-09: combined connector, price, distance and availability filters return matching options',t=>{
  const {s,driver,admin}=fixture(t);s.status(admin,2,{status:'occupied'});
  const results=s.stations(driver,{lat:24.766,lng:46.643,radius:1,connector:'CCS2',maxPrice:1.2,available:'true'});
  assert.equal(results.length,1);assert.equal(results[0].id,1);assert.equal(results[0].matching,1);assert.equal(results[0].available,1);assert.equal(results[0].min_price,1.1);
  assert.equal(s.stations(driver,{lat:24.766,lng:46.643,radius:1,connector:'CCS2',maxPrice:1,available:'true'}).length,0);
});

test('release UC-28: daily, weekly and monthly reports reconcile seeded sessions, energy and collected revenue',t=>{
  const {s,admin}=fixture(t);
  for(const [period,days] of [['daily',1],['weekly',7],['monthly',30]]){
    const result=s.report(admin,period);assert.equal(result.period,period);assert.equal(result.end-result.start,days*DAY);assert.equal(result.totals.sessions,1);assert.equal(result.totals.kwh,24.8);assert.equal(result.totals.revenue,27.28);
    assert.equal(result.rows.reduce((sum,r)=>sum+r.sessions,0),result.totals.sessions);assert.equal(result.rows.reduce((sum,r)=>sum+r.revenue,0),result.totals.revenue);
    assert.ok(result.rows.every(r=>r.utilization>=0&&r.utilization<=100));
  }
});

test('release UC-27: dashboard metrics reflect a reservation, live session and unpaid completion',t=>{
  const {s,driver,admin,advance}=fixture(t);s.reserve(driver,booking(s,2));
  const r=s.reserve(driver,{charger_id:1,vehicle_id:1,charge_now:true,duration:30});const se=s.checkin(driver,r.id,{code:r.code,charger_id:1,plugged:true,target:40});
  let d=s.dashboard(admin);assert.equal(d.stations,6);assert.equal(d.chargers,18);assert.equal(d.reservations,1);assert.equal(d.active_sessions,1);assert.equal(d.occupied,1);assert.equal(d.today_sessions,1);assert.equal(d.revenue,27.28);
  advance(1);s.stop(driver,se.id);d=s.dashboard(admin);assert.equal(d.active_sessions,0);assert.equal(d.outstanding,2.75);assert.equal(d.revenue,27.28);
});

test('release UC-22: confirmation, charging, payment, reminder and cancellation notifications are recorded',t=>{
  const {s,driver,advance}=fixture(t);const r=s.reserve(driver,{charger_id:1,vehicle_id:1,charge_now:true,duration:30});const se=s.checkin(driver,r.id,{code:r.code,charger_id:1,plugged:true,target:0.1});advance(1);s.pay(driver,se.id,{method_id:1});
  const upcoming=s.reserve(driver,booking(s,2,s.now()+20*MIN));advance(10);s.cancel(driver,upcoming.id);
  const titles=s.all('SELECT title FROM notifications WHERE user_id=?',driver.id).map(n=>n.title);
  for(const title of ['Reservation confirmed','Charging started','Charging complete','Payment confirmed','Charging reminder','Reservation cancelled'])assert.ok(titles.includes(title),title);
});

test('release UC-05: saving and editing a vehicle retains its plate, connector, power and capacity',t=>{
  const {s,driver}=fixture(t);const first=s.vehicle(driver,{name:'Release EV',plate:'TEST 123',connector:'Type 2',power_type:'AC',battery:60});
  const edited=s.vehicle(driver,{...first,name:'Updated EV',plate:'TEST 456',battery:70},first.id);const stored=s.own('vehicles',first.id,driver);
  assert.equal(edited.id,first.id);assert.equal(stored.name,'Updated EV');assert.equal(stored.plate,'TEST 456');assert.equal(stored.connector,'Type 2');assert.equal(stored.power_type,'AC');assert.equal(stored.battery,70);
});

test('release UC-06, UC-22 and UC-26: manage payment methods, read notifications, suspend and reactivate accounts through HTTP',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'chargespot-release-'));const {server}=createApp({dataDir:dir,scheduler:false});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));rmSync(dir,{recursive:true,force:true});});
  const send=async(path,method='GET',body,cookie='')=>{const r=await fetch(base+'/api'+path,{method,headers:{'Content-Type':'application/json','X-ChargeSpot-Request':'1',Cookie:cookie},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,data:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};};
  const login=async role=>send('/auth/login','POST',{email:role+'@chargespot.demo',password:role==='admin'?'Admin123!':'Driver123!'});
  const ac=(await login('admin')).cookie,dc=(await login('driver')).cookie;
  const users=await send('/admin/users','GET',null,ac);assert.equal(users.status,200);assert.ok(users.data.some(u=>u.id===2));assert.ok(users.data.every(u=>!('password' in u)));
  const method=await send('/methods','POST',{label:'Release test method',last4:'1234',outcome:'success'},dc);assert.equal(method.status,201);assert.equal(method.data.last4,'1234');assert.equal((await send('/methods/'+method.data.id,'DELETE',{},dc)).status,200);
  await send('/notifications/read','POST',{},dc);assert.ok((await send('/state','GET',null,dc)).data.notifications.every(n=>n.read===1));
  const suspended=await send('/admin/users/2','PUT',{status:'suspended',reason:'Release test suspension'},ac);assert.equal(suspended.status,200);assert.equal(suspended.data.status,'suspended');assert.equal((await send('/state','GET',null,dc)).status,401);assert.equal((await login('driver')).status,403);
  assert.equal((await send('/admin/users/2','PUT',{status:'active',reason:'Release test complete'},ac)).status,200);assert.equal((await login('driver')).status,200);
});
