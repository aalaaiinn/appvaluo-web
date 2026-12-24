import test from 'node:test';
import assert from 'node:assert/strict';
import {startSandbox} from './sandbox-fixture.mjs';
test('API local valida roles, origen, precio e idempotencia',async t=>{
  const {url,client,admin}=await startSandbox(t);
  const request=(path,token,data,origin)=>fetch(url+'/__sandbox/api/'+path,{
    method:data?'POST':'GET',headers:{...(token?{Authorization:'Bearer '+token}:{}),
    ...(data?{'Content-Type':'application/json'}:{}),...(origin?{Origin:origin}:{})},
    ...(data?{body:JSON.stringify(data)}:{})
  });
  assert.equal((await request('estado')).status,401);
  assert.equal((await request('resumen',client)).status,403);
  assert.equal((await request('usuarios',client)).status,403);
  const users=await (await request('usuarios',admin)).json();
  assert.equal(users.length,2);
  assert.equal((await request('precio-individual',client,{owner:'sandbox-client',plan:'mapa-mensual',amount:19900,reason:'Prueba'})).status,403);
  assert.equal((await request('precio-individual',admin,{owner:'sandbox-client',plan:'mapa-mensual',amount:19900,reason:'Prueba'})).status,200);
  const priced=await (await request('ordenes',client,{plan:'mapa-mensual',key:'personal'})).json();
  assert.equal(priced.snapshot.amount,19900);
  assert.equal((await request('ordenes',client,{plan:'opinion-1',key:'a'},'https://example.com')).status,403);
  const order=await (await request('ordenes',client,{plan:'opinion-1',key:'a',amount:1})).json();
  assert.equal(order.snapshot.amount,24500);
  assert.equal((await request('simular-pago',client,{id:order.id})).status,403);
  assert.equal((await request('simular-pago',admin,{id:order.id})).status,200);
  assert.equal((await request('simular-pago',admin,{id:order.id})).status,200);
  const state=await (await request('estado',client)).json();
  assert.equal(state.balances.opinion,1);assert.ok(state.mapUntil);
});
