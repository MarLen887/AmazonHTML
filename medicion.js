/* =====================================================================
   Medición de usabilidad · módulo independiente del prototipo
   Fase 1: registro con alias e inicio de la sesión de medición.
   Fase 2: uso libre (sin instrucciones en pantalla), detección de logros
           en segundo plano y botón «Terminar prueba».
   Fase 3: medición oculta (rutas, clics, errores…), panel del equipo y
           exportación a JSON. El panel se abre escribiendo «medir» en la
           página (fuera de un campo de texto), con Alt+Shift+M o, en
           celular, abriendo el enlace con ?medir (p. ej. …/AmazonHTML/?medir).
   Fase 4: pantalla final con el enlace al cuestionario (Google Forms).
   Envío automático: cada sesión terminada se manda sola a una hoja de
           Google (a través de un formulario oculto). Abrir el enlace con
           ?medir manda todo lo guardado en ese navegador.
   - Todas las sesiones se guardan en localStorage (se conservan entre
     participantes en el mismo navegador, para exportarlas al final).
   - La sesión activa se guarda en sessionStorage (una por pestaña).
   ===================================================================== */
(() => {
  'use strict';

  const LS_SESIONES = 'amz-med-sesiones';
  const SS_ACTIVA = 'amz-med-activa';
  const SK_PROTO = 'amzproto-v2'; // estado del prototipo (carrito, pedidos, Prime…)

  /* ---------- Cuestionario final (Google Forms) ---------- */
  const FORM_URL = 'https://docs.google.com/forms/d/e/1FAIpQLSfBheFNBMDWFUHd1OXFqQCOFwFFRrlpcmCq9roUMRPvaIgPOg/viewform';
  // Campo del alias para dejarlo prellenado, p. ej. 'entry.123456789'.
  // Se obtiene en Forms: ⋮ → «Obtener enlace prellenado». Vacío = el usuario escribe su alias.
  const FORM_CAMPO_ALIAS = 'entry.1692292991';

  /* ---------- Envío automático de métricas (formulario oculto → hoja de Google) ---------- */
  const METRICAS_FORM_ID = '1FAIpQLScbOeLJ2sk16xmaWhu3rM28HIrTiuLkpVojEdwO3L805uiutQ';
  const METRICAS_URL = `https://docs.google.com/forms/d/e/${METRICAS_FORM_ID}/formResponse`;
  const METRICAS_CAMPOS = {
    alias: 'entry.795270609',
    duracion_s: 'entry.541652326',
    logros: 'entry.1231406571',
    clics: 'entry.242518794',
    clics_muertos: 'entry.1004031174',
    cambios_de_pantalla: 'entry.1822296712',
    regresos: 'entry.563144213',
    busquedas: 'entry.116285104',
    errores_formulario: 'entry.1769321161',
    uso_ayuda: 'entry.1987480284',
    terminada_por: 'entry.969222854',
    detalle_json: 'entry.59656097',
  };
  const MAX_DETALLE = 40000; // caracteres; si se pasa, se omiten los eventos crudos
  const MIN_INACTIVA_MS = 30 * 60 * 1000; // sesión sin terminar y sin actividad: se envía igual

  /* ---------- Almacenamiento ---------- */
  const Store = {
    all() {
      try { return JSON.parse(localStorage.getItem(LS_SESIONES) || '[]'); } catch { return []; }
    },
    saveAll(list) {
      try { localStorage.setItem(LS_SESIONES, JSON.stringify(list)); } catch { /* almacenamiento lleno o bloqueado */ }
    },
    get(id) { return this.all().find(s => s.id === id) || null; },
    upsert(sesion) {
      const list = this.all();
      const i = list.findIndex(s => s.id === sesion.id);
      if (i < 0) list.push(sesion); else list[i] = sesion;
      this.saveAll(list);
    },
  };

  const idActiva = () => { try { return sessionStorage.getItem(SS_ACTIVA); } catch { return null; } };
  const sesionActiva = () => { const id = idActiva(); return id ? Store.get(id) : null; };

  function nuevaSesion(alias) {
    const ahora = new Date();
    return {
      id: `${alias}-${ahora.getTime()}`,
      alias,
      inicio: ahora.toISOString(),
      fin: null,
      dispositivo: {
        ancho: window.innerWidth,
        alto: window.innerHeight,
        tactil: window.matchMedia('(pointer: coarse)').matches,
        navegador: navigator.userAgent,
      },
      eventos: [],
    };
  }

  /* ---------- API para las siguientes fases ---------- */
  function registrar(tipo, datos = {}) {
    const s = sesionActiva();
    if (!s || s.fin) return;
    s.eventos.push({ t: Date.now() - Date.parse(s.inicio), tipo, ...datos });
    Store.upsert(s);
  }

  const msDesdeInicio = s => Date.now() - Date.parse(s.inicio);

  window.Medicion = Object.freeze({
    sesion: sesionActiva,
    registrar,
    todas: () => Store.all(),
    exportar: () => construirExport(),
    logros: () => { const s = sesionActiva(); return s ? (s.logros || {}) : {}; },
  });

  /* ---------- Estilos del registro ---------- */
  const css = document.createElement('style');
  css.textContent = `
    #medGate{z-index:200}
    #medGate .modal{max-width:440px}
    #medGate h2{margin:0;font-size:22px}
    #medGate p{margin:0;color:var(--muted)}
    #medGate input{font-size:16px;padding:10px 12px}
    #medGate .med-help{color:var(--muted)}
    #medGate .med-err{color:var(--bad);font-weight:600;min-height:1.2em}
    #medGate input[aria-invalid="true"]{border-color:var(--bad)}
    #medTerminar{position:fixed;left:max(16px,env(safe-area-inset-left,0px));bottom:max(16px,env(safe-area-inset-bottom,0px));z-index:46;background:var(--nav2);color:#fff;border:1px solid var(--nav-muted);border-radius:999px;padding:9px 16px;font-size:13px;font-weight:600;box-shadow:0 4px 14px rgba(0,0,0,.25)}
    #medTerminar:hover{filter:brightness(1.15)}
    #medTerminar.listo{background:var(--cta);color:var(--cta-ink);border-color:var(--cta)}
    body:has(.cmpbar) #medTerminar{bottom:84px}
    #medConfirm{z-index:250}
    #medConfirm .modal{max-width:420px}
    #medConfirm h2{margin:0;font-size:20px}
    #medConfirm p{margin:0;color:var(--muted)}
    #medConfirm .med-acts{display:grid;gap:8px}
    #medFin{z-index:200}
    #medFin .modal{max-width:460px;text-align:center;justify-items:center}
    #medFin h2{margin:0;font-size:24px}
    #medFin p{margin:0;color:var(--muted)}
    #medFin .med-ico{font-size:44px;line-height:1}
    #medFin .med-alias{display:flex;gap:8px;align-items:center;justify-content:center;flex-wrap:wrap;background:var(--soft);border:1px solid var(--line);border-radius:8px;padding:10px 14px;width:100%}
    #medFin .med-alias code{font-size:18px;font-weight:700;color:var(--ink)}
    #medFin a.btn{text-decoration:none;display:block;box-sizing:border-box;text-align:center}
    #medRecup{z-index:250}
    #medRecup .modal{max-width:420px;text-align:center;justify-items:center}
    #medRecup h2{margin:0;font-size:24px}
    #medRecup p{margin:0;color:var(--muted);font-size:16px}
    #medRecup .med-ico{font-size:52px;line-height:1}
    #medPanel{z-index:300}
    #medPanel .modal{max-width:520px}
    #medPanel h2{margin:0;font-size:20px}
    #medPanel .med-lista{margin:0;padding:0;list-style:none;display:grid;gap:4px;max-height:220px;overflow:auto;border:1px solid var(--line);border-radius:8px;padding:8px 12px}
    #medPanel .med-lista li{display:flex;justify-content:space-between;gap:12px}
    #medPanel .med-lista small{color:var(--muted)}
    #medPanel .med-acts{display:grid;gap:8px}
    #medPanel .med-peligro{border-color:var(--bad);color:var(--bad)}
    #medPanel .med-peligro.confirmar{background:var(--bad);color:#fff}
    @media (max-width:600px){
      #medTerminar{bottom:calc(76px + env(safe-area-inset-bottom,0px))}
    }
  `;
  document.head.appendChild(css);

  /* ---------- Pantalla de registro ---------- */
  const ALIAS_OK = /^[\p{L}\p{N}_.-]{2,20}$/u;

  function validar(alias) {
    if (alias.length < 2) return 'Escribe al menos 2 caracteres.';
    if (!ALIAS_OK.test(alias)) return 'Usa solo letras, números, punto, guion o guion bajo (sin espacios).';
    const usado = Store.all().some(s => s.alias.toLowerCase() === alias.toLowerCase());
    if (usado) return 'Ese alias ya se usó en esta computadora. Prueba con otro.';
    return '';
  }

  function mostrarRegistro() {
    const gate = document.createElement('div');
    gate.id = 'medGate';
    gate.className = 'overlay';
    gate.innerHTML = `
      <form class="modal" novalidate role="dialog" aria-modal="true" aria-labelledby="medT">
        <h2 id="medT">¡Bienvenido(a) a la prueba!</h2>
        <p>Vas a usar un prototipo de tienda en línea. No es la página real: no se cobra nada y no se piden datos personales.</p>
        <p>Úsala como si compraras en línea. Cuando termines, toca <strong>«Terminar prueba»</strong> (abajo a la izquierda).</p>
        <div class="field">
          <label for="medAlias"><strong>Escribe un alias para identificarte</strong></label>
          <input id="medAlias" type="text" maxlength="20" autocomplete="off" spellcheck="false"
                 placeholder="Ej. usuario1" aria-describedby="medHelp medErr">
          <small id="medHelp" class="med-help">Puede ser un apodo. Usa el mismo alias en el cuestionario del final.</small>
          <small id="medErr" class="med-err" role="alert"></small>
        </div>
        <button class="btn primary" type="submit">Comenzar</button>
      </form>`;

    // Bloquea la página de fondo mientras se registra
    const fondo = [...document.body.children];
    fondo.forEach(n => { n.inert = true; });
    document.body.appendChild(gate);

    const input = gate.querySelector('#medAlias');
    const err = gate.querySelector('#medErr');
    input.focus();

    input.addEventListener('input', () => {
      err.textContent = '';
      input.removeAttribute('aria-invalid');
    });

    gate.querySelector('form').addEventListener('submit', e => {
      e.preventDefault();
      const alias = input.value.trim();
      const msg = validar(alias);
      if (msg) {
        err.textContent = msg;
        input.setAttribute('aria-invalid', 'true');
        input.focus();
        return;
      }
      const s = nuevaSesion(alias);
      Store.upsert(s);
      try {
        sessionStorage.setItem(SS_ACTIVA, s.id);
        // Cada participante empieza con carrito vacío y sin los pedidos de ejemplo del prototipo:
        // solo verá en «Mis pedidos» lo que él mismo compre.
        sessionStorage.setItem(SK_PROTO, JSON.stringify({ orders: [] }));
      } catch { /* sessionStorage bloqueado */ }
      history.replaceState(null, '', '#inicio');
      location.reload();
    });
  }

  /* =====================================================================
     Fase 2 · Uso libre y logros
     El usuario navega sin instrucciones. En segundo plano se detectan
     «logros» (lo que hizo por su cuenta), en cualquier orden, con el
     momento en que ocurrieron. Cada logro define:
       hecho(st, b)   → true cuando ocurrió
       avance(st, b)  → (opcional) guarda en b pasos previos necesarios
       detalle(st, b) → (opcional) datos extra que se guardan
     `st` es el estado global del prototipo (const S del index.html) y
     `b` la foto del estado al iniciar la sesión.
     ===================================================================== */
  const proto = () => (typeof S !== 'undefined' ? S : null);

  const LOGROS = [
    {
      id: 'agrego_carrito',
      texto: 'Agregó un producto al carrito',
      hecho: st => st.cart.length > 0,
      detalle: st => ({ producto: st.cart[0].pid }),
    },
    {
      id: 'compro',
      texto: 'Completó una compra',
      hecho: (st, b) => st.orders.length > b.pedidos,
      detalle: st => ({ pedido: st.orders[0].id, articulos: st.orders[0].items, total: st.orders[0].total }),
    },
    {
      id: 'cancelo_pedido',
      texto: 'Canceló un pedido',
      hecho: (st, b) => st.orders.some(o => o.cancel && !b.cancelados.includes(o.id)),
    },
    {
      id: 'activo_prime',
      texto: 'Activó la prueba de Prime',
      hecho: st => !!st.prime,
    },
    {
      id: 'cancelo_prime',
      texto: 'Canceló Prime después de activarlo',
      avance: (st, b) => { if (st.prime) b.primeVisto = true; },
      hecho: (st, b) => !!b.primeVisto && !st.prime,
    },
  ];

  function revisar() {
    const s = sesionActiva();
    const st = proto();
    if (!s || s.fin || !st || !s.base) return;
    s.logros = s.logros || {};
    const antes = JSON.stringify(s.base);
    let nuevos = false;
    for (const L of LOGROS) {
      if (s.logros[L.id]) continue;
      if (L.avance) L.avance(st, s.base);
      if (L.hecho(st, s.base)) {
        const t = msDesdeInicio(s);
        s.logros[L.id] = { t, ...(L.detalle ? { detalle: L.detalle(st, s.base) } : {}) };
        s.eventos.push({ t, tipo: 'logro', logro: L.id });
        nuevos = true;
      }
    }
    if (nuevos || JSON.stringify(s.base) !== antes) Store.upsert(s);
  }

  /* ---------- Botón «Terminar prueba» ---------- */
  let btnTerminar;

  function crearBotonTerminar() {
    btnTerminar = document.createElement('button');
    btnTerminar.type = 'button';
    btnTerminar.id = 'medTerminar';
    document.body.appendChild(btnTerminar);
    btnTerminar.addEventListener('click', () => {
      const s = sesionActiva();
      if (s && s.fin) mostrarFinal(s);
      else confirmarTerminar();
    });
  }

  function actualizarBoton(s) {
    if (!btnTerminar) crearBotonTerminar();
    const terminada = !!(s && s.fin);
    btnTerminar.textContent = terminada ? 'Contestar cuestionario' : 'Terminar prueba';
    btnTerminar.classList.toggle('listo', terminada);
  }

  function confirmarTerminar() {
    if (document.getElementById('medConfirm')) return;
    const c = document.createElement('div');
    c.id = 'medConfirm';
    c.className = 'overlay';
    c.innerHTML = `
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="medCT">
        <h2 id="medCT">¿Ya terminaste de usar la página?</h2>
        <p>Si ya terminaste, te pediremos contestar un cuestionario cortito. Si no, puedes seguir navegando.</p>
        <div class="med-acts">
          <button type="button" class="btn primary" data-c="si">Sí, terminar</button>
          <button type="button" class="btn second" data-c="no">Seguir navegando</button>
        </div>
      </div>`;
    document.body.appendChild(c);
    c.querySelector('[data-c="no"]').focus();
    c.addEventListener('click', e => {
      if (e.target === c) { c.remove(); return; }
      const b = e.target.closest('[data-c]');
      if (!b) return;
      c.remove();
      if (b.dataset.c === 'si') terminarSesion('usuario');
    });
  }

  function cerrarSesion(s, por) {
    const t = msDesdeInicio(s);
    s.eventos.push({ t, tipo: 'fin', por });
    s.fin = new Date().toISOString();
    s.fin_ms = t;
    s.terminada_por = por;
    Store.upsert(s);
  }

  function terminarSesion(por) {
    revisar(); // por si el último logro ocurrió justo antes de terminar
    const s = sesionActiva();
    if (!s || s.fin) return;
    cerrarSesion(s, por);
    actualizarBoton(s);
    mostrarFinal(s);
    sincronizar();
  }

  function iniciarSesion() {
    let s = sesionActiva();
    const st = proto();
    if (!s.base && st) {
      s.base = {
        pedidos: st.orders.length,
        cancelados: st.orders.filter(o => o.cancel).map(o => o.id),
        primeVisto: false,
      };
      s.logros = {};
      Store.upsert(s);
      s = sesionActiva();
    }
    actualizarBoton(s);
    if (s.fin) { mostrarFinal(s); return; }

    activarMedicion();
    // Revisa los logros después de cada interacción (cuando el prototipo ya la procesó)
    const programar = () => setTimeout(revisar, 0);
    ['click', 'change', 'submit', 'keyup'].forEach(ev => document.addEventListener(ev, programar, true));
    window.addEventListener('hashchange', programar);
    setInterval(revisar, 1500); // respaldo
  }

  /* =====================================================================
     Fase 4 · Pantalla final y cuestionario
     ===================================================================== */
  function urlFormulario(alias) {
    if (!FORM_CAMPO_ALIAS) return FORM_URL;
    const u = new URL(FORM_URL);
    u.searchParams.set('usp', 'pp_url');
    u.searchParams.set(FORM_CAMPO_ALIAS, alias);
    return u.toString();
  }

  function marcarFormularioAbierto() {
    const s = sesionActiva();
    if (!s || s.formulario_abierto) return;
    s.formulario_abierto = new Date().toISOString();
    Store.upsert(s);
  }

  async function copiar(texto, boton) {
    try {
      await navigator.clipboard.writeText(texto);
    } catch {
      const tmp = document.createElement('textarea');
      tmp.value = texto;
      document.body.appendChild(tmp);
      tmp.select();
      document.execCommand('copy');
      tmp.remove();
    }
    const antes = boton.textContent;
    boton.textContent = '¡Copiado!';
    setTimeout(() => { boton.textContent = antes; }, 1500);
  }

  function mostrarFinal(s) {
    if (document.getElementById('medFin')) return;
    const fin = document.createElement('div');
    fin.id = 'medFin';
    fin.className = 'overlay';
    const prellenado = !!FORM_CAMPO_ALIAS;
    fin.innerHTML = `
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="medFT">
        <div class="med-ico" aria-hidden="true">🎉</div>
        <h2 id="medFT">¡Gracias, ${s.alias}!</h2>
        <p>Terminaste la prueba. Último paso: contesta un cuestionario cortito (10 preguntas, como 1 minuto) sobre cómo te fue.</p>
        <div class="med-alias">
          <span>Tu alias:</span> <code>${s.alias}</code>
          ${prellenado ? '' : '<button type="button" class="btn second sm" data-fin="copiar">Copiar</button>'}
        </div>
        ${prellenado ? '' : '<p><small>En el cuestionario escribe este mismo alias.</small></p>'}
        <a class="btn primary" href="${urlFormulario(s.alias)}" target="_blank" rel="noopener" data-fin="form">Abrir cuestionario</a>
        <button type="button" class="link" data-fin="cerrar">Cerrar</button>
      </div>`;
    document.body.appendChild(fin);
    fin.querySelector('[data-fin="form"]').focus();

    fin.addEventListener('click', e => {
      const b = e.target.closest('[data-fin]');
      if (!b) return;
      if (b.dataset.fin === 'copiar') copiar(s.alias, b);
      else if (b.dataset.fin === 'form') { marcarFormularioAbierto(); fin.remove(); }
      else if (b.dataset.fin === 'cerrar') fin.remove();
    });
  }

  /* =====================================================================
     Fase 3 · Medición oculta
     Solo se registra mientras la sesión no ha terminado. Eventos crudos:
       pantalla {ruta} · clic {objetivo, muerto} · busqueda {texto}
       error_formulario {campos} · ayuda {via} · deshacer · recarga
       logro {logro} · fin {por}
     ===================================================================== */
  const INTERACTIVO = 'a,button,input,select,textarea,label,summary,option,[data-act],' +
    '[role="button"],[role="link"],[role="tab"],[contenteditable="true"],[tabindex]:not([tabindex="-1"])';
  const PROPIO = '#medGate,#medPanel,#medTerminar,#medConfirm,#medFin';

  const rutaActual = () => location.hash.slice(1) || 'inicio';
  const midiendo = () => { const s = sesionActiva(); return !!s && !s.fin; };

  function describir(el) {
    const act = el.closest('[data-act]');
    if (act) return act.dataset.act + (act.dataset.arg ? ':' + act.dataset.arg : '');
    const txt = (el.getAttribute('aria-label') || el.innerText || el.value || '').trim().replace(/\s+/g, ' ').slice(0, 40);
    return el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (txt ? ` "${txt}"` : '');
  }

  function activarMedicion() {
    const yaHabiaPantallas = (sesionActiva().eventos || []).some(e => e.tipo === 'pantalla');
    if (yaHabiaPantallas) registrar('recarga', { ruta: rutaActual() });
    registrar('pantalla', { ruta: rutaActual() });

    window.addEventListener('hashchange', () => {
      if (!midiendo()) return;
      const ruta = rutaActual();
      registrar('pantalla', { ruta });
      if (ruta === 'ayuda') registrar('ayuda', { via: 'centro_ayuda' });
    });

    document.addEventListener('click', e => {
      const el = e.target instanceof Element ? e.target : null;
      if (!el || el.closest(PROPIO) || !midiendo()) return;
      const muerto = !el.closest(INTERACTIVO);
      registrar('clic', { objetivo: describir(el), muerto, ruta: rutaActual() });

      const act = el.closest('[data-act]')?.dataset.act;
      if (act === 'helpQuick') registrar('ayuda', { via: 'ayuda_rapida' });
      if (el.closest('#tAct')) registrar('deshacer', { ruta: rutaActual() });
      if (act === 'stepNext') {
        // El prototipo valida la dirección al dar «Continuar»; si hay errores marca los campos
        setTimeout(() => {
          const campos = [...document.querySelectorAll('#app [aria-invalid="true"]')].map(n => n.id.replace(/^a_/, ''));
          if (campos.length) registrar('error_formulario', { campos });
        }, 0);
      }
    }, true);

    const form = document.getElementById('searchForm');
    if (form) form.addEventListener('submit', () => {
      if (!midiendo()) return;
      const q = document.getElementById('q');
      registrar('busqueda', { texto: q ? q.value.trim() : '' });
    }, true);
  }

  /* ---------- Resumen (se calcula al exportar) ---------- */
  const seg = ms => Math.round(ms / 100) / 10;
  const compactar = arr => arr.filter((x, i) => x !== arr[i - 1]);
  const contarRegresos = ruta => ruta.reduce((n, r, i) => n + (i >= 2 && r === ruta[i - 2] ? 1 : 0), 0);
  const promedio = xs => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);

  function resumirSesion(s) {
    const ev = s.eventos || [];
    const finTotal = s.fin_ms != null ? s.fin_ms : (ev.length ? ev[ev.length - 1].t : 0);
    const pantallasEv = ev.filter(e => e.tipo === 'pantalla');
    const ruta = compactar(pantallasEv.map(e => e.ruta));
    const clics = ev.filter(e => e.tipo === 'clic');
    const cuenta = tipo => ev.filter(e => e.tipo === tipo).length;

    const logros = LOGROS.map(L => {
      const r = (s.logros || {})[L.id];
      if (!r) return { id: L.id, logro: L.texto, logrado: false };
      const rutaAntes = compactar(pantallasEv.filter(e => e.t <= r.t).map(e => e.ruta));
      return {
        id: L.id,
        logro: L.texto,
        logrado: true,
        tiempo_s: seg(r.t),
        clics_antes: clics.filter(c => c.t <= r.t).length,
        cambios_de_pantalla_antes: Math.max(rutaAntes.length - 1, 0),
        ...(r.detalle ? { detalle: r.detalle } : {}),
      };
    });

    const porPantalla = {};
    pantallasEv.forEach((e, i) => {
      const hasta = i + 1 < pantallasEv.length ? pantallasEv[i + 1].t : finTotal;
      porPantalla[e.ruta] = seg((porPantalla[e.ruta] || 0) * 1000 + Math.max(hasta - e.t, 0));
    });

    return {
      alias: s.alias,
      inicio: s.inicio,
      fin: s.fin,
      estado: s.fin ? 'terminada' : 'en_curso',
      terminada_por: s.terminada_por || null,
      abrio_cuestionario: !!s.formulario_abierto,
      duracion_total_s: seg(finTotal),
      dispositivo: s.dispositivo,
      totales: {
        logros: logros.filter(l => l.logrado).length,
        clics: clics.length,
        clics_muertos: clics.filter(c => c.muerto).length,
        cambios_de_pantalla: Math.max(ruta.length - 1, 0),
        pantallas_distintas: new Set(ruta).size,
        regresos: contarRegresos(ruta),
        busquedas: cuenta('busqueda'),
        errores_formulario: cuenta('error_formulario'),
        uso_ayuda: cuenta('ayuda'),
        deshacer: cuenta('deshacer'),
        recargas: cuenta('recarga'),
      },
      logros,
      ruta,
      busquedas: ev.filter(e => e.tipo === 'busqueda').map(e => e.texto),
      tiempo_por_pantalla_s: porPantalla,
      eventos: ev,
    };
  }

  function construirExport() {
    const sesiones = Store.all().map(resumirSesion);
    const prom = k => promedio(sesiones.map(s => s.totales[k]));

    const porLogro = LOGROS.map(L => {
      const ok = sesiones.map(s => s.logros.find(l => l.id === L.id)).filter(l => l && l.logrado);
      return {
        id: L.id,
        logro: L.texto,
        lo_lograron: ok.length,
        porcentaje: sesiones.length ? Math.round((ok.length / sesiones.length) * 100) : null,
        tiempo_promedio_s: promedio(ok.map(l => l.tiempo_s)),
        clics_promedio_antes: promedio(ok.map(l => l.clics_antes)),
      };
    });

    const tiempos = {};
    sesiones.forEach(s => Object.entries(s.tiempo_por_pantalla_s).forEach(([r, v]) => { (tiempos[r] = tiempos[r] || []).push(v); }));
    const porPantalla = Object.fromEntries(
      Object.entries(tiempos)
        .map(([r, vs]) => [r, { participantes: vs.length, tiempo_promedio_s: promedio(vs) }])
        .sort((x, y) => y[1].tiempo_promedio_s - x[1].tiempo_promedio_s)
    );

    return {
      prototipo: 'Amazon México · Prototipo de usabilidad (Grupo 7C)',
      generado: new Date().toISOString(),
      participantes: sesiones.length,
      resumen_general: {
        sesiones_terminadas: sesiones.filter(s => s.estado === 'terminada').length,
        abrieron_cuestionario: sesiones.filter(s => s.abrio_cuestionario).length,
        duracion_promedio_s: promedio(sesiones.map(s => s.duracion_total_s)),
        clics_promedio: prom('clics'),
        clics_muertos_promedio: prom('clics_muertos'),
        cambios_de_pantalla_promedio: prom('cambios_de_pantalla'),
        regresos_promedio: prom('regresos'),
        busquedas_promedio: prom('busquedas'),
        errores_formulario_promedio: prom('errores_formulario'),
        uso_ayuda_promedio: prom('uso_ayuda'),
      },
      resumen_por_logro: porLogro,
      tiempo_promedio_por_pantalla: porPantalla,
      sesiones,
    };
  }

  function archivoJSON() {
    const datos = construirExport();
    const f = new Date();
    const pad = n => String(n).padStart(2, '0');
    const sello = `${f.getFullYear()}-${pad(f.getMonth() + 1)}-${pad(f.getDate())}_${pad(f.getHours())}${pad(f.getMinutes())}`;
    const quien = datos.sesiones.length === 1 ? `_${datos.sesiones[0].alias}` : '';
    const nombre = `metricas_usabilidad${quien}_${sello}.json`;
    return new File([JSON.stringify(datos, null, 2)], nombre, { type: 'application/json' });
  }

  function descargarJSON() {
    const archivo = archivoJSON();
    const url = URL.createObjectURL(archivo);
    const a = document.createElement('a');
    a.href = url;
    a.download = archivo.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // En celular: comparte el archivo directo (WhatsApp, correo, Drive…) si el navegador lo permite
  const puedeCompartir = () => {
    try {
      const prueba = new File(['{}'], 'prueba.json', { type: 'application/json' });
      return !!(navigator.share && navigator.canShare && navigator.canShare({ files: [prueba] }));
    } catch { return false; }
  };

  async function compartirJSON() {
    const archivo = archivoJSON();
    try {
      await navigator.share({ files: [archivo], title: 'Métricas de usabilidad', text: archivo.name });
    } catch (e) {
      if (e && e.name !== 'AbortError') descargarJSON(); // si falla, se descarga normal
    }
  }

  /* ---------- Envío automático a la hoja de Google ---------- */
  // Firma de lo enviado: si la sesión cambia (p. ej. se termina después), se vuelve a enviar.
  // ENVIO_VERSION: al subirla, todo lo marcado como enviado se manda otra vez (p. ej. si el
  // formulario estaba cerrado y Google rechazó los envíos sin que la página pudiera saberlo).
  const ENVIO_VERSION = 2;
  const firmaSesion = s => `v${ENVIO_VERSION}|${(s.eventos || []).length}|${s.fin || ''}`;
  const ultimaActividad = s => Date.parse(s.inicio) + ((s.eventos || []).slice(-1)[0] || { t: 0 }).t;

  function filaMetricas(s) {
    const r = resumirSesion(s);
    const logrados = r.logros.filter(l => l.logrado);
    const detalle = { ...r };
    if (s.tareas) detalle.tareas_version_anterior = s.tareas; // sesiones de la versión con barra de tareas
    let json = JSON.stringify(detalle);
    if (json.length > MAX_DETALLE) { delete detalle.eventos; detalle.eventos_omitidos = true; json = JSON.stringify(detalle); }
    const t = r.totales;
    return {
      alias: r.alias,
      duracion_s: r.duracion_total_s,
      logros: `${logrados.length}/${LOGROS.length}` + (logrados.length ? `: ${logrados.map(l => l.id).join(', ')}` : ''),
      clics: t.clics,
      clics_muertos: t.clics_muertos,
      cambios_de_pantalla: t.cambios_de_pantalla,
      regresos: t.regresos,
      busquedas: t.busquedas,
      errores_formulario: t.errores_formulario,
      uso_ayuda: t.uso_ayuda,
      terminada_por: r.terminada_por || (s.fin ? 'terminada' : 'sin_terminar'),
      detalle_json: json,
    };
  }

  async function enviarSesion(s) {
    const fila = filaMetricas(s);
    const body = new URLSearchParams();
    Object.entries(METRICAS_CAMPOS).forEach(([k, entry]) => body.append(entry, String(fila[k])));
    // Google Forms no permite leer la respuesta (no-cors): si la red responde, se da por enviada.
    await fetch(METRICAS_URL, { method: 'POST', mode: 'no-cors', body, keepalive: body.toString().length < 60000 });
  }

  // Envía las sesiones pendientes de este navegador. `todas` incluye las que no se terminaron.
  async function sincronizar(todas = false, forzar = false) {
    if (METRICAS_FORM_ID === 'PENDIENTE') return { enviadas: 0, fallidas: 0, total: 0 };
    const activa = idActiva();
    const pendientes = Store.all().filter(s => {
      if (!forzar && s.enviado_firma === firmaSesion(s)) return false;
      if (s.fin || todas) return true;
      return s.id !== activa && Date.now() - ultimaActividad(s) > MIN_INACTIVA_MS;
    });
    let enviadas = 0, fallidas = 0;
    for (const s of pendientes) {
      try {
        await enviarSesion(s);
        const actual = Store.get(s.id) || s;
        actual.enviado_firma = firmaSesion(s);
        actual.enviado_en = new Date().toISOString();
        Store.upsert(actual);
        enviadas++;
      } catch {
        fallidas++;
      }
    }
    return { enviadas, fallidas, total: Store.all().length };
  }

  /* ---------- Pantalla de recuperación (?medir), pensada para celular ---------- */
  function pantallaRecuperacion() {
    const v = document.createElement('div');
    v.id = 'medRecup';
    v.className = 'overlay';
    v.innerHTML = `
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="medRT" aria-live="polite">
        <div class="med-ico" aria-hidden="true">⏳</div>
        <h2 id="medRT">Enviando tus datos…</h2>
        <p>Espera unos segundos, no cierres esta página.</p>
      </div>`;
    document.body.appendChild(v);
    const pintar = (ico, titulo, texto, extra = '') => {
      v.querySelector('.modal').innerHTML = `
        <div class="med-ico" aria-hidden="true">${ico}</div>
        <h2 id="medRT">${titulo}</h2>
        <p>${texto}</p>${extra}
        <button type="button" class="link" data-r="equipo">Opciones del equipo</button>`;
    };
    v.addEventListener('click', e => {
      if (e.target.closest('[data-r="equipo"]')) { v.remove(); abrirPanel(true); }
    });

    const hay = Store.all().length;
    if (!hay) {
      pintar('🔍', 'No encontramos tu prueba en este celular',
        'Si la vez pasada abriste el link desde otra app (por ejemplo desde WhatsApp o desde Chrome), ábrelo otra vez desde esa misma app.');
      return;
    }
    sincronizar(true).then(r => {
      if (r.fallidas) {
        pintar('📶', 'No se pudieron enviar', 'Revisa que tengas internet y vuelve a abrir el link.');
      } else {
        pintar('✅', '¡Listo, gracias!', 'Tus datos ya se enviaron. Ya puedes cerrar esta página.');
      }
    });
  }

  /* ---------- Panel del equipo (oculto) ---------- */
  function nuevoParticipante() {
    const s = sesionActiva();
    if (s && !s.fin) {
      revisar();
      cerrarSesion(sesionActiva(), 'equipo');
    }
    try { sessionStorage.removeItem(SS_ACTIVA); sessionStorage.removeItem(SK_PROTO); } catch { /* bloqueado */ }
    const recargar = () => { history.replaceState(null, '', '#inicio'); location.reload(); };
    sincronizar().then(recargar, recargar);
  }

  function cerrarPanel() {
    const p = document.getElementById('medPanel');
    if (p) p.remove();
  }

  function abrirPanel(soloRecuperar = false) {
    if (document.getElementById('medPanel')) return;
    const sesiones = Store.all();
    const activa = idActiva();
    const filas = sesiones.length
      ? sesiones.map(s => {
          const hechos = Object.keys(s.logros || {}).length;
          const estado = `${s.fin ? 'terminada' : 'en curso'} · ${hechos}/${LOGROS.length} logros`;
          return `<li><span>${s.alias}${s.id === activa ? ' <small>(esta pestaña)</small>' : ''}</span><small>${estado}</small></li>`;
        }).join('')
      : '<li><small>No hay sesiones en este navegador. Abre el enlace en el mismo celular y la misma app o navegador donde hiciste la prueba.</small></li>';

    const panel = document.createElement('div');
    panel.id = 'medPanel';
    panel.className = 'overlay';
    panel.innerHTML = `
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="medPT">
        <h2 id="medPT">Panel de medición (solo equipo)</h2>
        <p style="margin:0;color:var(--muted)">Sesiones guardadas en este navegador: <strong>${sesiones.length}</strong></p>
        <ul class="med-lista">${filas}</ul>
        <div class="med-acts">
          ${METRICAS_FORM_ID !== 'PENDIENTE' && sesiones.length ? '<button type="button" class="btn second" data-med="enviar">Enviar a la hoja de Google</button>' : ''}
          ${sesiones.length && puedeCompartir() ? '<button type="button" class="btn primary" data-med="compartir">Compartir JSON (WhatsApp, correo…)</button>' : ''}
          <button type="button" class="btn ${sesiones.length && puedeCompartir() ? 'second' : 'primary'}" data-med="descargar" ${sesiones.length ? '' : 'disabled'}>Descargar JSON</button>
          ${soloRecuperar ? '' : `
          <button type="button" class="btn second" data-med="nuevo">Nuevo participante</button>
          <button type="button" class="btn second med-peligro" data-med="borrar" ${sesiones.length ? '' : 'disabled'}>Borrar todas las sesiones</button>`}
          ${soloRecuperar ? '' : '<button type="button" class="btn second" data-med="cerrar">Cerrar</button>'}
        </div>
      </div>`;
    document.body.appendChild(panel);
    const foco = panel.querySelector('[data-med="cerrar"], [data-med="compartir"], [data-med="descargar"]');
    if (foco) foco.focus();

    let borrarT;
    panel.addEventListener('click', e => {
      if (e.target === panel && !soloRecuperar) return cerrarPanel();
      const b = e.target.closest('[data-med]');
      if (!b) return;
      const accion = b.dataset.med;
      if (accion === 'cerrar') cerrarPanel();
      else if (accion === 'descargar') descargarJSON();
      else if (accion === 'compartir') compartirJSON();
      else if (accion === 'enviar') {
        b.disabled = true;
        b.textContent = 'Enviando…';
        sincronizar(true, true).then(r => { b.textContent = r.fallidas ? 'No se pudo, revisa internet' : `Listo: ${r.enviadas} enviadas`; });
      }
      else if (accion === 'nuevo') nuevoParticipante();
      else if (accion === 'borrar') {
        if (!b.classList.contains('confirmar')) {
          b.classList.add('confirmar');
          b.textContent = '¿Seguro? Se borran todas. Toca otra vez';
          clearTimeout(borrarT);
          borrarT = setTimeout(() => { b.classList.remove('confirmar'); b.textContent = 'Borrar todas las sesiones'; }, 5000);
          return;
        }
        Store.saveAll([]);
        try { sessionStorage.removeItem(SS_ACTIVA); sessionStorage.removeItem(SK_PROTO); } catch { /* bloqueado */ }
        history.replaceState(null, '', '#inicio');
        location.reload();
      }
    });
  }

  function atajoPanel() {
    const PALABRA = 'medir';
    let buffer = '';
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && document.getElementById('medPanel')) { cerrarPanel(); return; }
      if (e.altKey && e.shiftKey && e.code === 'KeyM') { e.preventDefault(); abrirPanel(); return; }
      const t = e.target;
      const escribiendo = t instanceof Element && (t.closest('input,textarea,select,[contenteditable="true"]'));
      if (escribiendo || e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1) return;
      buffer = (buffer + e.key.toLowerCase()).slice(-PALABRA.length);
      if (buffer === PALABRA) { buffer = ''; abrirPanel(); }
    }, true);
  }

  /* ---------- Arranque ---------- */
  atajoPanel();
  if (new URLSearchParams(location.search).has('medir')) {
    // Modo recuperación (pensado para celular): manda solo todo lo guardado en este navegador
    // y muestra «¡Listo!». No pide alias ni mide nada.
    pantallaRecuperacion();
  } else {
    if (!sesionActiva()) mostrarRegistro();
    else iniciarSesion();
    sincronizar(); // manda sesiones terminadas (o abandonadas) que hayan quedado sin enviar
  }
})();
