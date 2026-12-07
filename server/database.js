import { DatabaseSync } from 'node:sqlite';
import { readFileSync, mkdirSync, existsSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashPassword, opaque } from './security.js';

const here=dirname(fileURLToPath(import.meta.url));
export function openDatabase(path) {
  if(path!==':memory:') mkdirSync(dirname(path),{recursive:true});
  const db=new DatabaseSync(path);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;');
  const schemaPath=existsSync(join(here,'schema.sql'))?join(here,'schema.sql'):join(process.cwd(),'server','schema.sql');
  db.exec(readFileSync(schemaPath,'utf8'));
  return db;
}
export function secretFor(dataDir) {
  const file=join(dataDir,'jwt-secret');
  mkdirSync(dataDir,{recursive:true});
  if(!existsSync(file)) writeFileSync(file,opaque(),{mode:0o600});
  return readFileSync(file,'utf8').trim();
}
export function seed(db,now=Date.now()) {
  if(db.prepare('SELECT count(*) n FROM users').get().n) return;
  const user=db.prepare('INSERT INTO users(name,email,phone,password,role,created_at) VALUES(?,?,?,?,?,?)');
  user.run('ChargeSpot Admin','admin@chargespot.demo','+966500000001',hashPassword('Admin123!'),'admin',now);
  user.run('Abdullah','driver@chargespot.demo','+966500000002',hashPassword('Driver123!'),'driver',now);
  db.prepare('INSERT INTO vehicles(user_id,name,plate,connector,power_type,battery) VALUES(2,?,?,?,?,?)').run('Hyundai IONIQ 5','KSA 2048','CCS2','DC',77.4);
  db.prepare('INSERT INTO methods(user_id,label,last4,outcome) VALUES(2,?,?,?)').run('Demo Visa','4242','success');
  const rows=[
    ['KAFD Charging Hub','King Abdullah Financial District, Riyadh',24.766,46.643,'Coffee,Wi-Fi,Restrooms','00:00-24:00'],
    ['Riyadh Park','Al Aqiq, Northern Ring Road, Riyadh',24.757,46.63,'Shopping,Coffee,Restrooms','00:00-24:00'],
    ['The Boulevard','Hittin, Prince Turki Road, Riyadh',24.768,46.604,'Dining,Wi-Fi,Parking','08:00-24:00'],
    ['Olaya Urban Station','Olaya Street, Riyadh',24.703,46.676,'Coffee,Restrooms','00:00-24:00'],
    ['Imam University','Al Falah, Imam University, Riyadh',24.811,46.712,'Parking,Restrooms','06:00-23:00'],
    ['King Khalid Airport','Airport Road, Riyadh',24.957,46.699,'Coffee,Wi-Fi,Restrooms','00:00-24:00']
  ];
  const station=db.prepare('INSERT INTO stations(name,address,lat,lng,amenities,hours,created_at) VALUES(?,?,?,?,?,?,?)');
  const charger=db.prepare('INSERT INTO chargers(station_id,label,connector,power_type,power,price,sensor_id,physical_status,last_heartbeat) VALUES(?,?,?,?,?,?,?,?,?)');
  for(const [i,row] of rows.entries()) {
    const id=Number(station.run(...row,now-30*86400000).lastInsertRowid);
    charger.run(id,'DC-01','CCS2','DC',150,110,`CS-${id}-01`,'available',now);
    charger.run(id,'DC-02','CCS2','DC',50,85,`CS-${id}-02`,i===2?'out_of_service':'available',now);
    charger.run(id,'AC-01','Type 2','AC',22,65,`CS-${id}-03`,'available',now);
  }
  // Historical example, explicitly labelled; never counts as a live booking.
  const start=now-86400000+3600000;
  db.prepare("INSERT INTO reservations(id,user_id,charger_id,vehicle_id,start_at,end_at,status,code,tariff,created_at) VALUES('DEMO-HISTORY',2,1,1,?,?,'completed','000000',110,?)").run(start,start+3600000,start);
  db.prepare("INSERT INTO sessions(id,reservation_id,user_id,charger_id,start_at,end_at,meter_start,meter_end,energy,cost,tariff,target,status,stop_reason) VALUES('DEMO-SESSION','DEMO-HISTORY',2,1,?,?,0,24.8,24.8,2728,110,24.8,'settled','Demo historical session')").run(start,start+3600000);
  db.prepare("INSERT INTO payments(id,session_id,user_id,amount,status,last4,created_at) VALUES('DEMO-RECEIPT','DEMO-SESSION',2,2728,'paid','4242',?)").run(start+3600000);
  db.prepare('INSERT INTO notifications(user_id,title,message,created_at) VALUES(2,?,?,?)').run('Welcome to ChargeSpot','Your demo vehicle and test payment method are ready. All charging and payments are simulated.',now);
}
