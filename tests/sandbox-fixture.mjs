import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
export async function startSandbox(t){
  const file=fileURLToPath(new URL('../comercial/servidor-sandbox.mjs',import.meta.url));
  const child=spawn(process.execPath,[file],{env:{...process.env,NODE_ENV:'test',PORT:'0',SANDBOX_DB:':memory:'},stdio:['ignore','pipe','pipe']});
  t.after(()=>child.kill('SIGTERM'));
  return await new Promise((resolve,reject)=>{
    let out='',err='';
    const timer=setTimeout(()=>reject(new Error('Sandbox no inició: '+err)),10000);
    child.stderr.on('data',x=>err+=x);
    child.on('exit',code=>{clearTimeout(timer);if(code!==0)reject(new Error('Sandbox terminó: '+err))});
    child.stdout.on('data',x=>{
      out+=x;
      const url=out.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
      const client=out.match(/Token cliente \(solo esta sesión\): (\w+)/)?.[1];
      const admin=out.match(/Token administrador \(solo esta sesión\): (\w+)/)?.[1];
      if(url&&client&&admin){clearTimeout(timer);resolve({url,client,admin})}
    });
  });
}
