/* =====================================================================
   Medición de usabilidad · módulo independiente del prototipo
   Fase 1: registro con alias e inicio de la sesión de medición.
   Fase 2: barra de tareas y detección automática de tareas completadas.
   Fase 3: medición oculta (rutas, clics, errores…), panel del equipo y
           exportación a JSON. El panel se abre escribiendo «medir» en la
           página (fuera de un campo de texto) o con Alt+Shift+M.
   Fase 4: pantalla final con el enlace al cuestionario (Google Forms).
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
    tareaActual: () => { const s = sesionActiva(); return s && TAREAS[s.tareaIdx] ? TAREAS[s.tareaIdx].id : null; },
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
    #medBar{position:sticky;top:0;z-index:45;background:var(--nav2);color:#fff;border-bottom:3px solid var(--cta);transition:background .2s}
    #medBar .med-in{display:flex;gap:12px;align-items:center;padding:8px 0;min-height:46px}
    #medBar .med-n{background:var(--cta);color:var(--cta-ink);font-weight:700;border-radius:999px;padding:3px 10px;font-size:12px;white-space:nowrap}
    #medBar .med-t{margin:0;flex:1;font-weight:600;font-size:15px}
    #medBar .med-skip{background:transparent;border:1px solid var(--nav-muted);color:#fff;border-radius:16px;padding:5px 12px;font-size:12px;white-space:nowrap}
    #medBar .med-skip:hover{background:rgba(255,255,255,.1)}
    #medBar .med-skip.confirmar{background:var(--cta);color:var(--cta-ink);border-color:var(--cta)}
    #medBar.ok{background:#067d62;border-bottom-color:#067d62}
    .buy{top:calc(12px + var(--med-h, 0px))}
    #medBar a.med-skip{text-decoration:none;display:inline-block}
    #medFin{z-index:200}
    #medFin .modal{max-width:460px;text-align:center;justify-items:center}
    #medFin h2{margin:0;font-size:24px}
    #medFin p{margin:0;color:var(--muted)}
    #medFin .med-ico{font-size:44px;line-height:1}
    #medFin .med-alias{display:flex;gap:8px;align-items:center;justify-content:center;flex-wrap:wrap;background:var(--soft);border:1px solid var(--line);border-radius:8px;padding:10px 14px;width:100%}
    #medFin .med-alias code{font-size:18px;font-weight:700;color:var(--ink)}
    #medFin a.btn{text-decoration:none;display:block;box-sizing:border-box;text-align:center}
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
      #medBar .med-in{flex-wrap:wrap;gap:6px 10px}
      #medBar .med-t{flex-basis:100%;order:3;font-size:14px}
      #medBar .med-skip{margin-left:auto}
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
     Fase 2 · Tareas
     Cada tarea define:
       base(st)       → foto del estado del prototipo al empezar la tarea
       avance(st, b)  → (opcional) actualiza la foto con pasos intermedios
       hecha(st, b)   → true cuando la tarea se cumplió
       detalle(st, b) → (opcional) datos extra que se guardan al completarla
     `st` es el estado global del prototipo (const S del index.html).
     ===================================================================== */
  const proto = () => (typeof S !== 'undefined' ? S : null);
  const producto = id => (typeof pid === 'function' ? pid(id) : null);
  const esAudifonoBarato = l => { const p = producto(l.pid); return !!p && p.kind === 'hp' && p.price < 1000; };

  const TAREAS = [
    {
      id: 'T1',
      texto: 'Encuentra unos audífonos inalámbricos de menos de $1,000 y agrégalos al carrito.',
      base: () => ({}),
      hecha: st => st.cart.some(esAudifonoBarato),
      detalle: st => ({ producto: (st.cart.find(esAudifonoBarato) || {}).pid }),
    },
    {
      id: 'T2',
      texto: 'Compra lo que tienes en el carrito y pide que te lo envíen a tu casa.',
      base: st => ({ pedidos: st.orders.length }),
      hecha: (st, b) => st.orders.length > b.pedidos,
      detalle: st => ({ pedido: st.orders[0].id, total: st.orders[0].total }),
    },
    {
      id: 'T3',
      texto: 'Ve a tus pedidos y cancela el pedido que acabas de hacer.',
      base: st => ({
        cancelados: st.orders.filter(o => o.cancel).map(o => o.id),
        objetivo: st.orders[0] ? st.orders[0].id : null,
      }),
      hecha: (st, b) => st.orders.some(o => o.cancel && !b.cancelados.includes(o.id)),
      detalle: (st, b) => {
        const o = st.orders.find(x => x.cancel && !b.cancelados.includes(x.id));
        return { pedido: o.id, pedidoCorrecto: o.id === b.objetivo };
      },
    },
    {
      id: 'T4',
      texto: 'Activa la prueba gratis de Prime y después cancélala.',
      base: () => ({ primeActivado: false }),
      avance: (st, b) => { if (st.prime) b.primeActivado = true; },
      hecha: (st, b) => b.primeActivado && !st.prime,
    },
  ];

  function iniciarTarea(s, idx) {
    const st = proto();
    s.tareaIdx = idx;
    if (idx >= TAREAS.length) {
      s.tareasTerminadas = true;
      s.fin = new Date().toISOString();
      s.fin_ms = msDesdeInicio(s);
      return;
    }
    const T = TAREAS[idx];
    const t = msDesdeInicio(s);
    s.base = T.base(st);
    s.tareas = s.tareas || [];
    s.tareas.push({ id: T.id, inicio_ms: t, fin_ms: null, duracion_ms: null, resultado: null });
    s.eventos.push({ t, tipo: 'tarea_inicio', tarea: T.id });
  }

  function cerrarTarea(s, resultado, detalle) {
    const T = TAREAS[s.tareaIdx];
    const reg = s.tareas[s.tareas.length - 1];
    const t = msDesdeInicio(s);
    reg.fin_ms = t;
    reg.duracion_ms = t - reg.inicio_ms;
    reg.resultado = resultado;
    if (detalle) reg.detalle = detalle;
    s.eventos.push({ t, tipo: 'tarea_fin', tarea: T.id, resultado });
    iniciarTarea(s, s.tareaIdx + 1);
    Store.upsert(s);
    const completada = resultado === 'completada';
    pintarBarra(s, completada);
    // Si se completó, la pantalla final aparece después del mensaje verde (ver pintarBarra)
    if (s.tareasTerminadas && !completada) mostrarFinal(s);
  }

  function revisar() {
    const s = sesionActiva();
    const st = proto();
    if (!s || s.fin || !st || s.tareasTerminadas || !TAREAS[s.tareaIdx]) return;
    const T = TAREAS[s.tareaIdx];
    const antes = JSON.stringify(s.base);
    if (T.avance) T.avance(st, s.base);
    if (T.hecha(st, s.base)) {
      cerrarTarea(s, 'completada', T.detalle ? T.detalle(st, s.base) : null);
    } else if (JSON.stringify(s.base) !== antes) {
      Store.upsert(s);
    }
  }

  /* ---------- Barra de tarea ---------- */
  let barra, flashT, skipT;

  function crearBarra() {
    barra = document.createElement('div');
    barra.id = 'medBar';
    barra.className = 'bleed';
    barra.setAttribute('role', 'region');
    barra.setAttribute('aria-label', 'Tarea de la prueba');
    barra.innerHTML = `
      <div class="wrap med-in">
        <span class="med-n"></span>
        <p class="med-t" aria-live="polite"></p>
        <button type="button" class="med-skip">No pude, siguiente</button>
        <a class="med-skip med-form" target="_blank" rel="noopener" hidden>Contestar cuestionario</a>
      </div>`;
    document.body.prepend(barra);

    barra.querySelector('.med-form').addEventListener('click', marcarFormularioAbierto);

    const skip = barra.querySelector('button.med-skip');
    skip.addEventListener('click', () => {
      if (!skip.classList.contains('confirmar')) {
        skip.classList.add('confirmar');
        skip.textContent = '¿Seguro? Toca otra vez';
        clearTimeout(skipT);
        skipT = setTimeout(restaurarSkip, 4000);
        return;
      }
      restaurarSkip();
      const s = sesionActiva();
      if (s && TAREAS[s.tareaIdx] && !s.tareasTerminadas) cerrarTarea(s, 'abandonada');
    });

    const medir = () => document.documentElement.style.setProperty('--med-h', barra.offsetHeight + 'px');
    new ResizeObserver(medir).observe(barra);
    medir();
  }

  function restaurarSkip() {
    clearTimeout(skipT);
    const skip = barra.querySelector('button.med-skip');
    skip.classList.remove('confirmar');
    skip.textContent = 'No pude, siguiente';
  }

  function pintarBarra(s, flash) {
    if (!barra) crearBarra();
    const n = barra.querySelector('.med-n');
    const t = barra.querySelector('.med-t');
    const skip = barra.querySelector('button.med-skip');
    const form = barra.querySelector('.med-form');
    const contenido = () => {
      barra.classList.remove('ok');
      form.hidden = true;
      if (s.tareasTerminadas) {
        n.textContent = 'Listo';
        t.textContent = '¡Terminaste todas las tareas! Falta un último paso: el cuestionario.';
        skip.hidden = true;
        form.href = urlFormulario(s.alias);
        form.hidden = false;
      } else {
        n.textContent = `Tarea ${s.tareaIdx + 1} de ${TAREAS.length}`;
        t.textContent = TAREAS[s.tareaIdx].texto;
        skip.hidden = false;
      }
    };
    clearTimeout(flashT);
    if (flash) {
      barra.classList.add('ok');
      n.textContent = '✓';
      t.textContent = '¡Tarea completada!';
      skip.hidden = true;
      flashT = setTimeout(() => {
        contenido();
        if (s.tareasTerminadas) mostrarFinal(s);
      }, 1600);
    } else {
      contenido();
    }
  }

  function iniciarTareas() {
    const s = sesionActiva();
    if (s.tareaIdx === undefined) {
      iniciarTarea(s, 0);
      Store.upsert(s);
    }
    pintarBarra(s, false);
    if (!s.fin) activarMedicion();
    if (s.tareasTerminadas) mostrarFinal(s);

    // Revisa el estado después de cada interacción (cuando el prototipo ya la procesó)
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
     Solo se registra mientras hay tareas en curso. Eventos crudos:
       pantalla {ruta} · clic {objetivo, muerto} · busqueda {texto}
       error_formulario {campos} · ayuda {via} · deshacer · recarga
     ===================================================================== */
  const INTERACTIVO = 'a,button,input,select,textarea,label,summary,option,[data-act],' +
    '[role="button"],[role="link"],[role="tab"],[contenteditable="true"],[tabindex]:not([tabindex="-1"])';
  const PROPIO = '#medBar,#medGate,#medPanel';

  const rutaActual = () => location.hash.slice(1) || 'inicio';
  const midiendo = () => { const s = sesionActiva(); return !!s && !s.fin && !s.tareasTerminadas; };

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

    const tareas = (s.tareas || []).map(tr => {
      const fin = tr.fin_ms != null ? tr.fin_ms : finTotal;
      const dentro = ev.filter(e => e.t >= tr.inicio_ms && e.t < fin);
      const previa = [...pantallasEv].reverse().find(e => e.t <= tr.inicio_ms);
      const ruta = compactar([...(previa ? [previa.ruta] : []), ...dentro.filter(e => e.tipo === 'pantalla').map(e => e.ruta)]);
      const clics = dentro.filter(e => e.tipo === 'clic');
      const def = TAREAS.find(T => T.id === tr.id);
      return {
        id: tr.id,
        tarea: def ? def.texto : '',
        resultado: tr.resultado || 'sin_terminar',
        tiempo_s: seg(fin - tr.inicio_ms),
        clics: clics.length,
        clics_muertos: clics.filter(c => c.muerto).length,
        pantallas_visitadas: Math.max(ruta.length - 1, 0),
        regresos: contarRegresos(ruta),
        ruta,
        busquedas: dentro.filter(e => e.tipo === 'busqueda').map(e => e.texto),
        errores_formulario: dentro.filter(e => e.tipo === 'error_formulario').length,
        uso_ayuda: dentro.filter(e => e.tipo === 'ayuda').length,
        deshacer: dentro.filter(e => e.tipo === 'deshacer').length,
        ...(tr.detalle ? { detalle: tr.detalle } : {}),
      };
    });

    const porPantalla = {};
    pantallasEv.forEach((e, i) => {
      const hasta = i + 1 < pantallasEv.length ? pantallasEv[i + 1].t : finTotal;
      porPantalla[e.ruta] = seg((porPantalla[e.ruta] || 0) * 1000 + Math.max(hasta - e.t, 0));
    });

    const suma = k => tareas.reduce((n, t) => n + t[k], 0);
    return {
      alias: s.alias,
      inicio: s.inicio,
      fin: s.fin,
      estado: s.fin ? 'terminada' : 'en_curso',
      abrio_cuestionario: !!s.formulario_abierto,
      duracion_total_s: seg(finTotal),
      dispositivo: s.dispositivo,
      totales: {
        tareas_completadas: tareas.filter(t => t.resultado === 'completada').length,
        tareas_abandonadas: tareas.filter(t => t.resultado === 'abandonada').length,
        clics: suma('clics'),
        clics_muertos: suma('clics_muertos'),
        regresos: suma('regresos'),
        errores_formulario: suma('errores_formulario'),
        uso_ayuda: suma('uso_ayuda'),
        busquedas: tareas.reduce((n, t) => n + t.busquedas.length, 0),
      },
      tareas,
      tiempo_por_pantalla_s: porPantalla,
      eventos: ev,
    };
  }

  function construirExport() {
    const sesiones = Store.all().map(resumirSesion);
    const porTarea = TAREAS.map(T => {
      const rs = sesiones.map(s => s.tareas.find(t => t.id === T.id)).filter(Boolean);
      const ok = rs.filter(t => t.resultado === 'completada');
      return {
        id: T.id,
        tarea: T.texto,
        intentos: rs.length,
        completadas: ok.length,
        abandonadas: rs.filter(t => t.resultado === 'abandonada').length,
        tasa_exito_pct: rs.length ? Math.round((ok.length / rs.length) * 100) : null,
        tiempo_promedio_s: promedio(ok.map(t => t.tiempo_s)),
        clics_promedio: promedio(rs.map(t => t.clics)),
        regresos_promedio: promedio(rs.map(t => t.regresos)),
        clics_muertos_total: rs.reduce((n, t) => n + t.clics_muertos, 0),
        errores_formulario_total: rs.reduce((n, t) => n + t.errores_formulario, 0),
        uso_ayuda_total: rs.reduce((n, t) => n + t.uso_ayuda, 0),
      };
    });
    return {
      prototipo: 'Amazon México · Prototipo de usabilidad (Grupo 7C)',
      generado: new Date().toISOString(),
      participantes: sesiones.length,
      resumen_por_tarea: porTarea,
      sesiones,
    };
  }

  function descargarJSON() {
    const datos = construirExport();
    const blob = new Blob([JSON.stringify(datos, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const f = new Date();
    const pad = n => String(n).padStart(2, '0');
    a.href = url;
    a.download = `metricas_usabilidad_${f.getFullYear()}-${pad(f.getMonth() + 1)}-${pad(f.getDate())}_${pad(f.getHours())}${pad(f.getMinutes())}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /* ---------- Panel del equipo (oculto) ---------- */
  function nuevoParticipante() {
    const s = sesionActiva();
    if (s && !s.fin) {
      const t = msDesdeInicio(s);
      const abierta = (s.tareas || []).find(tr => tr.fin_ms == null);
      if (abierta) { abierta.fin_ms = t; abierta.duracion_ms = t - abierta.inicio_ms; abierta.resultado = 'sin_terminar'; }
      s.eventos.push({ t, tipo: 'sesion_cerrada_por_equipo' });
      s.fin = new Date().toISOString();
      s.fin_ms = t;
      Store.upsert(s);
    }
    try { sessionStorage.removeItem(SS_ACTIVA); sessionStorage.removeItem(SK_PROTO); } catch { /* bloqueado */ }
    history.replaceState(null, '', '#inicio');
    location.reload();
  }

  function cerrarPanel() {
    const p = document.getElementById('medPanel');
    if (p) p.remove();
  }

  function abrirPanel() {
    if (document.getElementById('medPanel')) return;
    const sesiones = Store.all();
    const activa = idActiva();
    const filas = sesiones.length
      ? sesiones.map(s => {
          const hechas = (s.tareas || []).filter(t => t.resultado === 'completada').length;
          const estado = s.fin ? `${hechas}/${TAREAS.length} completadas` : 'en curso';
          return `<li><span>${s.alias}${s.id === activa ? ' <small>(esta pestaña)</small>' : ''}</span><small>${estado}</small></li>`;
        }).join('')
      : '<li><small>Aún no hay sesiones guardadas.</small></li>';

    const panel = document.createElement('div');
    panel.id = 'medPanel';
    panel.className = 'overlay';
    panel.innerHTML = `
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="medPT">
        <h2 id="medPT">Panel de medición (solo equipo)</h2>
        <p style="margin:0;color:var(--muted)">Sesiones guardadas en este navegador: <strong>${sesiones.length}</strong></p>
        <ul class="med-lista">${filas}</ul>
        <div class="med-acts">
          <button type="button" class="btn primary" data-med="descargar" ${sesiones.length ? '' : 'disabled'}>Descargar JSON</button>
          <button type="button" class="btn second" data-med="nuevo">Nuevo participante</button>
          <button type="button" class="btn second med-peligro" data-med="borrar" ${sesiones.length ? '' : 'disabled'}>Borrar todas las sesiones</button>
          <button type="button" class="btn second" data-med="cerrar">Cerrar</button>
        </div>
      </div>`;
    document.body.appendChild(panel);
    panel.querySelector('[data-med="cerrar"]').focus();

    let borrarT;
    panel.addEventListener('click', e => {
      if (e.target === panel) return cerrarPanel();
      const b = e.target.closest('[data-med]');
      if (!b) return;
      const accion = b.dataset.med;
      if (accion === 'cerrar') cerrarPanel();
      else if (accion === 'descargar') descargarJSON();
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
  // Al recargar, Chrome restaura el scroll usando un elemento de referencia; como la barra
  // desplaza la página hacia abajo, la restauración la dejaría recorrida. El prototipo ya
  // controla el scroll en cada cambio de pantalla, así que se desactiva la restauración.
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  atajoPanel();
  if (!sesionActiva()) mostrarRegistro();
  else iniciarTareas();
})();
