import {money} from './catalogo.mjs';
const $=id=>document.getElementById(id);
async function call(path,role,data){
  const res=await fetch('/__sandbox/api/'+path,{method:data?'POST':'GET',headers:{...(role?{Authorization:'Bearer '+$(role).value}:{}),...(data?{'Content-Type':'application/json'}:{})},...(data?{body:JSON.stringify(data)}:{})});
  const result=await res.json();if(!res.ok)throw new Error(result.error||'Error');return result;
}
function run(fn){return async()=>{try{const r=await fn();$('result').textContent=JSON.stringify(r,null,2)}catch(e){$('result').textContent=e.message}}}
async function load(){
  const plans=await call('catalogo');
  for(const id of ['plan','edit']){
    $(id).replaceChildren();
    for(const p of plans.filter(p=>['individual','package','membership','bundle'].includes(p.mode))){
      const o=document.createElement('option');o.value=p.id;o.textContent=p.id+' · '+money(p.amount);$(id).append(o);
    }
  }
}
$('buy').onclick=run(async()=>{const r=await call('ordenes','client',{plan:$('plan').value,key:crypto.randomUUID()});$('order').value=r.id;return r});
function showAccount(s){
  const box=$('account-summary');box.replaceChildren();
  for(const line of [
    'Opiniones disponibles: '+s.balances.opinion,
    'Avalúos disponibles: '+s.balances.captura,
    'Mapa: '+(s.mapUntil?new Date(s.mapUntil).toLocaleDateString('es-MX',{timeZone:'America/Mexico_City'}):'Sin acceso vigente'),
    'Control: '+(s.control?s.control.activeCases+' trámites, '+s.control.users+' usuario(s)':'Sin plan vigente')
  ]){const p=document.createElement('p');p.textContent=line;box.append(p)}
}
$('state').onclick=run(async()=>{const s=await call('estado','client');showAccount(s);return s});
$('consume').onclick=run(()=>call('consumir','client',{app:$('app').value,caseId:$('folio').value}));
$('confirm').onclick=run(()=>call('simular-pago','admin',{id:$('order').value}));
$('price').onclick=run(async()=>{const r=await call('precio','admin',{plan:$('edit').value,cents:Math.round(Number($('cents').value)*100)});await load();return r});
$('case').onclick=run(()=>call('tramite','client',{id:$('case-id').value,state:$('case-state').value}));
$('stats').onclick=run(async()=>{
  const rows=await call('resumen','admin'),box=$('sales-summary');box.replaceChildren();
  if(!rows.length){box.textContent='Aún no hay ventas simuladas.';return rows}
  for(const row of rows){const p=document.createElement('p');p.textContent=row.plan+' · '+row.orders+' venta(s) · '+money(row.cents);box.append(p)}
  return rows;
});
load().catch(e=>$('result').textContent=e.message);
