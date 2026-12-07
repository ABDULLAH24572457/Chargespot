import { getStore } from '@netlify/blobs';
import { createCloudHandler } from '../../server/cloud.js';

export default async function(){
  const store=getStore({name:'chargespot-app',consistency:'strong'});
  const response=await createCloudHandler({store})(null,{scheduled:true});
  if(!response.ok)throw new Error('ChargeSpot maintenance failed.');
}

export const config={schedule:'* * * * *'};
