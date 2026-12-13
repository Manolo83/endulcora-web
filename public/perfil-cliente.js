// Preguntas opcionales para conocer mejor a quien se registra (ficha 360°).
// Se pone en cualquier <form data-perfil-cliente="nombre-del-formulario">.
// data-perfil-sin-cumple: no pregunta cumpleaños (el formulario ya lo pide).
// Al mandar el formulario, se guarda aparte en POST /api/perfil-cliente; si
// falla no estorba el registro.
(function () {
  var ALCALDIAS = ['Álvaro Obregón', 'Azcapotzalco', 'Benito Juárez', 'Coyoacán', 'Cuajimalpa', 'Cuauhtémoc', 'Gustavo A. Madero', 'Iztacalco', 'Iztapalapa', 'Magdalena Contreras', 'Miguel Hidalgo', 'Milpa Alta', 'Tláhuac', 'Tlalpan', 'Venustiano Carranza', 'Xochimilco'];
  var MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

  // Origen: guarda la primera visita con utm/fbclid en este navegador.
  try {
    var qs = new URLSearchParams(location.search);
    var o = {};
    ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'ref'].forEach(function (k) { if (qs.get(k)) o[k] = qs.get(k); });
    if (qs.get('fbclid')) o.fbclid = true;
    if (Object.keys(o).length) { o.landing = location.pathname; localStorage.setItem('endulcora_origen', JSON.stringify(o)); }
  } catch (e) {}

  var css = '.perfil-cli{margin-top:.5rem;border:1px dashed rgba(78,20,84,.25);border-radius:1rem;padding:.75rem 1rem;background:rgba(255,248,240,.6)}'
    + '.perfil-cli summary{cursor:pointer;font-weight:600;color:#4E1454;font-size:.95rem}'
    + '.perfil-cli label{display:block;font-size:.85rem;color:#4E1454;margin:.6rem 0 .25rem}'
    + '.perfil-cli select,.perfil-cli input{width:100%;border:1px solid rgba(78,20,84,.2);border-radius:.75rem;padding:.55rem .75rem;background:#fff;font-size:1rem}'
    + '.perfil-cli .fila{display:flex;gap:.5rem}.perfil-cli .opc{display:flex;flex-wrap:wrap;gap:.4rem}'
    + '.perfil-cli .opc label{margin:0;display:inline-flex;align-items:center;gap:.35rem;border:1px solid rgba(78,20,84,.2);border-radius:999px;padding:.35rem .8rem;background:#fff;cursor:pointer}'
    + '.perfil-cli .opc input{width:auto}.perfil-cli small{color:#7a6a70;display:block;margin-top:.4rem}';
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  function bloque(form, conCumple) {
    var id = 'pc' + Math.random().toString(36).slice(2, 7);
    var dias = '<option value="">Día</option>';
    for (var d = 1; d <= 31; d++) dias += '<option>' + d + '</option>';
    var meses = '<option value="">Mes</option>' + MESES.map(function (m, i) { return '<option value="' + (i + 1) + '">' + m + '</option>'; }).join('');
    var el = document.createElement('details');
    el.className = 'perfil-cli';
    el.innerHTML = '<summary>Cuéntanos un poco de ti (opcional)</summary>'
      + '<label for="' + id + 'a">¿En qué alcaldía o municipio vives?</label>'
      + '<input id="' + id + 'a" data-pc="alcaldia" list="' + id + 'l" autocomplete="address-level2" placeholder="Ej. Coyoacán o Nezahualcóyotl">'
      + '<datalist id="' + id + 'l">' + ALCALDIAS.map(function (a) { return '<option value="' + a + '">'; }).join('') + '</datalist>'
      + '<label>¿Para qué cocinas?</label><div class="opc">'
      + '<label><input type="radio" name="' + id + 'm" value="gusto" data-pc="motivo"> Por gusto</label>'
      + '<label><input type="radio" name="' + id + 'm" value="vender" data-pc="motivo"> Quiero vender</label>'
      + '<label><input type="radio" name="' + id + 'm" value="negocio" data-pc="motivo"> Ya tengo negocio</label></div>'
      + (conCumple ? '<label>Tu cumpleaños</label><div class="fila"><select data-pc="cumpleDia" aria-label="Día">' + dias + '</select><select data-pc="cumpleMes" aria-label="Mes">' + meses + '</select></div>' : '')
      + '<small>Nos ayuda a mandarte talleres y promociones que sí te sirvan.' + '</small>';
    return el;
  }

  function enviar(form) {
    var correoEl = form.querySelector('input[type="email"]');
    var correo = correoEl && correoEl.value.trim();
    if (!correo) return;
    var v = function (k) { var x = form.querySelector('[data-pc="' + k + '"]'); return x ? x.value : ''; };
    var m = form.querySelector('[data-pc="motivo"]:checked');
    var origen = null;
    try { origen = JSON.parse(localStorage.getItem('endulcora_origen') || 'null'); } catch (e) {}
    var datos = { correo: correo, alcaldia: v('alcaldia'), motivo: m ? m.value : '', cumpleDia: v('cumpleDia'), cumpleMes: v('cumpleMes'), origen: origen, formulario: form.getAttribute('data-perfil-cliente') || location.pathname };
    try {
      fetch('/api/perfil-cliente', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(datos), keepalive: true }).catch(function () {});
    } catch (e) {}
  }

  function preparar() {
    document.querySelectorAll('form[data-perfil-cliente]').forEach(function (form) {
      if (form.querySelector('.perfil-cli')) return;
      var el = bloque(form, !form.hasAttribute('data-perfil-sin-cumple'));
      var boton = form.querySelector('button[type="submit"], button:not([type])');
      var antes = boton;
      while (antes && antes.parentElement !== form) antes = antes.parentElement;
      if (antes) form.insertBefore(el, antes); else form.appendChild(el);
      form.addEventListener('submit', function () { if (form.checkValidity()) enviar(form); }, true);
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', preparar); else preparar();
})();
