import test from 'node:test';
import assert from 'node:assert/strict';
import { createCloudHandler } from '../server/cloud.js';
import { createECDH, randomBytes } from 'node:crypto';

class MemoryBlobs {
  values=new Map();revision=0;conflicts=0;
  async getWithMetadata(key){const v=this.values.get(key);return v?{data:structuredClone(v.data),etag:v.etag,metadata:{}}:null;}
  async get(key){const v=this.values.get(key);return v?Uint8Array.from(v.data).buffer:null;}
  async setJSON(key,data,options){return this.write(key,structuredClone(data),options);}
  async set(key,data,options){return this.write(key,Uint8Array.from(data),options);}
  write(key,data,{onlyIfMatch,onlyIfNew}={}){
    const old=this.values.get(key);
    if(onlyIfNew&&old||onlyIfMatch&&old?.etag!==onlyIfMatch){this.conflicts++;return {modified:false};}
    const etag=String(++this.revision);this.values.set(key,{data,etag});return {modified:true,etag};
  }
}
function client(store,clock=()=>Date.now()){
  const send=async(path,method='GET',body,cookie='')=>{
    // A new handler on every request simulates cold invocations.
    const request=new Request('https://chargespot.example'+path,{method,headers:{'Content-Type':'application/json','X-ChargeSpot-Request':'1',Cookie:cookie,Origin:'https://chargespot.example'},...(body?{body:JSON.stringify(body)}:{})});
    const response=await createCloudHandler({store,clock})(request);
    const raw=await response.text();return {status:response.status,body:()=>JSON.parse(raw),raw,cookie:response.headers.get('set-cookie')?.split(';')[0],headers:response.headers};
  };
  const login=async(role='driver')=>{const response=await send('/api/auth/login','POST',{email:role+'@chargespot.demo',password:role==='admin'?'Admin123!':'Driver123!'});assert.equal(response.status,200,response.raw);assert.match(response.headers.get('set-cookie'),/Secure/);return response.cookie;};
  return {send,login};
}

test('Netlify adapter routes API requests, preserves login and profile across cold starts, and protects admin access',async()=>{
  const store=new MemoryBlobs(),c=client(store);
  const health=await c.send('/api/health');assert.equal(health.status,200);assert.equal(health.body().hosting,'netlify-functions');
  const cookie=await c.login();const state=await c.send('/api/state','GET',null,cookie);assert.equal(state.status,200,state.raw);assert.equal(state.body().user.id,2);
  const profile=await c.send('/api/profile','PUT',{name:'Persistent Driver',email:'driver@chargespot.demo',phone:'+966500000002'},cookie);assert.equal(profile.status,200,profile.raw);
  const fresh=client(store);assert.equal((await fresh.send('/api/state','GET',null,cookie)).body().user.name,'Persistent Driver');
  assert.equal((await fresh.send('/api/admin/users','GET',null,cookie)).status,403);
  assert.equal((await fresh.send('/.netlify/functions/api/state','GET',null,cookie)).status,200);
  assert.equal((await fresh.send('/api/auth/logout','POST',{},cookie)).status,200);
  assert.equal((await fresh.send('/api/state','GET',null,cookie)).status,401);
});

test('Netlify concurrent invocations retry conflicting snapshots and confirm only one overlapping booking',async()=>{
  const store=new MemoryBlobs(),c=client(store);const cookie=await c.login();const start=Date.now()+7200000;
  const booking={charger_id:1,vehicle_id:1,start_at:start,end_at:start+3600000};
  const results=await Promise.all([c.send('/api/reservations','POST',booking,cookie),c.send('/api/reservations','POST',booking,cookie)]);
  assert.deepEqual(results.map(r=>r.status).sort(),[201,409]);assert.ok(store.conflicts>0,'Expected an optimistic concurrency retry');
  const state=await c.send('/api/state','GET',null,cookie);assert.equal(state.body().reservations.filter(r=>r.status==='confirmed').length,1);
});

test('Netlify charging retains elapsed time across invocations and a payment settles exactly once',async()=>{
  let now=Date.now();const store=new MemoryBlobs(),c=client(store,()=>now);const cookie=await c.login();
  const reserve=await c.send('/api/reservations','POST',{charger_id:1,vehicle_id:1,charge_now:true,duration:30},cookie);assert.equal(reserve.status,201,reserve.raw);const r=reserve.body();
  const checkin=await c.send('/api/reservations/'+r.id+'/checkin','POST',{code:r.code,charger_id:1,plugged:true,target:0.1},cookie);assert.equal(checkin.status,200,checkin.raw);const sid=checkin.body().id;
  now+=60000;const state=await c.send('/api/state','GET',null,cookie);const session=state.body().sessions.find(s=>s.id===sid);assert.equal(session.status,'unpaid');assert.equal(session.energy,0.1);assert.equal(session.cost,11);
  const responses=await Promise.all([c.send('/api/sessions/'+sid+'/pay','POST',{method_id:1},cookie),c.send('/api/sessions/'+sid+'/pay','POST',{method_id:1},cookie)]);
  assert.ok(responses.every(r=>r.status===200));assert.equal(responses[0].body().id,responses[1].body().id);
  const final=await c.send('/api/state','GET',null,cookie);assert.equal(final.body().payments.filter(p=>p.session_id===sid&&p.status==='paid').length,1);
});

