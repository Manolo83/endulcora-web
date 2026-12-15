const store = require('./store');
const { SITE_URL } = require('./config');

function escaparHtml(t) {
  return String(t || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
// Correo con diseño propio: se reemplazan {nombre}, {baja} y {link_acceso}.
function armarHtmlPersonal(html, contacto, unsubscribeUrl) {
  const nombre = String(contacto.nombre || '').trim().split(/\s+/)[0] || 'Hola';
  const link = linkBotonPersonal(`${SITE_URL}/acceso-anticipado`, contacto);
  return String(html)
    .split('{nombre}').join(escaparHtml(nombre))
    .split('{baja}').join(unsubscribeUrl)
    .split('{link_acceso}').join(link)
    .split('{link_si}').join(linkAsistencia(contacto, 'si'))
    .split('{link_no}').join(linkAsistencia(contacto, 'no'));
}
// {link_si} / {link_no}: botones "¿Asistirás?" de la masterclass vigente
// (respuesta en /api/asistencia-masterclass, queda en el registro).
function linkAsistencia(contacto, va) {
  const correo = String(contacto.email || '').toLowerCase();
  const fechaActual = store.getContent().clasegratis_fecha || '';
  const registro = store.getRegistrosClaseGratis().find((r) => r.fecha === fechaActual && String(r.correo || '').toLowerCase() === correo);
  if (!registro) return `${SITE_URL}/clase-gratis`;
  return `${SITE_URL}/api/asistencia-masterclass?id=${registro.id}&token=${registro.confirmToken}&va=${va}`;
}
async function enviarCorreoHtml({ to, asunto, html, unsubscribeUrl }) {
  const { Resend } = require('resend');
  if (!process.env.RESEND_API_KEY) throw new Error('El envío de correos todavía no está configurado.');
  const client = new Resend(process.env.RESEND_API_KEY);
  const { error } = await client.emails.send({
    from: process.env.RESEND_FROM || 'Endulcora <onboarding@resend.dev>',
    to,
    subject: asunto,
    html: require('./rastreoCorreo').marcarHtml(html),
    headers: { 'List-Unsubscribe': `<${unsubscribeUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
  });
  if (error) throw new Error(error.message || 'Resend rechazó el correo.');
}

// Si el boton de la campana apunta a /acceso-anticipado (sin datos), a cada
// contacto se le pone SU link personal de pago (id + token de su registro a
// la clase gratis vigente). Si no tiene registro, se le manda a /clase-gratis.
function linkBotonPersonal(url, contacto) {
  if (!url || !/\/acceso-anticipado\/?$/i.test(String(url).trim())) return url;
  const correo = String(contacto.email || '').toLowerCase();
  const fechaActual = store.getContent().clasegratis_fecha || '';
  const registros = store.getRegistrosClaseGratis().filter((r) => String(r.correo || '').toLowerCase() === correo);
  const registro = registros.find((r) => r.fecha === fechaActual) || registros[0];
  if (!registro) return `${SITE_URL}/clase-gratis`;
  return require('./accesoAnticipado').linkAcceso(SITE_URL, registro);
}
const { enviarCorreoCampana, enviarCorreoBuenFin } = require('./email');
const promoBuenFin = require('./promoBuenFin');

// Sin ramp-up: por decision del negocio, cada campaña manda a todos sus
// contactos de una sola vez (sin repartir el envio en varios dias). El
// unico limite que queda es la pausa entre cada correo, mas abajo, para no
// saturar la API de Resend.
function limiteAcumuladoDeHoy() {
  return Infinity;
}

// Evita que la misma campaña se procese dos veces al mismo tiempo (ej. el
// chequeo por hora se traslapa con un envio que ya viene corriendo).
const procesandoActualmente = new Set();

// Manda (o retoma) una campaña de correo masivo contacto por contacto,
// guardando de inmediato quien ya quedo procesado
// (store.registrarResultadoCampana) para que, si el servidor se reinicia a
// la mitad, se pueda seguir exactamente donde se quedo en vez de perder el
// resto o repetir correos ya enviados.
async function procesarCampana(campanaId) {
  if (procesandoActualmente.has(campanaId)) return;
  procesandoActualmente.add(campanaId);
  try {
    const campana = store.getCampanaCorreo(campanaId);
    if (!campana || campana.estado === 'terminada' || campana.estado === 'cancelada') return;

    const yaProcesados = new Set([...(campana.enviadosIds || []), ...(campana.fallidosIds || []), ...(campana.omitidosIds || [])]);
    // 'buen-fin' (lanzamiento) o un recordatorio 'buen-fin-tres-dias' /
    // 'buen-fin-ultimo-dia' (ver src/recordatoriosBuenFin.js).
    const esBuenFin = String(campana.plantilla || '').startsWith('buen-fin');
    const variante = campana.plantilla === 'buen-fin' ? 'lanzamiento' : String(campana.plantilla || '').replace(/^buen-fin-/, '');
    // Si la promocion ya cerro (o se apago en /admin) no se manda un correo
    // que lleva a una pagina cerrada.
    if (esBuenFin && !promoBuenFin.promoAbierta()) {
      store.actualizarCampanaCorreo(campanaId, { estado: 'cancelada', terminadaAt: new Date().toISOString(), ultimoError: 'La promoción ya cerró; se detuvo el envío.' });
      return;
    }
    const datosBuenFin = esBuenFin
      ? { ...promoBuenFin.datosCorreo(campana.ebookIds), variante, comprasComunidad: promoBuenFin.resumenVentas().compras }
      : null;
    // Boletin de los lunes (ver src/boletinSemanal.js): los datos de la
    // semana quedaron guardados en la campaña al crearla.
    const esBoletin = campana.plantilla === 'boletin' && !!campana.datosBoletin;
    const mapaContactos = new Map(store.getContactosCampana().map((c) => [c.id, c]));
    const pendientesTotal = (campana.contactoIds || []).filter((id) => !yaProcesados.has(id));

    if (!pendientesTotal.length) {
      store.actualizarCampanaCorreo(campanaId, { estado: 'terminada', terminadaAt: new Date().toISOString() });
      return;
    }

    const limiteHoy = limiteAcumuladoDeHoy(campana.createdAt);
    const disponiblesHoy = Math.max(0, limiteHoy - yaProcesados.size);
    const paraProcesar = pendientesTotal
      .slice(0, disponiblesHoy)
      .map((id) => mapaContactos.get(id))
      .filter(Boolean);

    for (const contacto of paraProcesar) {
      // Se revisa en cada contacto: alguien cancelo a la mitad, o ya compro.
      const actual = store.getCampanaCorreo(campanaId);
      if (!actual || actual.estado === 'cancelada') return;
      if (esBuenFin || esBoletin) {
        const fresco = store.getContactosCampana().find((c) => c.id === contacto.id);
        if (!fresco || fresco.activo === false || (esBuenFin && promoBuenFin.correosQueYaCompraron().has(contacto.email))) {
          store.omitirContactoCampana(campanaId, contacto.id);
          continue;
        }
      }
      let exito = false;
      let errorMsg = '';
      try {
        const unsubscribeUrl = `${SITE_URL}/desuscribir?id=${contacto.id}&token=${contacto.unsubToken}`;
        await require('./rastreoCorreo').conContexto({ campanaId, contactoId: contacto.id }, async () => {
        if (esBoletin) {
          await require('./boletinSemanal').enviarBoletin({ to: contacto.email, nombre: contacto.nombre, unsubscribeUrl, datos: campana.datosBoletin });
        } else if (esBuenFin) {
          await enviarCorreoBuenFin({ to: contacto.email, asunto: campana.asunto, nombre: contacto.nombre, unsubscribeUrl, ...datosBuenFin });
        } else if (campana.plantilla === 'html') {
          await enviarCorreoHtml({
            to: contacto.email,
            asunto: campana.asunto,
            html: armarHtmlPersonal(campana.cuerpoHtml, contacto, unsubscribeUrl),
            unsubscribeUrl,
          });
        } else await enviarCorreoCampana({
          to: contacto.email,
          nombre: contacto.nombre,
          asunto: campana.asunto,
          cuerpoHtml: campana.cuerpoHtml,
          unsubscribeUrl,
          imagenes: campana.imagenes,
          archivos: campana.archivos,
          videoUrl: linkBotonPersonal(campana.videoUrl, contacto),
          botonTexto: campana.botonTexto,
        });
        });
        exito = true;
      } catch (e) {
        exito = false;
        errorMsg = e.message || String(e);
        console.error(`[campanas] Fallo al enviar a ${contacto.email}:`, errorMsg);
      }
      store.registrarResultadoCampana(campanaId, contacto.id, exito, errorMsg);
      // Pausa entre envios para respetar el ritmo de la API de Resend.
      await new Promise((resolve) => setTimeout(resolve, 300));
    }

    const totalProcesadosAhora = yaProcesados.size + paraProcesar.length;
    if (totalProcesadosAhora >= (campana.contactoIds || []).length) {
      store.actualizarCampanaCorreo(campanaId, { estado: 'terminada', terminadaAt: new Date().toISOString() });
    }
    // Si el servidor se reinicia a la mitad del envio, la campaña se queda
    // "enviando": el chequeo periodico (o el proximo arranque del
    // servidor) la retoma sola, sin que haya que hacer nada a mano.
  } finally {
    procesandoActualmente.delete(campanaId);
  }
}

function procesarTodasLasPendientes() {
  const pendientes = store.getCampanasCorreo().filter((c) => c.estado !== 'terminada' && c.estado !== 'cancelada');
  for (const campana of pendientes) {
    if (!Array.isArray(campana.contactoIds) || !campana.contactoIds.length) {
      // Campañas de antes de este cambio no guardaron el contenido ni la
      // lista completa: no se pueden retomar de forma segura (no sabemos a
      // quien exactamente ya se le mando), asi que se marcan como
      // terminadas para no dejarlas "enviando" para siempre.
      store.actualizarCampanaCorreo(campana.id, { estado: 'terminada', terminadaAt: new Date().toISOString() });
      continue;
    }
    procesarCampana(campana.id).catch(() => {});
  }
}

// Al arrancar el servidor (deploy, reinicio, caida a medias) retoma
// cualquier campaña sin terminar, y despues sigue revisando cada hora por
// si alguna esta esperando a que se abra el limite del dia siguiente.
//
// La primera vez que arranca el proceso espera unos minutos antes de
// retomar nada: le da tiempo al administrador de entrar a /admin y
// cancelar una campaña si el reinicio fue justo por eso (ej. se detecto
// que se estaba mandando de mas por error) — sin este margen, el envio
// se reanudaria solo, de inmediato, antes de que le diera tiempo de darle
// "Cancelar".
const ESPERA_INICIAL_MS = 3 * 60 * 1000;
function reanudarCampanasPendientes() {
  setTimeout(procesarTodasLasPendientes, ESPERA_INICIAL_MS);
  setInterval(procesarTodasLasPendientes, 60 * 60 * 1000);
}

module.exports = { procesarCampana, reanudarCampanasPendientes };
