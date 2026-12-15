// Pagina permanente "Elige tus eBooks" (/elige-tus-ebooks). Decision de
// Manuel (10 dic 2026): cada eBook a $150 y 5 eBooks por $500. Cada 5
// eBooks cuestan el precio del paquete y los que sobran el precio unitario
// (7 eBooks = $500 + 2 x $150). Todo se mueve desde /admin (contenido).
//
// Promo expres de 24 h: a quien empezo a pagar eBooks y no termino (en esta
// pagina o desde la ficha de un eBook) le llega UN correo, una hora despues,
// con un link personal: sus mismos eBooks con precio expres durante 24 h.
// El servidor revisa el link y la hora al cobrar.
//
// Flujo de seguimiento (14 dic 2026, "haz un flujo de mails y automatizalo"):
// correo 2 "ultimas horas" 4 h antes de que venza el precio expres (mismo
// link) y correo 3 a los 3 dias, con precio normal, si sigue sin pagar. Sin
// descuentos nuevos. elige_recordatorio_excluir (contenido) = correos que
// pagaron por fuera (transferencia) y no deben recibirlos.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const store = require('./store');
const promoBuenFin = require('./promoBuenFin');

const PROMO = 'elige-ebooks';

function numero(valor, porDefecto) {
  const n = parseFloat(String(valor == null ? '' : valor).replace(/,/g, ''));
  return Number.isFinite(n) && n > 0 ? n : porDefecto;
}

function config(c = store.getContent()) {
  return {
    activo: c.elige_activo !== 'false',
    precioUno: numero(c.elige_precio_uno, 150),
    precioPaquete: numero(c.elige_precio_paquete, 500),
    tamano: Math.max(2, Math.round(numero(c.elige_tamano_paquete, 5))),
    // Todos los eBooks juntos (Manuel, 11 dic 2026: $3,500).
    precioTodos: numero(c.elige_precio_todos, 3500),
    express: {
      activo: c.elige_express_activo !== 'false',
      precioUno: numero(c.elige_express_precio_uno, 120),
      precioPaquete: numero(c.elige_express_precio_paquete, 450),
      horasEspera: numero(c.elige_express_horas_espera, 1),
      horasVigencia: numero(c.elige_express_horas_vigencia, 24),
    },
  };
}

// Los mismos eBooks de siempre: individuales, visibles y con su PDF.
function ebooks() {
  return promoBuenFin.ebooksPromo();
}

function esTodos(cantidad, precios) {
  return !!(precios.precioTodos && precios.totalCatalogo && cantidad >= precios.totalCatalogo);
}

function calcular(cantidad, precios) {
  const { precioUno, precioPaquete, tamano } = precios;
  const paquetes = Math.floor(cantidad / tamano);
  const sueltos = cantidad % tamano;
  const normal = paquetes * precioPaquete + sueltos * precioUno;
  if (esTodos(cantidad, precios) && precios.precioTodos < normal) return { paquetes, sueltos, total: precios.precioTodos, todos: true };
  return { paquetes, sueltos, total: normal };
}

// Precio de cada eBook del pedido; la suma da exactamente el total.
function repartir(cantidad, precios) {
  const { paquetes, total, todos } = calcular(cantidad, precios);
  if (todos) {
    const cada = Math.round((total / cantidad) * 100) / 100;
    const l = Array.from({ length: cantidad }, () => cada);
    l[0] = Math.round((l[0] + total - cada * cantidad) * 100) / 100;
    return l;
  }
  const enPaquete = paquetes * precios.tamano;
  const porLibro = Math.round((precios.precioPaquete / precios.tamano) * 100) / 100;
  const lista = [];
  for (let i = 0; i < cantidad; i++) lista.push(i < enPaquete ? porLibro : precios.precioUno);
  const suma = lista.reduce((a, b) => a + b, 0);
  if (lista.length && Math.abs(total - suma) > 0.001) lista[0] = Math.round((lista[0] + total - suma) * 100) / 100;
  return lista;
}

// ---- Link expres ----
// Formato: <idPedido>.<token>. Vale hasta expressHasta del pedido.
function pedidoExpress(codigo, ahora = new Date()) {
  const [id, token] = String(codigo || '').split('.');
  if (!id || !token) return null;
  const order = store.getOrder(Number(id));
  if (!order || !order.expressToken || !order.expressHasta) return null;
  const a = Buffer.from(String(order.expressToken));
  const b = Buffer.from(String(token));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  if (ahora >= new Date(order.expressHasta)) return { vencido: true, order };
  return { vencido: false, order };
}

