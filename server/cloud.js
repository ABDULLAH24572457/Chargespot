import { Readable } from 'node:stream';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, readdirSync, rmSync, statSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from './app.js';
import { opaque } from './security.js';

const STATE='state-v1';
const backupName=/^chargespot-\d+-\d+\.sqlite$/;
const DAY=86400000;
const jsonError=(message,status=503)=>Response.json({error:message},{status,headers:{'Cache-Control':'no-store'}});

// Adapt a Web Request to the existing Node HTTP listener without opening a port.
function dispatch(server,url,method,headers,body){
  return new Promise((resolve,reject)=>{
    const req=Readable.from(body.length?[body]:[]);
    req.url=url.pathname+url.search;req.method=method;
    req.headers={...headers,host:url.host};req.socket={remoteAddress:headers['x-nf-client-connection-ip']||'netlify'};
    const responseHeaders=new Headers();let status=200;
    const res={headersSent:false,
      setHeader(name,value){responseHeaders.set(name,String(value));},
      writeHead(code,values={}){status=code;this.headersSent=true;for(const [name,value] of Object.entries(values))this.setHeader(name,value);},
      end(value=''){try{resolve(new Response(method==='HEAD'?null:value,{status,headers:responseHeaders}));}catch(error){reject(error);}}
    };
    req.on('error',reject);server.emit('request',req,res);
  });
}

// The complete SQLite snapshot is the unit of optimistic concurrency. A response
// is returned only after its snapshot wins an atomic conditional Blob write.
// Competing invocations retry from fresh state and re-run all booking checks.
export function createCloudHandler({store,clock=()=>Date.now(),maxAttempts=10}={}){
  if(!store)throw new Error('A durable store is required.');
  return async function handle(request,{scheduled=false}={}){
    try{
      const original=request?new URL(request.url):new URL('https://chargespot.invalid/api/internal-tick');
      const url=new URL(original);url.pathname=url.pathname.replace(/^\/\.netlify\/functions\/api(?=\/)/,'/api');
      if(!scheduled&&!url.pathname.startsWith('/api/'))return jsonError('API endpoint not found.',404);
      if(!scheduled&&url.pathname==='/api/health')return Response.json({status:'ok',hosting:'netlify-functions'});
      const body=request?Buffer.from(await request.arrayBuffer()):Buffer.alloc(0);
      if(body.length>65536)return jsonError('Request is too large.',413);
      const headers=request?Object.fromEntries(request.headers):{};
      for(let attempt=0;attempt<maxAttempts;attempt++){
        const previous=await store.getWithMetadata(STATE,{type:'json',consistency:'strong'});
        const saved=previous?.data;
        if(previous&&(!saved||saved.version!==1||typeof saved.database!=='string'||typeof saved.secret!=='string'))throw new Error('Stored application data is not compatible.');
        const root=mkdtempSync(join(tmpdir(),'chargespot-cloud-'));
        const database=join(root,'chargespot.sqlite');
        const backupDir=join(root,'backups');
        let runtime;
        try{
          if(saved)writeFileSync(database,Buffer.from(saved.database,'base64'));
          const rateLimits=new Map((saved?.rateLimits||[]).filter(([,v])=>v.until>clock()));
          const secret=saved?.secret||opaque();
          runtime=createApp({dataDir:root,database,secret,clock,rateLimits,scheduler:false,production:false,secureCookies:true});
          const s=runtime.service;
          if(saved?.lastTick!==undefined)s.lastTick=Math.min(s.now(),saved.lastTick);
          s.tick();
          // Backup bytes remain separate immutable objects. Only admin backup
          // operations need to restore them into this invocation's temporary disk.
          const backupOperation=scheduled||url.pathname.startsWith('/api/admin/backups')||url.pathname==='/api/admin/restore';
          const descriptors=[...(saved?.backups||[])];
          if(backupOperation){
            mkdirSync(backupDir,{recursive:true});
            for(const item of descriptors){
              if(!backupName.test(item.name)||!item.key.startsWith('backups/'))throw new Error('Invalid stored backup reference.');
              const bytes=await store.get(item.key,{type:'arrayBuffer',consistency:'strong'});
              if(!bytes)throw new Error('A referenced backup is unavailable.');
              const file=join(backupDir,item.name);writeFileSync(file,Buffer.from(bytes));
              utimesSync(file,new Date(item.created_at),new Date(item.created_at));
            }
          }
          let lastBackup=saved?.lastBackup||0;
          if(scheduled&&clock()-lastBackup>=DAY){s.backup();lastBackup=clock();}
          const response=scheduled?new Response(null,{status:204}):await dispatch(runtime.server,url,request.method,headers,body);
          if(backupOperation){
            const known=new Set(descriptors.map(b=>b.name));
            for(const name of readdirSync(backupDir).filter(n=>backupName.test(n)&&!known.has(n))){
              const file=join(backupDir,name),key='backups/'+name;
              await store.set(key,readFileSync(file),{onlyIfNew:true});
              descriptors.push({name,key,created_at:statSync(file).mtimeMs});
            }
          }
          const nextTick=s.lastTick;
          // Closing checkpoints the WAL into the file before it is uploaded.
          runtime.db.close();runtime=null;
          const next={version:1,secret,database:readFileSync(database).toString('base64'),lastTick:nextTick,lastBackup,backups:descriptors,rateLimits:[...rateLimits].slice(-2000)};
          const result=await store.setJSON(STATE,next,previous?{onlyIfMatch:previous.etag}:{onlyIfNew:true});
          if(result.modified)return response;
        }finally{
          if(runtime)runtime.db.close();
          // root is created by mkdtemp directly under the OS temp directory.
          rmSync(root,{recursive:true,force:true});
        }
      }
      return jsonError('The server is busy. Please retry your request.',503);
    }catch(error){
      console.error('ChargeSpot cloud request failed:',error.message);
      return jsonError('The server could not load or save application data. Please try again shortly.');
    }
  };
}
