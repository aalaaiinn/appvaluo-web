export const catalogVersion = 'propuesta-2026-12-24';
export const applications = [
  {id:'opinion', name:'Opinión de Valor', group:'Valuación', description:'Estimación comercial de inmuebles con comparables e informe PDF.'},
  {id:'captura', name:'Captura de Avalúos', group:'Valuación', description:'Organiza documentos, fotografías, cálculos y expedientes técnicos.'},
  {id:'mapa', name:'Mapa Dinámico', group:'Información inmobiliaria', description:'Consulta referencias, históricos disponibles y planos de valores.'},
  {id:'control', name:'Control de Trámites', group:'Gestión', description:'Da seguimiento a expedientes, etapas y vencimientos.'},
  {id:'propiedades', name:'Propiedades', group:'Información inmobiliaria', description:'Publica y consulta fichas de inmuebles.'},
  {id:'escrituracion', name:'Escrituración', group:'Gestión', description:'Estima gastos notariales e impuestos de una operación.'},
  {id:'vision', name:'IA Visión', group:'Herramientas', description:'Apoya la creación de imágenes y presentaciones inmobiliarias.'},
  {id:'croquis', name:'Croquis IA CAD', group:'Herramientas', description:'Apoya la elaboración de croquis, planos y mediciones.'},
  {id:'catastral', name:'Agente Catastral', group:'Gestión', description:'Apoya la preparación de trámites catastrales.'}
];
const packs = (app, noun, values) => values.map(([quantity, pesos]) => ({
  id:app+'-'+quantity, app, label:quantity+' '+(quantity===1 ? (app==='opinion'?'opinión':'avalúo') : noun), mode:quantity===1?'individual':'package',
  quantity, amount:pesos*100, unit:pesos*100/quantity,
  benefits:{mapDays:30}, recommended:quantity===9
}));
export const plans = [
  ...packs('opinion','opiniones',[[1,245],[3,690],[9,1890],[20,4000]]),
  ...packs('captura','avalúos',[[1,180],[3,510],[9,1440],[20,3000]]),
  {id:'mapa-mensual',app:'mapa',label:'Mensual',mode:'membership',amount:24900,months:1,benefits:{mapMonths:1}},
  {id:'mapa-anual',app:'mapa',label:'Anual',mode:'membership',amount:249000,months:12,benefits:{mapMonths:12}},
  {id:'control-basico',app:'control',label:'Básico',mode:'membership',amount:19900,months:1,benefits:{activeCases:20,users:1}},
  {id:'control-profesional',app:'control',label:'Profesional',mode:'membership',amount:34900,months:1,benefits:{activeCases:100,users:3}},
  {id:'mapa-control',app:'control',label:'Mapa + Control',mode:'bundle',amount:39900,months:1,benefits:{mapMonths:1,activeCases:20,users:1}},
  {id:'propiedades-gratis',app:'propiedades',label:'Publicación gratuita',mode:'free',amount:0},
  ...['escrituracion','vision','croquis','catastral'].map(app=>({id:app+'-cotizar',app,label:'Cotizar',mode:'quote',amount:null}))
];
export const money = cents => cents === null ? 'Cotizar' : new Intl.NumberFormat('es-MX',{style:'currency',currency:'MXN',maximumFractionDigits:cents%100===0?0:2}).format(cents/100);
export function findPlan(id, list=plans) { return list.find(p=>p.id===id); }
