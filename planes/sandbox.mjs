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
$('state').onclick=run(()=>call('estado','client'));
$('consume').onclick=run(()=>call('consumir','client',{app:$('app').value,caseId:$('folio').value}));
$('confirm').onclick=run(()=>call('simular-pago','admin',{id:$('order').value}));
$('price').onclick=run(async()=>{const r=await call('precio','admin',{plan:$('edit').value,cents:Number($('cents').value)});await load();return r});
$('stats').onclick=run(()=>call('resumen','admin'));
load().catch(e=>$('result').textContent=e.message);