function preciosPara(codigoExpress, c = config()) {
  const todos = { precioTodos: c.precioTodos, totalCatalogo: ebooks().length };
  const base = { precioUno: c.precioUno, precioPaquete: c.precioPaquete, tamano: c.tamano, ...todos };
  if (!codigoExpress) return { precios: base, express: null };
  const r = pedidoExpress(codigoExpress);
  if (!r || r.vencido) return { precios: base, express: r ? { vencido: true } : null };
  return {
    precios: { precioUno: c.express.precioUno, precioPaquete: c.express.precioPaquete, tamano: c.tamano, ...todos },
    express: { vencido: false, hasta: r.order.expressHasta, codigo: codigoExpress },
  };
}

// ---- Pagos a medias ----
function esEbook(itemId, porId) {
  return porId.has(Number(itemId));
}

// Pedidos de eBooks (de esta pagina o de la ficha) que siguen sin pagar.
function candidatos(ahora = new Date(), c = config()) {
  const porId = new Map(ebooks().map((e) => [e.id, e]));
  const pedidos = store.getOrders();
  const yaAvisados = new Set(pedidos.filter((o) => o.expressEnviadoAt && o.email).map((o) => o.email.toLowerCase()));
  const desde = ahora.getTime() - 48 * 3600 * 1000;
  const hasta = ahora.getTime() - c.express.horasEspera * 3600 * 1000;
  const ultimo = new Map();
  pedidos
    .filter((o) => ['pendiente', 'en_proceso'].includes(o.estado) && o.email && o.promo !== 'buen-fin')
    .filter((o) => (o.items || []).some((i) => i.tipo === 'producto' && esEbook(i.itemId, porId))
      && (o.items || []).every((i) => i.tipo === 'producto' && (esEbook(i.itemId, porId) || !(Number(i.precio) > 0))))
    .forEach((o) => {
      const k = o.email.toLowerCase();
      const p = ultimo.get(k);
      if (!p || new Date(o.createdAt) > new Date(p.createdAt)) ultimo.set(k, o);
    });
  return [...ultimo.values()].filter((o) => {
    const t = new Date(o.createdAt).getTime();
    const k = o.email.toLowerCase();
    // Si ya compro eBooks despues de abrir este pedido, no se le escribe.
    const comproDespues = pedidos.some((x) => x.estado === 'aprobado' && x.email && x.email.toLowerCase() === k && new Date(x.createdAt) >= new Date(o.createdAt));
    return t >= desde && t <= hasta && !yaAvisados.has(k) && !comproDespues;
  });
}

let corriendo = false;
async function revisarCarritos(ahora = new Date()) {
  const c = config();
  if (!c.activo || !c.express.activo || corriendo) return { enviados: 0 };
  corriendo = true;
  let enviados = 0;
  try {
    const { enviarCorreoExpressEbooks } = require('./email');
    const revisarPagos = require('./revisarPagos');
    const client = require('./routes/checkout').mpClient();
    const porId = new Map(ebooks().map((e) => [e.id, e]));
    const { SITE_URL } = require('./config');
    for (const order of candidatos(ahora, c)) {
      try {
        if (client) {
          const r = await revisarPagos.revisarPedido(order, { client, ahora, marcarAbandonados: false });
          if (r.resultado !== 'sin_pago') continue;
        }
        const correo = order.email.toLowerCase();
        store.importarContactosCampana([{ email: correo }]);
        const contacto = store.getContactosCampana().find((x) => x.email === correo);
        if (contacto && contacto.activo === false) {
          store.updateOrder(order.id, { expressEnviadoAt: new Date().toISOString(), expressOmitido: 'baja' });
          continue;
        }
        const token = crypto.randomBytes(18).toString('hex');
        const hasta = new Date(Date.now() + c.express.horasVigencia * 3600 * 1000).toISOString();
        store.updateOrder(order.id, { expressToken: token, expressHasta: hasta });
        const elegidos = (order.items || []).map((i) => porId.get(Number(i.itemId))).filter(Boolean)
          .map((e) => ({ id: e.id, titulo: e.titulo, imagen: e.imagen || '' }));
        const ids = elegidos.map((e) => e.id).join(',');
        await enviarCorreoExpressEbooks({
          to: correo,
          nombre: contacto ? contacto.nombre : '',
          siteUrl: SITE_URL,
          link: `${SITE_URL}/elige-tus-ebooks?express=${order.id}.${token}&eb=${ids}`,
          elegidos,
          normal: { precioUno: c.precioUno, precioPaquete: c.precioPaquete },
          express: c.express,
          tamano: c.tamano,
          hasta,
          unsubscribeUrl: contacto ? `${SITE_URL}/desuscribir?id=${contacto.id}&token=${contacto.unsubToken}` : `${SITE_URL}/`,
        });
        store.updateOrder(order.id, { expressEnviadoAt: new Date().toISOString() });
        enviados += 1;
      } catch (err) {
        console.error(`[eligeEbooks] No se pudo mandar la promo exprés (pedido ${order.id}):`, err.message);
      }
    }
  } finally {
    corriendo = false;
  }
  return { enviados };
}

