import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {CommercialLedger,CommercialError} from './libro.mjs';

if(process.env.NODE_ENV==='production')throw new Error('El entorno de prueba no se ejecuta en producción.');
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const port=Number(process.env.PORT||4174);
const ledger=new CommercialLedger(process.env.SANDBOX_DB||':memory:');
const tokens={client:randomBytes(32).toString('hex'),admin:randomBytes(32).toString('hex')};
const owner='sandbox-client';
// Synthetic accounts only. A production identity adapter must supply the
// original registration timestamp and stable account identifier.
ledger.registerAccount({id:owner,name:'Cliente de prueba',email:'cliente@example.test'});
ledger.registerAccount({id:'sandbox-gestor',name:'Gestor de prueba',email:'gestor@example.test',
  createdAt:new Date(Date.now()-25*86400000).toISOString()});
function role(req){
  const candidate=Buffer.from(String(req.headers.authorization||'').replace(/^Bearer /,''));
  for(const [key,value] of Object.entries(tokens)){
    const expected=Buffer.from(value);
    if(candidate.length===expected.length&&timingSafeEqual(candidate,expected))return key;
  }
  return null;
}
const files=new Map([
  ['/planes/','planes/index.html'],
  ...['catalogo.mjs','interfaz.mjs','estilos.css','sandbox.html','sandbox.mjs'].map(x=>['/planes/'+x,'planes/'+x])
]);
files.set('/sandbox','planes/sandbox.html');
for(const name of ['agente-catastral-3d.jpg','control-tramites-logo.jpg','croquis-3d.webp','escrituracion-3d.webp','mapa-dinamico-3d.jpg','opinion-3d.webp','propiedades-3d.webp','vision-3d.webp','captura-512.png'])
  files.set('/img/'+name,'img/'+name);
const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.jpg':'image/jpeg','.webp':'image/webp','.png':'image/png'};
async function body(req){
  if(!String(req.headers['content-type']||'').startsWith('application/json'))throw new CommercialError('JSON_REQUERIDO',415);
  let size=0;const chunks=[];
  for await(const chunk of req){size+=chunk.length;if(size>8192)throw new CommercialError('CUERPO_EXCESIVO',413);chunks.push(chunk)}
  try{const x=JSON.parse(Buffer.concat(chunks).toString());if(!x||Array.isArray(x)||typeof x!=='object')throw 0;return x}
  catch{throw new CommercialError('JSON_INVALIDO')}
}
const server=http.createServer(async(req,res)=>{
  const send=(status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data))};
  try{
    const host=String(req.headers.host||'');
    if(!['127.0.0.1:'+server.address().port,'localhost:'+server.address().port].includes(host))return send(403,{error:'HOST_INVALIDO'});
    if(req.headers.origin && req.headers.origin!=='http://'+host)return send(403,{error:'ORIGEN_INVALIDO'});
    const url=new URL(req.url,'http://'+host),p=url.pathname;
    if(req.method==='GET'&&p==='/'){res.writeHead(302,{Location:'/planes/'});return res.end()}
    if(req.method==='GET'&&files.has(p)){
      const f=path.join(root,files.get(p));const data=await readFile(f);
      res.writeHead(200,{'Content-Type':mime[path.extname(f)],'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});return res.end(data);
    }
    if(req.method==='GET'&&p==='/__sandbox/api/catalogo')return send(200,ledger.catalog());
    if(!p.startsWith('/__sandbox/api/'))return send(404,{error:'NO_ENCONTRADO'});
    const r=role(req);if(!r)return send(401,{error:'SESION_REQUERIDA'});
    if(req.method==='GET'&&p==='/__sandbox/api/estado'&&r==='client')return send(200,ledger.state(owner));
    if(req.method==='GET'&&p==='/__sandbox/api/resumen'&&r==='admin')return send(200,ledger.stats());
    if(req.method==='GET'&&p==='/__sandbox/api/usuarios'&&r==='admin')return send(200,ledger.adminAccounts());
    if(req.method==='POST'){
      const data=await body(req);
      if(r==='client'){
        if(p==='/__sandbox/api/ordenes')return send(201,ledger.createOrder(owner,data.plan,data.key));
        if(p==='/__sandbox/api/cancelar')return send(200,ledger.cancel(owner,data.id));
        if(p==='/__sandbox/api/consumir')return send(200,ledger.consume(owner,data.app,data.caseId));
        if(p==='/__sandbox/api/tramite')return send(200,ledger.caseState(owner,data.id,data.state));
      }
      if(r==='admin'){
        if(p==='/__sandbox/api/cuentas')return send(201,ledger.registerAccount(data));
        if(p==='/__sandbox/api/precio-individual')return send(200,ledger.setIndividualPrice(data.owner,data.plan,data.amount,data.reason,'sandbox-admin'));
        if(p==='/__sandbox/api/exencion')return send(200,ledger.setExemption(data.owner,data.scope,data.plan,data.until??null,data.reason,'sandbox-admin'));
        if(p==='/__sandbox/api/retirar-exencion')return send(200,ledger.revokeExemption(data.owner,data.scope,data.reason,'sandbox-admin'));
        if(p==='/__sandbox/api/simular-pago')return send(200,ledger.simulatePayment(data.id));
        if(p==='/__sandbox/api/precio')return send(200,ledger.setPrice(data.plan,data.cents));
      }
    }
    return send(403,{error:'ACCION_NO_AUTORIZADA'});
  }catch(e){
    if(e instanceof CommercialError)return send(e.status,{error:e.code});
    console.error('Error de sandbox:',e.message);return send(500,{error:'ERROR_INTERNO'});
  }
});
server.listen(port,'127.0.0.1',()=>{
  console.log('Sandbox local sin cobros reales: http://127.0.0.1:'+server.address().port+'/sandbox');
  console.log('Token cliente (solo esta sesión):',tokens.client);
  console.log('Token administrador (solo esta sesión):',tokens.admin);
});
for(const sig of ['SIGINT','SIGTERM'])process.on(sig,()=>server.close(()=>{ledger.close();process.exit(0)}));
