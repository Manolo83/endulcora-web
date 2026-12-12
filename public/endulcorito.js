// Botón flotante de WhatsApp y Endulcorito (asistente) para páginas que no
// son el inicio (el inicio trae los suyos). Se agrega con
// <script src="/endulcorito.js" defer></script>. En modo app también se
// muestran (Manuel, 12 dic 2026), arriba de la barra de la app.
(function(){
  if (document.getElementById('btnAsistenteToggle')) return; // la pagina ya trae los suyos
  var numero = '5575933916';
  var css = document.createElement('style');
  css.textContent = [
    '.endu-flota{position:fixed;z-index:45;bottom:calc(16px + var(--endu-sube,0px));transition:bottom .25s ease}',
    'html.modo-app .endu-flota{bottom:calc(88px + var(--endu-sube,0px))}',
    '#enduWhats{left:16px;width:56px;height:56px;border-radius:50%;background:#25D366;color:#fff;display:grid;place-items:center;box-shadow:0 10px 25px rgba(0,0,0,.25)}',
    '#enduBot{right:16px;width:72px;height:72px;border-radius:50%;background:#4E1454;color:#F5A623;display:grid;place-items:center;box-shadow:0 10px 25px rgba(0,0,0,.25);border:none;padding:0;overflow:hidden}',
    '#enduBot img{width:100%;height:100%;object-fit:cover;border-radius:50%}',
    '#enduPanel{position:fixed;z-index:46;right:16px;bottom:calc(100px + var(--endu-sube,0px));width:min(360px,calc(100vw - 32px));max-height:70vh;display:none;flex-direction:column;overflow:hidden;border-radius:24px;background:#fff;box-shadow:0 20px 50px rgba(27,7,32,.3);font-family:Poppins,sans-serif}',
    'html.modo-app #enduPanel{bottom:calc(172px + var(--endu-sube,0px))}',
    '#enduPanel.abierto{display:flex}',
    '#enduPanel header{background:#4E1454;color:#FBF4E9;padding:14px 18px}',
    '#enduPanel header b{display:block;font-size:15px}#enduPanel header small{opacity:.7;font-size:11px}',
    '#enduMsgs{flex:1;overflow-y:auto;padding:14px;display:flex;flex-direction:column;gap:10px;min-height:200px}',
    '.endu-m{max-width:85%;padding:9px 14px;border-radius:16px;font-size:14px;line-height:1.4}',
    '.endu-m.bot{align-self:flex-start;background:#FBF4E9;color:#1B0720}.endu-m.yo{align-self:flex-end;background:#4E1454;color:#FBF4E9}',
    '#enduForm{display:flex;gap:8px;padding:10px;border-top:1px solid rgba(78,20,84,.1)}',
    '#enduForm input{flex:1;min-width:0;border:1px solid rgba(78,20,84,.2);border-radius:999px;padding:10px 14px;font-size:14px;background:#FBF4E9}',
    '#enduForm button{width:40px;height:40px;border-radius:50%;border:none;background:#F5A623;font-weight:700}'
  ].join('');
  document.head.appendChild(css);

  var wa = document.createElement('a');
  wa.id = 'enduWhats'; wa.className = 'endu-flota'; wa.target = '_blank'; wa.rel = 'noopener';
  wa.setAttribute('aria-label', 'Escríbenos por WhatsApp');
  wa.innerHTML = '<svg viewBox="0 0 24 24" width="28" height="28" fill="currentColor"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18a8 8 0 0 1-4.1-1.1l-.3-.2-3 .8.8-2.9-.2-.3A8 8 0 1 1 12 20zm4.4-6c-.2-.1-1.4-.7-1.6-.8-.2-.1-.4-.1-.5.1l-.7.9c-.1.2-.3.2-.5.1a6.6 6.6 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.2.1-.2 0-.3 0-.4l-.7-1.7c-.2-.5-.4-.4-.5-.4h-.5a.9.9 0 0 0-.6.3 2.7 2.7 0 0 0-.9 2 4.7 4.7 0 0 0 1 2.5 10.8 10.8 0 0 0 4.1 3.6c1.5.7 2.1.7 2.9.6.5-.1 1.4-.6 1.6-1.1.2-.6.2-1 .1-1.1l-.6-.4z"/></svg>';
  var bot = document.createElement('button');
  bot.type = 'button'; bot.id = 'enduBot'; bot.className = 'endu-flota';
  bot.setAttribute('aria-label', 'Abrir a Endulcorito, el asistente de Endulcora');
  bot.innerHTML = '<svg viewBox="0 0 24 24" width="34" height="34" fill="currentColor"><path d="M12 2l1.7 5.1L19 9l-5.3 1.9L12 16l-1.7-5.1L5 9l5.3-1.9L12 2z"/></svg>';
  var panel = document.createElement('div');
  panel.id = 'enduPanel'; panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Endulcorito');
  panel.innerHTML = '<header><b>Endulcorito</b><small>Te ayudo a elegir y resolver dudas</small></header><div id="enduMsgs"></div><form id="enduForm"><input id="enduInput" type="text" maxlength="500" placeholder="Pregunta algo…" autocomplete="off" required><button type="submit" aria-label="Enviar">➜</button></form>';

  function poner(){
    document.body.appendChild(wa); document.body.appendChild(bot); document.body.appendChild(panel);
    wa.href = 'https://wa.me/52' + numero;
    fetch('/api/content').then(function(r){ return r.json(); }).then(function(c){
      var n = String(c.whatsapp_numero || '').replace(/\D/g, '').slice(-10);
      if (n.length === 10) { numero = n; wa.href = 'https://wa.me/52' + n; }
      if (c.asistente_icono) { bot.style.background = '#fff'; bot.innerHTML = '<img src="' + String(c.asistente_icono).replace(/"/g, '') + '" alt="Endulcorito">'; }
    }).catch(function(){});
    // Si la pagina tiene una barra fija abajo (p. ej. la de "Comprar"), los
    // botones suben para no taparla.
    var barra = document.getElementById('barra');
    if (barra) {
      var ajustar = function(){ var h = barra.classList.contains('hidden') ? 0 : barra.offsetHeight; document.documentElement.style.setProperty('--endu-sube', h + 'px'); };
      new MutationObserver(ajustar).observe(barra, { attributes: true, attributeFilter: ['class'] });
      ajustar();
    }
  }

  var historial = [], enviando = false;
  function msg(rol, texto){
    var d = document.createElement('div'); d.className = 'endu-m ' + (rol === 'user' ? 'yo' : 'bot'); d.textContent = texto;
    var c = document.getElementById('enduMsgs'); c.appendChild(d); c.scrollTop = c.scrollHeight; return d;
  }
  bot.addEventListener('click', function(){
    var abierto = panel.classList.toggle('abierto');
    if (abierto && !historial.length && !document.getElementById('enduMsgs').children.length) {
      msg('model', '¡Hola! Soy Endulcorito. Te ayudo a elegir tus eBooks, con dudas del pago o de la descarga. ¿Qué buscas?');
    }
    if (abierto) document.getElementById('enduInput').focus();
  });
  document.addEventListener('submit', function(e){
    if (e.target.id !== 'enduForm') return;
    e.preventDefault();
    if (enviando) return;
    var input = document.getElementById('enduInput'), texto = input.value.trim();
    if (!texto) return;
    input.value = ''; msg('user', texto); historial.push({ role: 'user', text: texto });
    enviando = true;
    var esp = msg('model', 'Escribiendo…');
    fetch('/api/asistente/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ historial: historial }) })
      .then(function(r){ return r.json().then(function(d){ if (!r.ok) throw new Error(d.error); return d; }); })
      .then(function(d){ esp.textContent = d.respuesta; historial.push({ role: 'model', text: d.respuesta }); })
      .catch(function(){ esp.textContent = 'Tuve un problema para responder. Escríbenos por WhatsApp y te ayudamos.'; })
      .then(function(){ enviando = false; });
  });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', poner); else poner();
})();
