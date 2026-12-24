import { DatabaseSync } from 'node:sqlite';
import { plans, findPlan } from '../planes/catalogo.mjs';
import { randomUUID } from 'node:crypto';

export class CommercialError extends Error {
  constructor(code,status=400){super(code);this.code=code;this.status=status}
}
const fail=(code,status)=>{throw new CommercialError(code,status)};
const day=86400000;
function addMonths(iso,n){
  const d=new Date(iso), original=d.getUTCDate();
  d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+n);
  const last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();
  d.setUTCDate(Math.min(original,last));return d.toISOString();
}
const plusDays=(iso,n)=>new Date(Date.parse(iso)+n*day).toISOString();
const validId=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,120}$/.test(x);

// Isolated sandbox ledger. No provider calls, production credentials or existing user data.
export class CommercialLedger {
  constructor(path=':memory:',clock=()=>new Date().toISOString()){
    this.clock=clock;this.db=new DatabaseSync(path);
    this.db.exec(`PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS orders (
        id TEXT PRIMARY KEY, owner TEXT NOT NULL, plan TEXT NOT NULL, snapshot TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('pending','paid','cancelled')),
        request_key TEXT NOT NULL, created TEXT NOT NULL, paid_at TEXT,
        UNIQUE(owner,request_key));
      CREATE TABLE IF NOT EXISTS grants (
        order_id TEXT NOT NULL REFERENCES orders(id), owner TEXT NOT NULL, kind TEXT NOT NULL,
        starts TEXT NOT NULL, ends TEXT NOT NULL, limits TEXT NOT NULL,
        PRIMARY KEY(order_id,kind));
      CREATE TABLE IF NOT EXISTS credits (
        order_id TEXT PRIMARY KEY REFERENCES orders(id), owner TEXT NOT NULL, app TEXT NOT NULL,
        quantity INTEGER NOT NULL CHECK(quantity>0));
      CREATE TABLE IF NOT EXISTS usage (
        owner TEXT NOT NULL, app TEXT NOT NULL, case_id TEXT NOT NULL, order_id TEXT NOT NULL REFERENCES orders(id),
        created TEXT NOT NULL, PRIMARY KEY(owner,app,case_id));
      CREATE TABLE IF NOT EXISTS prices (
        plan TEXT PRIMARY KEY, amount INTEGER NOT NULL CHECK(amount>0), revision INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS audit (
        id TEXT PRIMARY KEY, action TEXT NOT NULL, subject TEXT NOT NULL, details TEXT NOT NULL, created TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS cases (
        owner TEXT NOT NULL, case_id TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN ('active','closed')),
        PRIMARY KEY(owner,case_id));`);
  }
  close(){this.db.close()}
  transaction(fn){this.db.exec('BEGIN IMMEDIATE');try{const x=fn();this.db.exec('COMMIT');return x}catch(e){this.db.exec('ROLLBACK');throw e}}
  audit(action,subject,details={}){this.db.prepare('INSERT INTO audit VALUES (?,?,?,?,?)').run(randomUUID(),action,subject,JSON.stringify(details),this.clock())}
  catalog(){
    const overrides=new Map(this.db.prepare('SELECT * FROM prices').all().map(x=>[x.plan,x]));
    return plans.map(p=>{
      const v=overrides.get(p.id);if(!v)return structuredClone(p);
      return {...structuredClone(p),amount:v.amount,unit:p.quantity?v.amount/p.quantity:undefined,revision:v.revision};
    });
  }
  setPrice(id,amount){
    const plan=findPlan(id);
    if(!plan||!['individual','package','membership','bundle'].includes(plan.mode))fail('PLAN_NO_EDITABLE');
    if(!Number.isSafeInteger(amount)||amount<100||amount>100000000)fail('IMPORTE_INVALIDO');
    if(plan.quantity && amount%plan.quantity!==0)fail('PRECIO_UNITARIO_FRACCIONARIO');
    return this.transaction(()=>{
      this.db.prepare(`INSERT INTO prices VALUES (?,?,1) ON CONFLICT(plan) DO UPDATE SET amount=excluded.amount, revision=prices.revision+1`).run(id,amount);
      this.audit('price.changed',id,{amount});return this.catalog().find(p=>p.id===id);
    });
  }
  createOrder(owner,planId,key){
    if(!validId(owner)||!validId(key))fail('IDENTIFICADOR_INVALIDO');
    return this.transaction(()=>{
      const old=this.db.prepare('SELECT * FROM orders WHERE owner=? AND request_key=?').get(owner,key);
      if(old){if(old.plan!==planId)fail('CLAVE_REUTILIZADA',409);return this.decode(old)}
      const p=findPlan(planId,this.catalog());
      if(!p||!['individual','package','membership','bundle'].includes(p.mode))fail('PLAN_NO_COMPRABLE');
      const id=randomUUID(), created=this.clock();
      this.db.prepare('INSERT INTO orders VALUES (?,?,?,?,?,?,?,NULL)').run(id,owner,p.id,JSON.stringify(p),'pending',key,created);
      this.audit('order.created',id,{plan:p.id});return this.order(owner,id);
    });
  }
  decode(row){return {...row,snapshot:JSON.parse(row.snapshot)}}
  order(owner,id){
    const row=this.db.prepare('SELECT * FROM orders WHERE id=? AND owner=?').get(id,owner);
    if(!row)fail('ORDEN_NO_ENCONTRADA',404);return this.decode(row);
  }
  // Only the isolated sandbox administrator may call this method. A live provider
  // integration must authenticate and reconcile its signed events separately.
  simulatePayment(id){
    return this.transaction(()=>{
      const raw=this.db.prepare('SELECT * FROM orders WHERE id=?').get(id);
      if(!raw)fail('ORDEN_NO_ENCONTRADA',404);
      const o=this.decode(raw),p=o.snapshot;
      if(o.status==='paid')return this.order(o.owner,id);
      if(o.status!=='pending')fail('ESTADO_INVALIDO',409);
      const now=this.clock();
      this.db.prepare("UPDATE orders SET status='paid',paid_at=? WHERE id=?").run(now,id);
      if(p.quantity)this.db.prepare('INSERT INTO credits VALUES (?,?,?,?)').run(id,o.owner,p.app,p.quantity);
      const grant=(kind,ends,limits={})=>this.db.prepare('INSERT INTO grants VALUES (?,?,?,?,?,?)').run(id,o.owner,kind,now,ends,JSON.stringify(limits));
      if(p.benefits?.mapDays)grant('map-included',plusDays(now,p.benefits.mapDays));
      if(p.benefits?.mapMonths){
        const previous=this.db.prepare("SELECT MAX(ends) AS ends FROM grants WHERE owner=? AND kind='map-paid'").get(o.owner)?.ends;
        const base=previous&&previous>now?previous:now;
        grant('map-paid',addMonths(base,p.benefits.mapMonths));
      }
      if(p.benefits?.activeCases){
        const previous=this.db.prepare("SELECT MAX(ends) AS ends FROM grants WHERE owner=? AND kind='control'").get(o.owner)?.ends;
        const base=previous&&previous>now?previous:now;
        // A different tier must be scheduled after the current tier to avoid
        // applying its limits to a period it has not purchased yet.
        const starts=base;
        this.db.prepare('INSERT INTO grants VALUES (?,?,?,?,?,?)').run(id,o.owner,'control',starts,addMonths(base,p.months),JSON.stringify({activeCases:p.benefits.activeCases,users:p.benefits.users}));
      }
      this.audit('payment.simulated',id,{plan:p.id});return this.order(o.owner,id);
    });
  }
  cancel(owner,id){
    return this.transaction(()=>{
      const o=this.order(owner,id);if(o.status==='cancelled')return o;
      if(o.status!=='pending')fail('ESTADO_INVALIDO',409);
      this.db.prepare("UPDATE orders SET status='cancelled' WHERE id=?").run(id);
      this.audit('order.cancelled',id);return this.order(owner,id);
    });
  }
  state(owner){
    const now=this.clock();
    const grants=this.db.prepare('SELECT * FROM grants WHERE owner=? AND starts<=? AND ends>? ORDER BY ends DESC').all(owner,now,now)
      .map(g=>({...g,limits:JSON.parse(g.limits)}));
    const balances={opinion:0,captura:0};
    for(const r of this.db.prepare(`SELECT c.app, SUM(c.quantity) AS bought,
      (SELECT COUNT(*) FROM usage u JOIN credits cc ON cc.order_id=u.order_id WHERE cc.owner=c.owner AND cc.app=c.app) AS used
      FROM credits c WHERE c.owner=? GROUP BY c.app`).all(owner))balances[r.app]=r.bought-r.used;
    const mapEnds=grants.filter(g=>g.kind.startsWith('map-')).map(g=>g.ends).sort();
    const control=grants.find(g=>g.kind==='control');
    return {balances,mapUntil:mapEnds.at(-1)??null,control:control?.limits??null,grants,
      orders:this.db.prepare('SELECT id,plan,status,created,paid_at FROM orders WHERE owner=? ORDER BY created DESC').all(owner)};
  }
  consume(owner,app,caseId){
    if(!['opinion','captura'].includes(app)||!validId(caseId))fail('SERVICIO_INVALIDO');
    return this.transaction(()=>{
      const used=this.db.prepare('SELECT * FROM usage WHERE owner=? AND app=? AND case_id=?').get(owner,app,caseId);
      if(used)return {alreadyUsed:true};
      const credit=this.db.prepare(`SELECT c.order_id FROM credits c JOIN orders o ON o.id=c.order_id
        WHERE c.owner=? AND c.app=? AND c.quantity > (SELECT COUNT(*) FROM usage u WHERE u.order_id=c.order_id)
        ORDER BY o.created,c.order_id LIMIT 1`).get(owner,app);
      if(!credit)fail('SALDO_INSUFICIENTE',409);
      this.db.prepare('INSERT INTO usage VALUES (?,?,?,?,?)').run(owner,app,caseId,credit.order_id,this.clock());
      this.audit('service.consumed',caseId,{app,order:credit.order_id});return {alreadyUsed:false};
    });
  }
  caseState(owner,id,state){
    if(!validId(id)||!['active','closed'].includes(state))fail('TRAMITE_INVALIDO');
    return this.transaction(()=>{
      const old=this.db.prepare('SELECT state FROM cases WHERE owner=? AND case_id=?').get(owner,id);
      if(old?.state===state)return {state};
      if(state==='active'){
        const control=this.state(owner).control;
        if(!control)fail('SIN_CONTROL_VIGENTE',403);
        const count=this.db.prepare("SELECT COUNT(*) AS n FROM cases WHERE owner=? AND state='active'").get(owner).n;
        if(count>=control.activeCases)fail('LIMITE_TRAMITES',409);
      }
      this.db.prepare('INSERT INTO cases VALUES (?,?,?) ON CONFLICT(owner,case_id) DO UPDATE SET state=excluded.state').run(owner,id,state);
      this.audit('case.state',id,{state});return {state};
    });
  }
  stats(){
    return this.db.prepare("SELECT plan,COUNT(*) AS orders,SUM(CAST(json_extract(snapshot,'$.amount') AS INTEGER)) AS cents FROM orders WHERE status='paid' GROUP BY plan").all();
  }
}
