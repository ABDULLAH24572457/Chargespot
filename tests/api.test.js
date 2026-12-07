import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.js';

test('HTTP API enforces authentication, role boundaries, ownership, CSRF, concurrent reservations and receipts',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'chargespot-api-'));const {server,service}=createApp({dataDir:dir,scheduler:false});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));rmSync(dir,{recursive:true,force:true});});
  const call=async(path,method='GET',body,cookie='',headers={})=>{const r=await fetch(base+path,{method,headers:{'Content-Type':'application/json','X-ChargeSpot-Request':'1',Cookie:cookie,...headers},...(body?{body:JSON.stringify(body)}:{})});const data=await r.text();return {status:r.status,data,body:()=>JSON.parse(data),cookie:r.headers.get('set-cookie')?.split(';')[0],headers:r.headers};};
  assert.equal((await call('/api/state')).status,401);
  const login=await call('/api/auth/login','POST',{email:'driver@chargespot.demo',password:'Driver123!'});assert.equal(login.status,200);assert.match(login.headers.get('set-cookie'),/HttpOnly/);const dc=login.cookie;
  assert.equal((await call('/api/admin/users','GET',null,dc)).status,403);
  assert.equal((await call('/api/vehicles/1','PUT',{name:'Attack'},dc,{Origin:'https://evil.example'})).status,403);
  assert.equal((await call('/api/profile','PUT',{name:'Attack'},dc,{'X-ChargeSpot-Request':''})).status,403);
  const profile=await call('/api/state','GET',null,dc);assert.equal(profile.status,200);assert.ok(!profile.data.includes('password'));assert.ok(!profile.data.includes('token_version'));
  const start=Date.now()+7200000,body={charger_id:1,vehicle_id:1,start_at:start,end_at:start+3600000};
  const competing=await Promise.all([call('/api/reservations','POST',body,dc),call('/api/reservations','POST',body,dc)]);assert.deepEqual(competing.map(r=>r.status).sort(),[201,409]);
  const reg=await call('/api/auth/register','POST',{name:'Other Driver',email:'other@example.com',phone:'+966599999995',password:'Other123!',terms:true});const activated=await call('/api/auth/verify','POST',{token:reg.body().verificationToken});const oc=activated.cookie;assert.equal((await call('/api/vehicles/1','PUT',{name:'Hijack'},oc)).status,404);assert.equal((await call('/api/receipts/DEMO-RECEIPT','GET',null,oc)).status,404);assert.equal((await call('/api/receipts/DEMO-RECEIPT','GET',null,dc)).status,200);
  const al=await call('/api/auth/login','POST',{email:'admin@chargespot.demo',password:'Admin123!'}),ac=al.cookie;assert.equal((await call('/api/admin/dashboard','GET',null,ac)).status,200);assert.equal((await call('/api/admin/report?period=weekly&format=csv','GET',null,ac)).status,200);
  assert.equal((await call('/api/auth/logout','POST',{},dc)).status,200);assert.equal((await call('/api/state','GET',null,dc)).status,401);
  assert.equal((await call('/server/schema.sql')).status,404);assert.equal((await call('/')).status,200);
});
