// Medición de aperturas y clics de las campañas de correo (ficha 360°).
// Cada envío de campaña corre dentro de rastreoCorreo.conContexto(...); el
// cliente de Resend (src/email.js y src/campanas.js) pasa el HTML por
// marcarHtml, que agrega un pixel invisible y cambia cada link por
// /c/l/<token>?u=<link>. Los eventos van a la tabla correo_eventos (fuera
// del blob app_data, para no reescribirlo en cada apertura).
const crypto = require('crypto');
const { AsyncLocalStorage } = require('async_hooks');
const { Pool } = require('pg');
const { SITE_URL } = require('./config');

const als = new AsyncLocalStorage();
const pool = process.env.DATABASE_URL ? new Pool({ connectionString: process.env.DATABASE_URL }) : null;
const SECRETO = process.env.RASTREO_SECRETO || process.env.ADMIN_PASSWORD || 'endulcora';

async function init() {
  if (!pool) return;
  await pool.query(`CREATE TABLE IF NOT EXISTS correo_eventos (
    id SERIAL PRIMARY KEY, campana_id INTEGER, contacto_id INTEGER, tipo TEXT,
    url TEXT, creado_en TIMESTAMPTZ DEFAULT now())`);
  await pool.query('CREATE INDEX IF NOT EXISTS correo_eventos_contacto ON correo_eventos (contacto_id)');
  await pool.query('CREATE INDEX IF NOT EXISTS correo_eventos_campana ON correo_eventos (campana_id)');
}

function firmar(c, k) { return crypto.createHmac('sha256', SECRETO).update(`${c}.${k}`).digest('hex').slice(0, 12); }
function token(c, k) { return `${c}.${k}.${firmar(c, k)}`; }
function leerToken(t) {
  const [c, k, f] = String(t || '').split('.');
  if (!c || !k || !f || firmar(c, k) !== f) return null;
  return { campanaId: Number(c), contactoId: Number(k) };
}

function conContexto(ctx, fn) { return als.run(ctx, fn); }

function marcarHtml(html) {
  const ctx = als.getStore();
  if (!ctx || !html || !ctx.campanaId || !ctx.contactoId) return html;
  const t = token(ctx.campanaId, ctx.contactoId);
  let out = String(html).replace(/href=(["'])(https?:\/\/[^"']+)\1/gi, (m, q, url) => {
    if (/desuscribir|\/baja|unsubscribe/i.test(url)) return m; // la baja no se toca
    const limpio = url.replace(/&amp;/g, '&');
    return `href=${q}${SITE_URL}/c/l/${t}?u=${encodeURIComponent(limpio)}&amp;s=${firmar(t, limpio)}${q}`;
  });
  const pixel = `<img src="${SITE_URL}/c/a/${t}.gif" width="1" height="1" alt="" style="display:block;width:1px;height:1px;border:0">`;
  out = /<\/body>/i.test(out) ? out.replace(/<\/body>/i, `${pixel}</body>`) : out + pixel;
  return out;
}

function registrar(t, tipo, url) {
  const d = leerToken(t);
  if (!d || !pool) return;
  pool.query('INSERT INTO correo_eventos (campana_id, contacto_id, tipo, url) VALUES ($1,$2,$3,$4)', [d.campanaId, d.contactoId, tipo, url ? String(url).slice(0, 500) : null])
    .catch((e) => console.error('[rastreo]', e.message));
}

const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
function rutas(app) {
  app.get('/c/a/:t.gif', (req, res) => {
    registrar(req.params.t, 'abrio');
    res.set({ 'Content-Type': 'image/gif', 'Cache-Control': 'no-store, max-age=0' });
    res.send(GIF);
  });
  app.get('/c/l/:t', (req, res) => {
    const u = String(req.query.u || '');
    // Solo se redirige a http(s); cualquier otra cosa va a la portada.
    const valido = /^https?:\/\//i.test(u) && String(req.query.s || '') === firmar(req.params.t, u);
    const destino = valido ? u : SITE_URL;
    registrar(req.params.t, 'clic', destino);
    res.redirect(302, destino);
  });
}

// Resumen por contacto (para la ficha) y por campaña (para el admin).
async function resumenContacto(contactoId) {
  if (!pool || !contactoId) return null;
  const r = await pool.query(`SELECT campana_id, tipo, count(*)::int n, max(creado_en) ultimo,
    array_remove(array_agg(DISTINCT url), NULL) urls FROM correo_eventos WHERE contacto_id=$1 GROUP BY campana_id, tipo`, [contactoId]);
  return r.rows;
}
async function resumenCampanas() {
  if (!pool) return {};
  const r = await pool.query(`SELECT campana_id, count(DISTINCT contacto_id) FILTER (WHERE tipo='abrio')::int abrieron,
    count(DISTINCT contacto_id) FILTER (WHERE tipo='clic')::int clics FROM correo_eventos GROUP BY campana_id`);
  const o = {};
  r.rows.forEach((x) => { o[x.campana_id] = { abrieron: x.abrieron, clics: x.clics }; });
  return o;
}
// Ids de contactos que abrieron o dieron clic (para filtros de listas).
async function contactosCon(tipo, campanaId) {
  if (!pool) return new Set();
  const p = [tipo]; let w = 'tipo=$1';
  if (campanaId) { p.push(Number(campanaId)); w += ' AND campana_id=$2'; }
  const r = await pool.query(`SELECT DISTINCT contacto_id FROM correo_eventos WHERE ${w}`, p);
  return new Set(r.rows.map((x) => x.contacto_id));
}

module.exports = { init, conContexto, marcarHtml, rutas, resumenContacto, resumenCampanas, contactosCon, leerToken };