// ---- Seguimiento: ultimas horas del expres y recordatorio a 3 dias ----
function excluidos(c = store.getContent()) {
  return new Set(String(c.elige_recordatorio_excluir || '').split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean));
}

function pedidosEbooksPendientes(pedidos, porId) {
  const ultimo = new Map();
  pedidos
    .filter((o) => ['pendiente', 'en_proceso'].includes(o.estado) && o.email && o.promo !== 'buen-fin')
    .filter((o) => (o.items || []).some((i) => i.tipo === 'producto' && esEbook(i.itemId, porId))
      && (o.items || []).every((i) => i.tipo === 'producto' && (esEbook(i.itemId, porId) || !(Number(i.precio) > 0))))
    .forEach((o) => {
      const k = o.email.toLowerCase();
      const p = ultimo.get(k);
      if (!p || new Date(o.createdAt) > new Date(p.createdAt)) ultimo.set(k, o);
    });
  return [...ultimo.values()];
}

function comproDespues(pedidos, o) {
  const k = o.email.toLowerCase();
  return pedidos.some((x) => x.estado === 'aprobado' && x.email && x.email.toLowerCase() === k && new Date(x.createdAt) >= new Date(o.createdAt));
}

function candidatosSeguimiento(ahora = new Date()) {
  const porId = new Map(ebooks().map((e) => [e.id, e]));
  const pedidos = store.getOrders();
  const fuera = excluidos();
  const t = ahora.getTime();
  const ultimas = [];
  const recordatorio = [];
  for (const o of pedidosEbooksPendientes(pedidos, porId)) {
    const k = o.email.toLowerCase();
    if (fuera.has(k) || comproDespues(pedidos, o)) continue;
    if (o.expressHasta && o.expressToken && o.expressEnviadoAt && !o.expressOmitido && !o.ultimasHorasAt) {
      const fin = new Date(o.expressHasta).getTime();
      if (t >= fin - 4 * 3600 * 1000 && t < fin - 15 * 60 * 1000) ultimas.push(o);
    }
    const creado = new Date(o.createdAt).getTime();
    if (!o.recordatorio3dAt && t >= creado + 72 * 3600 * 1000 && t <= creado + 7 * 24 * 3600 * 1000) recordatorio.push(o);
  }
  return { ultimas, recordatorio };
}

