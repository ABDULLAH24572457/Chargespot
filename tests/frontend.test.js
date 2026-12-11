import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Window } from 'happy-dom';
import { createApp } from '../server/app.js';

test('frontend renders every driver/admin page and completes a reserve-check-in-pay journey',async t=>{
  let current=Date.now();const dir=mkdtempSync(join(tmpdir(),'chargespot-dom-'));const {server,service}=createApp({dataDir:dir,scheduler:false,clock:()=>current});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  service.vehicle(service.user(2),{name:'Second AC car',plate:'AC 456',connector:'Type 2',power_type:'AC',battery:60});
  const base='http://127.0.0.1:'+server.address().port;const window=new Window({url:base,settings:{disableCSSFileLoading:true,disableJavaScriptFileLoading:true,disableIframePageLoading:true}});
  t.after(async()=>{await window.happyDOM.abort();await new Promise(resolve=>server.close(resolve));rmSync(dir,{recursive:true,force:true});});
  let cookie='';window.fetch=async(url,options={})=>{const response=await fetch(new URL(url,base),{...options,headers:{...options.headers,Cookie:cookie}});const next=response.headers.get('set-cookie');if(next)cookie=next.split(';')[0];return response;};
  window.document.write(readFileSync(new URL('../public/index.html',import.meta.url),'utf8').replace(/<script[^>]*>.*?<\/script>/gs,''));
  const source=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');await window.eval(`(async()=>{${source}\n})()`);
  const doc=window.document;
  const waitFor=async(predicate,label)=>{const end=Date.now()+5000;while(Date.now()<end){if(predicate())return;await new Promise(r=>setTimeout(r,20));}throw new Error(`${label}: ${doc.body.textContent.slice(-1400)}`);};
  const click=selector=>{const node=doc.querySelector(selector);assert.ok(node,selector);node.click();};
  const submit=selector=>{const form=doc.querySelector(selector);assert.ok(form,selector);form.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));};
  const login=async role=>{click(`[data-action="demo"][data-id="${role}"]`);submit('[data-form="login"]');await waitFor(()=>doc.querySelector('.sidebar'),`${role} login`);};
  assert.ok(doc.querySelector('[data-form="login"] [name="role"]'));
  await login('driver');assert.equal(doc.querySelector('[data-form="search"] [name="vehicle_id"]').value,'1');assert.match(doc.body.textContent,/stations nearby/);
  for(const page of ['reservations','charging','history','vehicles','wallet','profile','notifications','find']){click(`[data-action="navigate"][data-id="${page}"]`);await waitFor(()=>doc.querySelector('.breadcrumb strong')?.textContent.includes(({reservations:'Reservations',charging:'Charging session',history:'History & receipts',vehicles:'My vehicles',wallet:'Payment methods',profile:'My profile',notifications:'Notifications',find:'Find stations'})[page]),page);assert.ok(doc.querySelector('#main-content').textContent.length>50);}
  click('[data-action="station-detail"]');await waitFor(()=>doc.querySelector('#modal[open]'),'station detail');click('[data-action="charge-now"][data-id="1"]');await waitFor(()=>doc.querySelector('[data-form="booking"]'),'booking form');const carChoice=doc.querySelector('[data-form="booking"] [name="vehicle_id"]');carChoice.value='2';carChoice.dispatchEvent(new window.Event('change',{bubbles:true}));assert.equal(doc.querySelector('[data-form="booking"] [name="charger_id"]').value,'3');carChoice.value='1';carChoice.dispatchEvent(new window.Event('change',{bubbles:true}));assert.equal(doc.querySelector('[data-form="booking"] [name="charger_id"]').value,'1');submit('[data-form="booking"]');await waitFor(()=>doc.querySelector('.code'),'confirmation');const code=doc.querySelector('.code').textContent.trim();assert.match(doc.querySelector('#modal a[href*="google.com/maps"]').href,/destination=24.766,46.643/);click('#modal [data-action="checkin"]');await waitFor(()=>doc.querySelector('[data-form="checkin"]'),'check-in form');doc.querySelector('[name="code"]').value=code;doc.querySelector('[name="target"]').value='0.1';doc.querySelector('[name="plugged"]').checked=true;submit('[data-form="checkin"]');await waitFor(()=>doc.body.textContent.includes('Your charging session')&&!doc.querySelector('#modal[open]'),'charging screen');
  // Advance an injected clock instead of depending on a real-time scheduler race.
  current+=60000;service.tick();click('[data-action="navigate"][data-id="history"]');await waitFor(()=>doc.querySelector('[data-action="pay"]'),'unpaid session');click('[data-action="pay"]');await waitFor(()=>doc.querySelector('[data-form="pay"]'),'payment form');submit('[data-form="pay"]');await waitFor(()=>doc.querySelector('#modal-title')?.textContent==='Payment confirmed','payment receipt');assert.ok(doc.querySelector('#modal a[download]'));click('#modal [data-action="close"]');click('[data-action="logout"]');await waitFor(()=>doc.querySelector('[data-form="login"]'),'logout');
  await login('admin');for(const [page,title] of [['stations','Stations & chargers'],['users','Driver accounts'],['reports','Usage reports'],['simulator','IoT simulator'],['backups','Backup & restore'],['audit','Activity log'],['overview','Overview']]){click(`[data-action="navigate"][data-id="${page}"]`);await waitFor(()=>doc.querySelector('.breadcrumb strong')?.textContent.includes(title),page);assert.ok(doc.querySelector('#main-content').textContent.length>50);}
  assert.equal(doc.querySelectorAll('.form-error:not(:empty)').length,0);
});
