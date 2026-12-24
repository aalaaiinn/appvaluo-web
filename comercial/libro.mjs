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
      CREATE TABLE IF NOT EXISTS accounts (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL, created TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS individual_prices (
        owner TEXT NOT NULL REFERENCES accounts(id), plan TEXT NOT NULL, amount INTEGER NOT NULL CHECK(amount>0),
        PRIMARY KEY(owner,plan));
      CREATE TABLE IF NOT EXISTS exemptions (
        owner TEXT NOT NULL REFERENCES accounts(id), scope TEXT NOT NULL CHECK(scope IN ('map','control')),
        plan TEXT NOT NULL, ends TEXT, reason TEXT NOT NULL, actor TEXT NOT NULL,
        PRIMARY KEY(owner,scope));
      CREATE TABLE IF NOT EXISTS cases (
        owner TEXT NOT NULL, case_id TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN ('active','closed')),
        PRIMARY KEY(owner,case_id));`);
  }
  close(){this.db.close()}
  transaction(fn){this.db.exec('BEGIN IMMEDIATE');try{const x=fn();this.db.exec('COMMIT');return x}catch(e){this.db.exec('ROLLBACK');throw e}}
  audit(action,subject,details={}){this.db.prepare('INSERT INTO audit VALUES (?,?,?,?,?)').run(randomUUID(),action,subject,JSON.stringify(details),this.clock())}
  // Registration time must come from the trusted identity service. Replays
  // never change it, so signing in again cannot restart either trial.
  registerAccount({id,name,email,createdAt=this.clock()}){
    if(!validId(id)||typeof name!=='string'||!name.trim()||name.length>120||
      typeof email!=='string'||email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))fail('CUENTA_INVALIDA');
    const date=new Date(createdAt);
    if(!Number.isFinite(date.getTime())||date.toISOString()>this.clock())fail('FECHA_INVALIDA');
    return this.transaction(()=>{
      const existing=this.db.prepare('SELECT * FROM accounts WHERE id=?').get(id);
      if(existing)return existing;
      this.db.prepare('INSERT INTO accounts VALUES (?,?,?,?)').run(id,name.trim(),email.trim().toLowerCase(),date.toISOString());
      this.audit('account.registered',id,{created:date.toISOString()});
      return this.account(id);
    });
  }
  account(owner){
    const row=this.db.prepare('SELECT * FROM accounts WHERE id=?').get(owner);
    if(!row)fail('CUENTA_NO_ENCONTRADA',404);return row;
  }
  membershipPlan(id){
    const p=findPlan(id);
    if(!p||!['membership','bundle'].includes(p.mode))fail('PLAN_MEMBRESIA_INVALIDO');
    return p;
  }
  adminReason(reason,actor){
    if(typeof reason!=='string'||reason.trim().length<3||reason.length>500||!validId(actor))fail('MOTIVO_REQUERIDO');
    return reason.trim();
  }
  setIndividualPrice(owner,plan,amount,reason,actor){
    const why=this.adminReason(reason,actor);this.membershipPlan(plan);
    if(amount!==null&&(!Number.isSafeInteger(amount)||amount<100||amount>100000000))fail('IMPORTE_INVALIDO');
    return this.transaction(()=>{
      this.account(owner);
      const old=this.db.prepare('SELECT amount FROM individual_prices WHERE owner=? AND plan=?').get(owner,plan)?.amount??null;
      if(amount===null)this.db.prepare('DELETE FROM individual_prices WHERE owner=? AND plan=?').run(owner,plan);
      else this.db.prepare('INSERT INTO individual_prices VALUES (?,?,?) ON CONFLICT(owner,plan) DO UPDATE SET amount=excluded.amount').run(owner,plan,amount);
      this.audit('individual-price.changed',owner,{plan,old,amount,reason:why,actor});
      return {plan,amount};
    });
  }
  setExemption(owner,scope,plan,until,reason,actor){
    const why=this.adminReason(reason,actor);
    if(!['map','control'].includes(scope))fail('ALCANCE_INVALIDO');
    if((scope==='map'&&plan!=='mapa-mensual')||
      (scope==='control'&&!['control-basico','control-profesional'].includes(plan)))fail('PLAN_MEMBRESIA_INVALIDO');
    let ends=null;
    if(until!==null){
      const date=new Date(until);
      if(!Number.isFinite(date.getTime())||date.toISOString()<=this.clock())fail('FECHA_INVALIDA');
      ends=date.toISOString();
    }
    return this.transaction(()=>{
      this.account(owner);
      const old=this.db.prepare('SELECT * FROM exemptions WHERE owner=? AND scope=?').get(owner,scope)??null;
      this.db.prepare(`INSERT INTO exemptions VALUES (?,?,?,?,?,?) ON CONFLICT(owner,scope)
        DO UPDATE SET plan=excluded.plan,ends=excluded.ends,reason=excluded.reason,actor=excluded.actor`).run(owner,scope,plan,ends,why,actor);
      this.audit('exemption.granted',owner,{scope,plan,ends,old,reason:why,actor});return {scope,plan,ends};
    });
  }
  revokeExemption(owner,scope,reason,actor){
    const why=this.adminReason(reason,actor);
    if(!['map','control'].includes(scope))fail('ALCANCE_INVALIDO');
    return this.transaction(()=>{
      this.account(owner);
      const old=this.db.prepare('SELECT * FROM exemptions WHERE owner=? AND scope=?').get(owner,scope)??null;
      this.db.prepare('DELETE FROM exemptions WHERE owner=? AND scope=?').run(owner,scope);
      this.audit('exemption.revoked',owner,{scope,old,reason:why,actor});return {scope,revoked:!!old};
    });
  }
  pricesFor(owner){
    this.account(owner);
    const overrides=new Map(this.db.prepare('SELECT plan,amount FROM individual_prices WHERE owner=?').all(owner).map(r=>[r.plan,r.amount]));
    return this.catalog().filter(p=>['membership','bundle'].includes(p.mode)).map(p=>({
      id:p.id,label:p.label,standard:p.amount,individual:overrides.get(p.id)??null,effective:overrides.get(p.id)??p.amount
    }));
  }
  adminAccounts(){
    return this.db.prepare('SELECT * FROM accounts ORDER BY created DESC,id').all().map(a=>({
      ...a,membership:this.state(a.id).membership,prices:this.pricesFor(a.id),
      exemptions:this.db.prepare('SELECT * FROM exemptions WHERE owner=?').all(a.id)
    }));
  }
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
    return this.transaction(()=>{
      this.db.prepare(`INSERT INTO prices VALUES (?,?,1) ON CONFLICT(plan) DO UPDATE SET amount=excluded.amount, revision=prices.revision+1`).run(id,amount);
      this.audit('price.changed',id,{amount});return this.catalog().find(p=>p.id===id);
    });
  }
  createOrder(owner,planId,key){
    if(!validId(owner)||!validId(key))fail('IDENTIFICADOR_INVALIDO');
    return this.transaction(()=>{
      this.account(owner);
      const old=this.db.prepare('SELECT * FROM orders WHERE owner=? AND request_key=?').get(owner,key);
      if(old){if(old.plan!==planId)fail('CLAVE_REUTILIZADA',409);return this.decode(old)}
      let p=findPlan(planId,this.catalog());
      if(!p||!['individual','package','membership','bundle'].includes(p.mode))fail('PLAN_NO_COMPRABLE');
      if(['membership','bundle'].includes(p.mode)){
        const membership=this.state(owner).membership;
        const mapExempt=membership.map.exempt;
        const controlExempt=membership.control.exempt &&
          membership.control.limits.activeCases>= (p.benefits.activeCases||0);
        const covered=(!p.benefits.mapMonths||mapExempt)&&(!p.benefits.activeCases||controlExempt);
        if(covered)fail('MEMBRESIA_EXENTA',409);
        const price=this.db.prepare('SELECT amount FROM individual_prices WHERE owner=? AND plan=?').get(owner,p.id);
        if(price)p={...p,standardAmount:p.amount,amount:price.amount,priceSource:'individual'};
      }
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
        grant('map-paid',p.benefits.mapMonths===1?plusDays(base,30):addMonths(base,p.benefits.mapMonths));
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
    const account=this.account(owner),now=this.clock();
    const grants=this.db.prepare('SELECT * FROM grants WHERE owner=? AND starts<=? AND ends>? ORDER BY ends DESC').all(owner,now,now)
      .map(g=>({...g,limits:JSON.parse(g.limits)}));
    const balances={opinion:0,captura:0};
    for(const r of this.db.prepare(`SELECT c.app, SUM(c.quantity) AS bought,
      (SELECT COUNT(*) FROM usage u JOIN credits cc ON cc.order_id=u.order_id WHERE cc.owner=c.owner AND cc.app=c.app) AS used
      FROM credits c WHERE c.owner=? GROUP BY c.app`).all(owner))balances[r.app]=r.bought-r.used;
    const exemptions=this.db.prepare('SELECT * FROM exemptions WHERE owner=?').all(owner);
    const scope=(name,trialDays,kind)=>{
      const trialUntil=plusDays(account.created,trialDays);
      const paid=grants.filter(g=>kind(g.kind));
      const paidUntil=paid.map(g=>g.ends).sort().at(-1)??null;
      const record=exemptions.find(e=>e.scope===name&&(e.ends===null||e.ends>now));
      const trial=trialUntil>now;
      const ends=[trial?trialUntil:null,paidUntil,record?.ends??null].filter(Boolean).sort();
      const active=!!(trial||paid.length||record);
      const limits=name==='control' ? [
        ...paid.map(g=>g.limits),
        ...(trial?[{activeCases:20,users:1}]:[]),
        ...(record?[findPlan(record.plan).benefits]:[])
      ].reduce((a,b)=>({activeCases:Math.max(a.activeCases,b.activeCases||0),users:Math.max(a.users,b.users||0)}),{activeCases:0,users:0}) : null;
      return {active,trial,trialUntil,paidUntil,exempt:!!record,
        until:record&&record.ends===null?null:(ends.at(-1)??null),
        limits:active?limits:null};
    };
    const membership={
      map:scope('map',10,k=>k.startsWith('map-')),
      control:scope('control',20,k=>k==='control')
    };
    return {balances,mapUntil:membership.map.until,mapAccess:membership.map.active,
      control:membership.control.limits,membership,grants,
      orders:this.db.prepare('SELECT id,plan,status,created,paid_at FROM orders WHERE owner=? ORDER BY created DESC').all(owner)};
  }
  consume(owner,app,caseId){
    this.account(owner);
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
    this.account(owner);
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