test('Netlify scheduled maintenance releases no-shows and backup restore revokes old cookies',async()=>{
  let now=Date.now();const store=new MemoryBlobs(),c=client(store,()=>now),dc=await c.login(),ac=await c.login('admin');
  const booked=await c.send('/api/reservations','POST',{charger_id:1,vehicle_id:1,charge_now:true,duration:30},dc);assert.equal(booked.status,201,booked.raw);
  now+=16*60000;const task=await createCloudHandler({store,clock:()=>now})(null,{scheduled:true});assert.equal(task.status,204,await task.text());
  const state=await c.send('/api/state','GET',null,dc);assert.equal(state.body().reservations.find(r=>r.id===booked.body().id).status,'no_show');
  const created=await c.send('/api/admin/backups','POST',{},ac);assert.equal(created.status,201,created.raw);const name=created.body().name;
  assert.ok((await c.send('/api/admin/backups','GET',null,ac)).body().some(b=>b.name===name));
  assert.equal((await c.send('/api/admin/backups/'+name,'GET',null,ac)).status,200);
  const restored=await c.send('/api/admin/restore','POST',{name,confirm:'RESTORE'},ac);assert.equal(restored.status,200,restored.raw);
  assert.equal((await c.send('/api/state','GET',null,ac)).status,401);
  assert.ok(await c.login('admin'));
});

test('Netlify storage failure returns JSON and does not falsely acknowledge a write',async()=>{
  const store=new MemoryBlobs(),c=client(store),cookie=await c.login();const original=store.setJSON.bind(store);store.setJSON=async()=>{throw new Error('Simulated durable storage outage');};
  const failed=await c.send('/api/profile','PUT',{name:'Unsaved',email:'driver@chargespot.demo',phone:'+966500000002'},cookie);assert.equal(failed.status,503);assert.match(failed.body().error,/save/);
  store.setJSON=original;assert.equal((await c.send('/api/state','GET',null,cookie)).body().user.name,'Abdullah');
});

test('quiet workspace reads avoid snapshot uploads while mutations remain durable',async()=>{
  const now=Date.now(),store=new MemoryBlobs(),c=client(store,()=>now),cookie=await c.login();
  const writes=store.revision;
  for(let i=0;i<3;i++){const r=await c.send('/api/workspace?page=find','GET',null,cookie);assert.equal(r.status,200,r.raw);assert.ok(r.body().stations.length);}
  assert.equal(store.revision,writes,'Reading a quiet workspace must not upload the database');
  const changed=await c.send('/api/profile','PUT',{name:'Saved change',email:'driver@chargespot.demo',phone:'+966500000002'},cookie);assert.equal(changed.status,200,changed.raw);assert.ok(store.revision>writes);
  assert.equal((await c.send('/api/workspace','GET',null,cookie)).body().user.name,'Saved change');
});

test('background maintenance pushes the code at 10 minutes, leases concurrent sends, and persists delivery status',async()=>{
  let now=Date.now(),sent=0;const store=new MemoryBlobs(),c=client(store,()=>now),cookie=await c.login();
  const receiver=createECDH('prime256v1');receiver.generateKeys();
  const sub={endpoint:'https://fcm.googleapis.com/fcm/send/cloud-test',keys:{p256dh:receiver.getPublicKey().toString('base64url'),auth:randomBytes(16).toString('base64url')}};
  assert.equal((await c.send('/api/push/subscription','POST',sub,cookie)).status,200);
  const r=await c.send('/api/reservations','POST',{charger_id:1,vehicle_id:1,start_at:now+20*60000,end_at:now+80*60000},cookie);assert.equal(r.status,201,r.raw);
  const handler=()=>createCloudHandler({store,clock:()=>now,pushSender:async(subscription,payload)=>{sent++;assert.equal(subscription.endpoint,sub.endpoint);assert.ok(payload.body.includes(r.body().code));return {ok:true,status:201};}});
  now+=9*60000;assert.equal((await handler()(null,{scheduled:true})).status,204);assert.equal(sent,0);
  now+=60000;const outcomes=await Promise.all([handler()(null,{scheduled:true}),handler()(null,{scheduled:true})]);assert.ok(outcomes.every(r=>r.status===204));assert.equal(sent,1);
  now+=60000;assert.equal((await handler()(null,{scheduled:true})).status,204);assert.equal(sent,1,'A delivered reminder must not repeat');
});
