import {applications,plans,money} from './catalogo.mjs';
const el=(tag,cls,txt)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=txt;return n};
const dialog=document.querySelector('#detail');
const descriptions={membership:'Membresía',bundle:'Membresía combinada',free:'Publicación gratuita',quote:'Cotización'};
function show(plan,app){
  document.querySelector('#detail-title').textContent=app.name+' · '+plan.label;
  const box=document.querySelector('#detail-content');box.replaceChildren();
  const summary=el('div','summary');
  summary.append(el('p','price',money(plan.amount)),el('p','',app.description));
  if(plan.quantity)summary.append(el('p','',plan.quantity+' servicio(s). '+money(plan.unit)+' por servicio.'));
  if(plan.benefits?.mapDays)summary.append(el('p','','Incluye 30 días de Mapa desde la confirmación del pago.'));
  if(plan.benefits?.mapMonths)summary.append(el('p','',plan.benefits.mapMonths===1?'Mapa durante 30 días.':'Mapa durante 12 meses.'));
  if(plan.benefits?.activeCases)summary.append(el('p','','Hasta '+plan.benefits.activeCases+' trámites activos y '+plan.benefits.users+' usuario(s).'));
  if(plan.months)summary.append(el('p','','Vigencia de '+plan.months+' mes(es).'));
  box.append(summary,el('p','','Vista de revisión. El cobro y las condiciones fiscales aún requieren aprobación.'));
  dialog.showModal();
}
const logos={
  opinion:'../img/opinion-3d.webp',captura:'../img/captura-512.png',
  mapa:'../img/mapa-dinamico-3d.jpg',control:'../img/control-tramites-logo.jpg',
  propiedades:'../img/propiedades-3d.webp',escrituracion:'../img/escrituracion-3d.webp',
  vision:'../img/vision-3d.webp',croquis:'../img/croquis-3d.webp',catastral:'../img/agente-catastral-3d.jpg'
};
function card(app){
  const c=el('article','card'),head=el('div','card-head'),img=el('img','app-logo');
  img.src=logos[app.id];img.alt='';img.loading='lazy';img.addEventListener('error',()=>img.remove(),{once:true});
  const title=el('div');title.append(el('div','mode',app.group),el('h3','',app.name));
  head.append(img,title);c.append(head,el('p','desc',app.description));return c;
}
function button(plan,app,label){const b=el('button','primary',label);b.type='button';b.addEventListener('click',()=>show(plan,app));return b}
for(const app of applications){
  const ps=plans.filter(p=>p.app===app.id);
  const c=card(app);
  if(app.id==='opinion'||app.id==='captura'){
    for(const p of ps){const r=el('div','row');const l=el('div');l.append(el('strong','',p.label),el('small','',money(p.unit)+' c/u'));
      r.append(l,el('span','price',money(p.amount)),button(p,app,'Ver'));c.append(r)}
    document.querySelector('#service-cards').append(c);
  }else if(app.id==='mapa'||app.id==='control'){
    for(const p of ps){const r=el('div','row');const l=el('div');l.append(el('strong','',p.label),el('small','',p.benefits?.activeCases?p.benefits.activeCases+' trámites activos':'Acceso al Mapa'));
      r.append(l,el('span','price',money(p.amount)),button(p,app,'Ver'));c.append(r)}
    document.querySelector('#membership-cards').append(c);
  }else{const p=ps[0];c.append(el('div','price',p.mode==='free'?'Publicación gratis':'Cotizar'),button(p,app,'Ver detalles'));document.querySelector('#other-cards').append(c)}
}
document.querySelector('#close').onclick=()=>dialog.close();
document.querySelector('#done').onclick=()=>dialog.close();
