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
    'Mapa: '+(s.mapAccess?(s.mapUntil?new Date(s.mapUntil).toLocaleDateString('es-MX',{timeZone:'America/Mexico_City'}):'Exento sin vencimiento'):'Sin acceso vigente'),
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

let users=[], selected=null;
const date=s=>s?new Date(s).toLocaleDateString('es-MX',{timeZone:'America/Mexico_City'}):'Sin vencimiento';
function membershipText(m){
  if(!m.active)return 'Vencido · requiere pago';
  const source=m.exempt?'Exento':m.paidUntil?'Pago registrado':'Prueba gratuita';
  return source+' · '+date(m.until);
}
function renderUsers(){
  const q=$('user-search').value.trim().toLocaleLowerCase('es-MX'),body=$('users-body');body.replaceChildren();
  for(const u of users.filter(x=>(x.name+' '+x.email).toLocaleLowerCase('es-MX').includes(q))){
    const tr=document.createElement('tr');
    for(const value of [u.name+' · '+u.email+' · Alta '+date(u.created),membershipText(u.membership.map),membershipText(u.membership.control),
      u.prices.map(p=>p.id+': '+money(p.effective)+(p.individual!==null?' (individual)':'')).join(' · ')]){
      const td=document.createElement('td');td.textContent=value;tr.append(td);
    }
    const td=document.createElement('td'),button=document.createElement('button');
    button.textContent='Editar';button.onclick=()=>openUser(u);td.append(button);tr.append(td);body.append(tr);
  }
}
async function loadUsers(){users=await call('usuarios','admin');renderUsers();return users.length}
function openUser(u){
  selected=u;$('user-title').textContent=u.name;
  $('user-detail').textContent='Mapa: '+membershipText(u.membership.map)+' · Control: '+membershipText(u.membership.control);
  $('personal-plan').replaceChildren();
  for(const p of u.prices){const opt=document.createElement('option');opt.value=p.id;opt.textContent=p.id+' · '+money(p.effective);$('personal-plan').append(opt)}
  $('reason').value='';$('exempt-until').value='';$('edit-result').textContent='';
  fillPrice();$('user-dialog').showModal();
}
function fillPrice(){
  const p=selected?.prices.find(x=>x.id===$('personal-plan').value);
  $('personal-price').value=p?p.effective/100:'';
}
$('personal-plan').onchange=fillPrice;
$('user-search').oninput=renderUsers;
$('users').onclick=run(async()=>({usuarios:await loadUsers()}));
$('close-user').onclick=()=>$('user-dialog').close();
async function change(path,data){
  try{
    const reason=$('reason').value.trim();
    if(reason.length<3)throw new Error('Escribe el motivo del cambio.');
    const r=await call(path,'admin',{...data,owner:selected.id,reason});
    await loadUsers();$('user-dialog').close();$('result').textContent=JSON.stringify(r,null,2);
  }catch(e){$('edit-result').textContent=e.message}
}
$('save-personal').onclick=()=>change('precio-individual',{plan:$('personal-plan').value,amount:Math.round(Number($('personal-price').value)*100)});
$('reset-personal').onclick=()=>change('precio-individual',{plan:$('personal-plan').value,amount:null});
function exemptSelection(){const plan=$('exempt-plan').value;return {plan,scope:plan.startsWith('mapa-')?'map':'control'}}
$('grant').onclick=()=>{
  const raw=$('exempt-until').value,until=raw?new Date(raw).toISOString():null;
  return change('exencion',{...exemptSelection(),until});
};
$('revoke').onclick=()=>change('retirar-exencion',exemptSelection());
$('new-user').onclick=run(async()=>{
  const r=await call('cuentas','admin',{id:$('new-id').value,name:$('new-name').value,email:$('new-email').value});
  await loadUsers();return r;
});
