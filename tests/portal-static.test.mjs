/**
 * Verificación del portal central sin dependencias, red ni despliegues.
 * Ejecutar desde la raíz: node --test tests/portal-static.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const css = readFileSync(new URL("../estilos.css", import.meta.url), "utf8");
const cname = readFileSync(new URL("../CNAME", import.meta.url), "utf8").trim();

// Los atributos de los enlaces pueden variar de orden (por ejemplo, Mapa abre nueva pestaña).
const cards = [...html.matchAll(/<a class="branch-card (branch-[a-z-]+)"([^>]*)>/g)]
  .map((match) => {
    const close = html.indexOf("</a>", match.index);
    assert.ok(close > match.index, "Cada tarjeta debe tener cierre");
    const attrs = match[2];
    const getAttr = (name) => attrs.match(new RegExp(name + '="([^"]*)"'))?.[1] ?? "";
    return {
      className: match[1],
      categories: getAttr("data-categories"),
      href: getAttr("href"),
      label: getAttr("aria-label"),
      text: html.slice(match.index, close).replace(/<[^>]*>/g, " ").replace(/\s+/g, " "),
    };
  });

test("El portal incluye nueve herramientas únicas con direcciones profesionales", () => {
  assert.equal(cards.length, 9);
  assert.equal(new Set(cards.map((card) => card.href)).size, cards.length);
  assert.equal(new Set(cards.map((card) => card.className)).size, cards.length);
  for (const card of cards) {
    const url = new URL(card.href);
    assert.equal(url.protocol, "https:");
    assert.ok(url.hostname.endsWith(".xn--appvalo-c2a.com"), card.href);
    assert.ok(card.label.startsWith("Abrir AppValúo"), card.label);
    assert.ok(card.categories.trim().length > 0);
    assert.ok(!card.href.includes(".vercel.app"));
  }
  assert.ok(cards.some((card) => card.className === "branch-captura" && card.href === "https://captura.appvalúo.com/"));
});

test("La navegación del sitio conserva la estructura y dominio principal", () => {
  assert.equal(cname, "xn--appvalo-c2a.com");
  for (const id of ["ramas-appvaluo", "muestras", "precios", "contacto", "portal-grid", "portal-counter", "portal-empty"]) {
    assert.ok(html.includes(`id="${id}"`), `Se requiere #${id}`);
  }
  assert.ok(html.includes('role="search"'));
  assert.ok(html.includes('aria-controls="portal-grid"'));
  assert.ok(html.includes('aria-live="polite"'));
  assert.ok(css.includes("prefers-reduced-motion"));
  assert.ok(css.includes("#portal-grid .branch-wrap[hidden]"));
  assert.ok(css.includes("@media (max-width: 560px)"));
});

test("El buscador y los filtros operan sin consultar servidores", () => {
  const inlineScript = html.match(/<script>([\s\S]*?)<\/script>/)?.[1] ?? "";
  assert.ok(inlineScript, "Script de página faltante");
  // Se comprueba la sintaxis del script completo.
  new Function(inlineScript);
  const start = inlineScript.indexOf("// Filtros ligeros del portal");
  const end = inlineScript.indexOf('document.getElementById("year")', start);
  assert.ok(start >= 0 && end > start, "Script de filtros incompleto");
  const filterScript = inlineScript.slice(start, end);

  const search = { value: "", listeners: {}, addEventListener(name, fn) { this.listeners[name] = fn; } };
  const buttons = ["all", "valuacion", "inmobiliario", "gestion", "diseno"].map((filter) => ({
    dataset: { filter }, listeners: {}, attributes: {},
    classList: { toggle() {} },
    addEventListener(name, fn) { this.listeners[name] = fn; },
    setAttribute(key, val) { this.attributes[key] = val; },
  }));
  const wraps = cards.map((card) => ({
    hidden: false,
    querySelector() { return { dataset: { categories: card.categories }, textContent: card.text }; },
  }));
  const counter = { textContent: "" };
  const empty = { hidden: true };
  const nodes = { "portal-search-input": search, "portal-counter": counter, "portal-empty": empty };
  const mockDocument = {
    getElementById(id) { return nodes[id] ?? null; },
    querySelectorAll(selector) {
      if (selector === ".portal-filter") return buttons;
      if (selector === "#portal-grid .branch-wrap") return wraps;
      throw new Error(`Unexpected selector: ${selector}`);
    },
  };
  new Function("document", filterScript)(mockDocument);
  assert.equal(counter.textContent, "9 herramientas disponibles");
  for (const [category, count] of [["valuacion", 5], ["inmobiliario", 2], ["gestion", 4], ["diseno", 2], ["all", 9]]) {
    buttons.find((button) => button.dataset.filter === category).listeners.click();
    assert.equal(wraps.filter((wrap) => !wrap.hidden).length, count, category);
  }
  search.value = "captura";
  search.listeners.input();
  assert.equal(wraps.filter((wrap) => !wrap.hidden).length, 1);
  assert.equal(counter.textContent, "1 herramienta disponible");
  search.value = "término inexistente";
  search.listeners.input();
  assert.equal(wraps.filter((wrap) => !wrap.hidden).length, 0);
  assert.equal(empty.hidden, false);
  search.value = "opinion";
  search.listeners.input();
  assert.equal(wraps.filter((wrap) => !wrap.hidden).length, 1, "Búsqueda sin acentos");
});

test("Los nueve accesos mantienen la ruta, imagen y nombre accesible correctos", () => {
  const expected = new Map([
    ["branch-opinion", "https://opinion.appvalúo.com/"],
    ["branch-captura", "https://captura.appvalúo.com/"],
    ["branch-properties", "https://propiedades.appvalúo.com/"],
    ["branch-visual", "https://visual.appvalúo.com/login"],
    ["branch-croquis", "https://croquis.appvalúo.com/"],
    ["branch-escrituracion", "https://escrituracion.appvalúo.com/"],
    ["branch-tramites", "https://control.appvalúo.com/"],
    ["branch-catastral", "https://catastral.appvalúo.com/nuevo-tramite"],
    ["branch-map", "https://mapa.appvalúo.com/"],
  ]);
  assert.equal(cards.length, expected.size);
  for (const card of cards) {
    assert.equal(card.href, expected.get(card.className), `Enlace incorrecto: ${card.className}`);
    const cardStart = html.indexOf(`<a class="branch-card ${card.className}"`);
    assert.ok(cardStart >= 0, `Falta tarjeta ${card.className}`);
    const cardEnd = html.indexOf("</a>", cardStart);
    const markup = html.slice(cardStart, cardEnd);
    const imageSrc = markup.match(/<img\b[^>]*\bsrc="([^"]+)"/)?.[1];
    const imageAlt = markup.match(/<img\b[^>]*\balt="([^"]+)"/)?.[1];
    assert.ok(imageSrc, "Imagen ausente: " + card.className);
    if (card.className === "branch-captura") {
      assert.equal(imageSrc, "https://captura.appvalúo.com/brand-2026/icon-512.png");
      assert.ok(markup.includes("img/appvaluo-logo.jpg"), "Debe existir respaldo local del logotipo");
    } else {
      assert.ok(!imageSrc.startsWith("http"), "Imagen local requerida: " + card.className);
      assert.ok(existsSync(new URL("../" + imageSrc, import.meta.url)), "Archivo inexistente: " + imageSrc);
    }
    assert.ok(imageAlt?.trim(), `Texto alternativo ausente: ${card.className}`);
  }
});

test("La portada identifica a AppValúo como portal único y genera vistas previas oficiales", () => {
  assert.match(html, /<title>AppValúo \| Valuación, propiedades y soluciones digitales inmobiliarias<\/title>/);
  assert.ok(html.includes('<link rel="canonical" href="https://xn--appvalo-c2a.com/" />'));
  assert.ok(html.includes('<meta property="og:url" content="https://xn--appvalo-c2a.com/" />'));
  assert.ok(html.includes('<meta property="og:image" content="https://xn--appvalo-c2a.com/img/appvaluo-logo.jpg" />'));
  assert.ok(html.includes('<meta name="twitter:card" content="summary_large_image" />'));
  assert.ok(html.includes('class="btn-primary" href="#ramas-appvaluo"'));
  assert.ok(html.includes('class="btn-secondary" href="soluciones-inmobiliarias.html"'));
  assert.ok(!html.includes('<meta property="og:url" content="https://appvaluo-propiedades.vercel.app"'));
});

test("Opinión de Valor utiliza el dominio oficial y no rutas temporales", () => {
  const url = "https://opinion.appvalúo.com/";
  assert.equal(cards.filter(card => card.href === url).length, 1);
  assert.equal(cards.filter(card => card.href.includes(".vercel.app")).length, 0);
  assert.ok(html.includes('class="nav-cta" href="' + url + '"'));
  assert.ok(!html.includes("Acceso temporal disponible"));
});

test("Renovación 2026 incorpora seis aplicaciones principales y herramientas complementarias", () => {
  const order = ["branch-captura", "branch-opinion", "branch-properties", "branch-map", "branch-tramites", "branch-escrituracion"];
  assert.deepEqual(cards.slice(0,6).map(x => x.className), order);
  assert.deepEqual(cards.slice(6).map(x => x.className), ["branch-visual", "branch-croquis", "branch-catastral"]);
  for (const id of ["metodologia", "contactLeadForm", "muestras", "mapa-dinamico-appvalúo"]) {
    assert.ok(html.includes('id="' + id + '"'), "Falta sección "+id);
  }
  assert.ok(html.includes('portal-2026.css?v=20261115'));
  assert.ok(html.includes('img/arquitectura-portada.webp'));
  assert.ok(html.includes('class="hero-map-preview"'));
  assert.equal((html.match(/class="branch-benefits"/g) || []).length, 9);
  assert.ok(html.includes('https://wa.me/523113396544'));
  assert.ok(!html.includes('https://appvaluo-opinion-valor-rapida-22s4mm53v.vercel.app/'));
});


test("El catálogo comercial conserva publicación gratuita y rutas sin cobrar ni cambiar membresías", () => {
  const part = html.match(/<section id="precios"[\s\S]*?<\/section>/)?.[0];
  assert.ok(part);
  for (const url of ["https://opinion.appvalúo.com/", "https://mapa.appvalúo.com/", "https://captura.appvalúo.com/", "https://propiedades.appvalúo.com/"]) assert.ok(part.includes(url));
  assert.match(part, /Publica tu inmueble gratis/);
  const properties = part.match(/<article class="feature-card"><h3>AppValúo Propiedades<\/h3>[\s\S]*?<\/article>/)?.[0];
  assert.ok(properties, 'Tarjeta de Propiedades ausente');
  assert.match(properties, /Facebook, Instagram y TikTok/);
  assert.match(properties, /según la programación de AppValúo/);
  assert.match(properties, /No necesitas comprar publicidad/);
  assert.match(properties, /data-lead-service="Publicación gratuita de propiedades"/);
  assert.doesNotMatch(properties, /checkout|billing|Comprar créditos/i);
  assert.match(part, /no genera ningún cobro/);
  assert.match(part, /Consultar membresía/);
  const optionMarkup = html.match(/<select name="servicio"[^>]*>[\s\S]*?<\/select>/)[0];
  const chosen = [...part.matchAll(/data-lead-service="([^"]+)"/g)].map(m => m[1]);
  assert.equal(chosen.length, 6);
  for (const service of chosen) assert.ok(optionMarkup.includes("<option>"+service+"</option>"), service);
  assert.match(html, /paquetes-inmobiliarias\.html">Comparar paquetes desde \$6,900 MXN/);
});

test("El portal prepara el mensaje y no abre ni envía WhatsApp automáticamente", () => {
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const flow=script.slice(script.indexOf('const leadForm ='),script.indexOf('document.getElementById("year")'));
  assert.match(flow,/services\.has\(chosen\)/);
  assert.match(flow,/encodeURIComponent\(content\)/);
  assert.match(flow,/Portal AppValúo · Servicios/);
  assert.match(flow,/clearLeadPreview/);
  assert.doesNotMatch(flow,/window\.open\(|fetch\(|localStorage|sessionStorage|innerHTML/);
  assert.match(html,/id="leadPreview"[^>]*hidden/);
  assert.match(html,/id="leadMessage" readonly/);
  assert.match(html,/id="leadSend" class="btn-primary" target="_blank" rel="noopener noreferrer"/);
});


test("Emula la interacción: preselección, campos vacíos, preparación y limpieza de enlace", () => {
  const source=html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const flow=source.slice(source.indexOf('const leadForm ='),source.indexOf('document.getElementById("year")'));
  function field(value="") {return {value,error:"",listeners:{},setCustomValidity(v){this.error=v;},addEventListener(n,fn){this.listeners[n]=fn;},focus(){}};}
  const service=field(),name=field(),message=field(),preview={hidden:true},prepared=field(),send={href:null,removeAttribute(n){this[n]=null;}},status={textContent:""};
  service.options=[{value:""},{value:"Membresía del Mapa Dinámico"},{value:"Publicación gratuita de propiedades"}];
  const form={elements:{nombre:name,servicio:service,mensaje:message},listeners:{},addEventListener(n,fn){this.listeners[n]=fn;},reportValidity(){return ![name,service,message].some(n=>n.error);}};
  const links=service.options.slice(1).map(option=>({dataset:{leadService:option.value},listeners:{},addEventListener(n,fn){this.listeners[n]=fn;}}));
  const nodes={contactLeadForm:form,leadPreview:preview,leadMessage:prepared,leadSend:send,leadStatus:status};
  new Function("document",flow)({getElementById:id=>nodes[id],querySelectorAll:s=>{assert.equal(s,"[data-lead-service]");return links;}});
  links[0].listeners.click({button:0});
  assert.equal(service.value,"Membresía del Mapa Dinámico");
  let prevented=false;
  const submit=()=>form.listeners.submit({preventDefault(){prevented=true;}});
  name.value="  ";message.value="Quiero información";
  submit();assert.ok(prevented);assert.equal(preview.hidden,true);assert.ok(name.error);
  name.value="Prueba & QA";submit();
  assert.equal(preview.hidden,false);
  const link=new URL(send.href);
  assert.equal(link.hostname,"wa.me");
  assert.equal(link.pathname,"/523113396544");
  assert.equal(link.searchParams.get("text"),prepared.value);
  assert.match(prepared.value,/Prueba & QA/);
  assert.match(prepared.value,/Membresía del Mapa Dinámico/);
  message.value="Nuevo texto";form.listeners.input({target:message});
  assert.equal(preview.hidden,true);assert.equal(send.href,null);
  service.value="No válido";submit();
  assert.equal(preview.hidden,true);assert.equal(send.href,null);
  links[1].listeners.click({button:0});submit();
  assert.equal(preview.hidden,false);assert.match(prepared.value,/Publicación gratuita de propiedades/);
});