let siguiendo = false;
async function revisarSeguimiento(ahora = new Date()) {
  const c = config();
  if (!c.activo || store.getContent().elige_seguimiento_activo === 'false' || siguiendo) return { ultimas: 0, recordatorio: 0 };
  siguiendo = true;
  const cuenta = { ultimas: 0, recordatorio: 0 };
  try {
    const { enviarCorreoSeguimientoEbooks } = require('./email');
    const revisarPagos = require('./revisarPagos');
    const client = require('./routes/checkout').mpClient();
    const porId = new Map(ebooks().map((e) => [e.id, e]));
    const { SITE_URL } = require('./config');
    const { ultimas, recordatorio } = candidatosSeguimiento(ahora);
    const tareas = [...ultimas.map((o) => ['ultimas', o]), ...recordatorio.map((o) => ['recordatorio', o])];
    for (const [tipo, order] of tareas) {
      const campo = tipo === 'ultimas' ? 'ultimasHorasAt' : 'recordatorio3dAt';
      try {
        if (client) {
          const r = await revisarPagos.revisarPedido(order, { client, ahora, marcarAbandonados: false });
          if (r.resultado !== 'sin_pago') continue;
        }
        const correo = order.email.toLowerCase();
        const contacto = store.getContactosCampana().find((x) => x.email === correo);
        if (contacto && contacto.activo === false) { store.updateOrder(order.id, { [campo]: new Date().toISOString() }); continue; }
        const elegidos = (order.items || []).map((i) => porId.get(Number(i.itemId))).filter(Boolean)
          .map((e) => ({ id: e.id, titulo: e.titulo, imagen: e.imagen || '' }));
        if (!elegidos.length) continue;
        const ids = elegidos.map((e) => e.id).join(',');
        const link = tipo === 'ultimas'
          ? `${SITE_URL}/elige-tus-ebooks?express=${order.id}.${order.expressToken}&eb=${ids}`
          : `${SITE_URL}/elige-tus-ebooks?eb=${ids}`;
        await enviarCorreoSeguimientoEbooks({
          tipo,
          to: correo,
          nombre: contacto ? contacto.nombre : '',
          siteUrl: SITE_URL,
          link,
          elegidos,
          normal: { precioUno: c.precioUno, precioPaquete: c.precioPaquete },
          express: c.express,
          tamano: c.tamano,
          hasta: order.expressHasta,
          unsubscribeUrl: contacto ? `${SITE_URL}/desuscribir?id=${contacto.id}&token=${contacto.unsubToken}` : `${SITE_URL}/`,
        });
        store.updateOrder(order.id, { [campo]: new Date().toISOString() });
        cuenta[tipo] += 1;
      } catch (err) {
        console.error(`[eligeEbooks] Seguimiento ${tipo} (pedido ${order.id}):`, err.message);
      }
    }
  } finally {
    siguiendo = false;
  }
  return cuenta;
}


// ---- Muestras, más vendidos, paquetes por tema y opiniones ----
// Paginas de muestra en public/img/muestras/<slug>-1..3.webp (las genera
// scripts/generar_muestras_ebooks.py a partir del PDF).
// Foto en vez de portada de diseño cuando la imagen del producto no es una
// foto del platillo (Manuel, 12 dic 2026: Velas se veia distinta).
// Todas las tarjetas con foto del platillo (Manuel, 12 dic 2026): los eBooks
// cuya imagen es la portada de diseño usan una foto sacada del propio PDF.
const FOTOS = Object.fromEntries(
  fs.existsSync(path.join(__dirname, '..', 'public', 'img', 'fotos-ebooks'))
    ? fs.readdirSync(path.join(__dirname, '..', 'public', 'img', 'fotos-ebooks'))
      .filter((f) => f.endsWith('_foto_portada_v1.jpg'))
      .map((f) => [f.replace('_foto_portada_v1.jpg', ''), `/img/fotos-ebooks/${f}`])
    : []
);

const CARPETA_MUESTRAS = path.join(__dirname, '..', 'public', 'img', 'muestras');
function muestras(slug) {
  if (!slug) return [];
  return [1, 2, 3].map((i) => `${slug}-${i}.webp`)
    .filter((f) => fs.existsSync(path.join(CARPETA_MUESTRAS, f)))
    .map((f) => `/img/muestras/${f}`);
}

// Los eBooks que más se han vendido (pagos aprobados en todo el sitio).
function masVendidos(n = 5) {
  const ids = new Set(ebooks().map((e) => e.id));
  const cuenta = new Map();
  store.getOrders().filter((o) => o.estado === 'aprobado').forEach((o) => {
    (o.items || []).forEach((i) => {
      const id = Number(i.itemId);
      if (i.tipo === 'producto' && ids.has(id)) cuenta.set(id, (cuenta.get(id) || 0) + 1);
    });
  });
  return [...cuenta.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([id]) => id);
}

