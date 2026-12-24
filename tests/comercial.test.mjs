import test from 'node:test';
import assert from 'node:assert/strict';
import {plans,applications,findPlan} from '../planes/catalogo.mjs';
import {CommercialLedger} from '../comercial/libro.mjs';
function fixture(t){
  let now='2026-12-24T12:00:00.000Z';
  const db=new CommercialLedger(':memory:',()=>now);
  t.after(()=>db.close());
  return {db,advance:v=>{now=v},buy:(plan,key=plan,owner='u1')=>{
    const o=db.createOrder(owner,plan,key);return db.simulatePayment(o.id);
  }};
}
test('catálogo de nueve aplicaciones y precios unitarios correctos',()=>{
  assert.equal(applications.length,9);
  for(const p of plans.filter(p=>p.quantity))assert.equal(p.unit*p.quantity,p.amount);
  assert.equal(findPlan('mapa-control').amount,39900);
  assert.equal(findPlan('escrituracion-cotizar').amount,null);
  assert.equal(new Set(plans.map(p=>p.id)).size,plans.length);
});
test('orden pendiente no activa acceso ni saldo',t=>{
  const {db}=fixture(t);db.createOrder('u1','opinion-3','req1');
  assert.equal(db.state('u1').balances.opinion,0);assert.equal(db.state('u1').mapUntil,null);
});
test('reintentos de orden y confirmación son idempotentes',t=>{
  const {db}=fixture(t);const a=db.createOrder('u1','opinion-3','req1');
  assert.equal(db.createOrder('u1','opinion-3','req1').id,a.id);
  assert.throws(()=>db.createOrder('u1','captura-3','req1'),/CLAVE_REUTILIZADA/);
  db.simulatePayment(a.id);db.simulatePayment(a.id);
  assert.equal(db.state('u1').balances.opinion,3);assert.equal(db.state('u1').grants.length,1);
});
test('mapa incluido no acumula días y no se renueva al consumir',t=>{
  const {db,buy,advance}=fixture(t);buy('opinion-1');
  assert.equal(db.state('u1').mapUntil,'2027-01-23T12:00:00.000Z');
  advance('2027-01-01T12:00:00.000Z');buy('captura-3');
  assert.equal(db.state('u1').mapUntil,'2027-01-31T12:00:00.000Z');
  db.consume('u1','captura','folio1');
  assert.equal(db.state('u1').mapUntil,'2027-01-31T12:00:00.000Z');
});
test('acceso incluido no acorta membresía anual',t=>{
  const {db,buy,advance}=fixture(t);buy('mapa-anual');advance('2027-01-01T12:00:00.000Z');buy('opinion-1');
  assert.equal(db.state('u1').mapUntil,'2027-12-24T12:00:00.000Z');
});
test('renovación de membresía pagada conserva período restante',t=>{
  const {db,buy,advance}=fixture(t);buy('mapa-mensual');assert.equal(db.state('u1').mapUntil,'2027-01-23T12:00:00.000Z');advance('2027-01-01T12:00:00.000Z');buy('mapa-anual');
  assert.equal(db.state('u1').mapUntil,'2028-01-23T12:00:00.000Z');
});
test('consumo por folio idempotente y saldos separados',t=>{
  const {db,buy}=fixture(t);buy('opinion-3');buy('captura-1');
  assert.equal(db.consume('u1','opinion','folio1').alreadyUsed,false);
  assert.equal(db.consume('u1','opinion','folio1').alreadyUsed,true);
  assert.deepEqual(db.state('u1').balances,{opinion:2,captura:1});
  assert.throws(()=>db.consume('u2','opinion','folio1'),/SALDO_INSUFICIENTE/);
  db.consume('u1','captura','folio1');
  assert.throws(()=>db.consume('u1','captura','folio2'),/SALDO_INSUFICIENTE/);
});
test('cancelaciones pendientes no conceden beneficios',t=>{
  const {db}=fixture(t);const o=db.createOrder('u1','mapa-mensual','key');
  db.cancel('u1',o.id);assert.throws(()=>db.simulatePayment(o.id),/ESTADO_INVALIDO/);
  assert.equal(db.state('u1').mapUntil,null);
  assert.throws(()=>db.cancel('u2',o.id),/ORDEN_NO_ENCONTRADA/);
});
test('cambio de tarifa conserva el precio de órdenes anteriores',t=>{
  const {db}=fixture(t);const o=db.createOrder('u1','opinion-1','old');
  db.setPrice('opinion-1',25000);assert.equal(db.order('u1',o.id).snapshot.amount,24500);
  assert.equal(db.createOrder('u1','opinion-1','new').snapshot.amount,25000);
  assert.throws(()=>db.setPrice('escrituracion-cotizar',10000),/PLAN_NO_EDITABLE/);
  assert.throws(()=>db.setPrice('opinion-3',0),/IMPORTE_INVALIDO/);
});
test('límite de Control y cierre sin borrar expedientes',t=>{
  const {db,buy}=fixture(t);assert.throws(()=>db.caseState('u1','t1','active'),/SIN_CONTROL_VIGENTE/);
  buy('mapa-control');for(let i=0;i<20;i++)db.caseState('u1','t'+i,'active');
  assert.throws(()=>db.caseState('u1','t20','active'),/LIMITE_TRAMITES/);
  db.caseState('u1','t0','closed');db.caseState('u1','t20','active');
  assert.equal(db.state('u1').control.activeCases,20);
});
test('vencimientos y límites de la modalidad profesional',t=>{
  const {db,buy,advance}=fixture(t);buy('control-profesional');
  assert.deepEqual(db.state('u1').control,{activeCases:100,users:3});
  advance('2027-02-01T12:00:00.000Z');assert.equal(db.state('u1').control,null);
  assert.throws(()=>db.caseState('u1','t1','active'),/SIN_CONTROL_VIGENTE/);
});
test('planes de cotización y entradas inválidas no se pueden comprar',t=>{
  const {db}=fixture(t);
  for(const id of ['propiedades-gratis','vision-cotizar','inexistente'])
    assert.throws(()=>db.createOrder('u1',id,'req'),/PLAN_NO_COMPRABLE/);
  assert.throws(()=>db.createOrder('u1','opinion-1','../bad'),/IDENTIFICADOR_INVALIDO/);
});
