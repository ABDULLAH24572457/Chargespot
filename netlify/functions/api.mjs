import { getStore } from '@netlify/blobs';
import { createCloudHandler } from '../../server/cloud.js';

export default async function(request){
  try{
    const store=getStore({name:'chargespot-app',consistency:'strong'});
    return await createCloudHandler({store})(request);
  }catch(error){
    console.error('ChargeSpot function initialization failed:',error.message);
    return Response.json({error:'The server storage is unavailable. Check the Netlify function logs.'},{status:503,headers:{'Cache-Control':'no-store'}});
  }
}

export const config={path:'/api/*'};