// Paquetes armados por tema, vigentes y con todos sus eBooks disponibles.
function paquetes(c = store.getContent(), ahora = new Date()) {
  let lista = [];
  try { lista = JSON.parse(c.elige_paquetes || '[]'); } catch (e) { return []; }
  const porSlug = new Map(ebooks().map((e) => [e.slug, e]));
  return (Array.isArray(lista) ? lista : [])
    .filter((p) => p && p.nombre && Array.isArray(p.slugs) && (!p.hasta || new Date(p.hasta) > ahora))
    .map((p) => ({ nombre: String(p.nombre), texto: String(p.texto || ''), hasta: p.hasta || null, ids: p.slugs.map((s) => porSlug.get(s)).filter(Boolean).map((e) => e.id) }))
    .filter((p) => p.ids.length >= 2);
}

// "Nombre | texto", una por renglon.
function opiniones(c = store.getContent()) {
  return String(c.elige_opiniones || '').split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
    const i = l.indexOf('|');
    return i > 0 ? { nombre: l.slice(0, i).trim(), texto: l.slice(i + 1).trim() } : { nombre: '', texto: l };
  }).filter((o) => o.texto).slice(0, 12);
}

// ---- Embudo: en qué paso se va la gente ----
// Se cuenta en memoria y se guarda cada 10 minutos (el store guarda todo el
// JSON en cada escritura; no se escribe por cada visita).
const PASOS = ['visita', 'muestra', 'elige', 'comprar', 'pagar'];
let pendiente = {};
function diaCdmx(fecha = new Date()) {
  return fecha.toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
}
function registrarPaso(paso) {
  if (!PASOS.includes(paso)) return false;
  const dia = diaCdmx();
  const d = pendiente[dia] || (pendiente[dia] = {});
  d[paso] = (d[paso] || 0) + 1;
  return true;
}
function guardarEmbudo() {
  if (!Object.keys(pendiente).length) return;
  const conteos = pendiente;
  pendiente = {};
  store.sumarEmbudoElige(conteos);
}
function resumenEmbudo(dias = 7, ahora = new Date()) {
  const guardado = store.getEmbudoElige();
  const desde = diaCdmx(new Date(ahora.getTime() - (dias - 1) * 864e5));
  const total = Object.fromEntries(PASOS.map((p) => [p, 0]));
  const sumar = (obj) => Object.entries(obj).forEach(([dia, pasos]) => {
    if (dia < desde) return;
    PASOS.forEach((p) => { total[p] += Number(pasos[p] || 0); });
  });
  sumar(guardado);
  sumar(pendiente);
  const limite = new Date(`${desde}T00:00:00-06:00`);
  const aprobados = store.getOrders().filter((o) => o.promo === PROMO && o.estado === 'aprobado' && new Date(o.createdAt) >= limite);
  total.compraron = aprobados.length;
  return { dias, desde, pasos: total };
}

function resumen() {
  const pedidos = store.getOrders();
  const aprobados = pedidos.filter((o) => o.promo === PROMO && o.estado === 'aprobado');
  const express = aprobados.filter((o) => o.promoExpress);
  return {
    compras: aprobados.length,
    ebooks: aprobados.reduce((a, o) => a + (o.items || []).length, 0),
    ingreso: aprobados.reduce((a, o) => a + (Number(o.total) || 0), 0),
    expressEnviados: pedidos.filter((o) => o.expressEnviadoAt && !o.expressOmitido).length,
    expressRecuperados: express.length,
    ultimasHorasEnviados: pedidos.filter((o) => o.ultimasHorasAt).length,
    recordatorio3dEnviados: pedidos.filter((o) => o.recordatorio3dAt).length,
    expressIngreso: express.reduce((a, o) => a + (Number(o.total) || 0), 0),
  };
}

function iniciar() {
  setInterval(() => { try { guardarEmbudo(); } catch (e) { console.error('[eligeEbooks] embudo:', e.message); } }, 10 * 60 * 1000).unref();
  setTimeout(() => revisarCarritos().catch(() => {}), 5 * 60 * 1000);
  setInterval(() => revisarCarritos().catch(() => {}), 10 * 60 * 1000);
  setTimeout(() => revisarSeguimiento().catch(() => {}), 7 * 60 * 1000);
  setInterval(() => revisarSeguimiento().catch(() => {}), 10 * 60 * 1000);
}

module.exports = { FOTOS, muestras, masVendidos, paquetes, opiniones, registrarPaso, guardarEmbudo, resumenEmbudo, PROMO, config, ebooks, calcular, repartir, pedidoExpress, preciosPara, candidatos, revisarCarritos, candidatosSeguimiento, revisarSeguimiento, resumen, iniciar };
