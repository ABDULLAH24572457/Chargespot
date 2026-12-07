import { EventEmitter } from 'node:events';

// In-process topic broker: the same topic/payload contract can use a real MQTT adapter.
export class SimulatedIoT {
  constructor(){this.broker=new EventEmitter();this.events=[];}
  publish(topic,payload){this.events.unshift({topic,payload});this.events.length=Math.min(this.events.length,100);this.broker.emit(topic,payload);}
  command(charger,action,now){
    const acknowledged=Boolean(charger.online && charger.lock_ack && now-charger.last_heartbeat<90000);
    this.publish(`chargespot/${charger.sensor_id}/command`,{action,timestamp:now});
    this.publish(`chargespot/${charger.sensor_id}/ack`,{action,acknowledged,timestamp:now});
    return acknowledged;
  }
}
export class MockPayments {
  pay(session,method){return {status:method.outcome==='success'?'paid':method.outcome,reference:`SIM-${session.id}`};}
}
export function distanceKm(a,b,c,d){
  const rad=x=>x*Math.PI/180;
  const h=Math.sin(rad(c-a)/2)**2+Math.cos(rad(a))*Math.cos(rad(c))*Math.sin(rad(d-b)/2)**2;
  return 6371*2*Math.atan2(Math.sqrt(h),Math.sqrt(1-h));
}
