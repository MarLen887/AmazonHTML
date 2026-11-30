/* =====================================================================
   Medición de usabilidad · módulo independiente del prototipo
   Fase 1: registro con alias e inicio de la sesión de medición.
   Fase 2: barra de tareas y detección automática de tareas completadas.
   - Todas las sesiones se guardan en localStorage (se conservan entre
     participantes en el mismo navegador, para exportarlas al final).
   - La sesión activa se guarda en sessionStorage (una por pestaña).
   ===================================================================== */
(() => {
  'use strict';

  const LS_SESIONES = 'amz-med-sesiones';
  const SS_ACTIVA = 'amz-med-activa';
  const SK_PROTO = 'amzproto-v2'; // estado del prototipo (carrito, pedidos, Prime…)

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
        sessionStorage.removeItem(SK_PROTO); // cada participante empieza con carrito y pedidos limpios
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
    if (idx >= TAREAS.length) { s.tareasTerminadas = true; return; }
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
    pintarBarra(s, resultado === 'completada');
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
      </div>`;
    document.body.prepend(barra);

    const skip = barra.querySelector('.med-skip');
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
    const skip = barra.querySelector('.med-skip');
    skip.classList.remove('confirmar');
    skip.textContent = 'No pude, siguiente';
  }

  function pintarBarra(s, flash) {
    if (!barra) crearBarra();
    const n = barra.querySelector('.med-n');
    const t = barra.querySelector('.med-t');
    const skip = barra.querySelector('.med-skip');
    const contenido = () => {
      barra.classList.remove('ok');
      if (s.tareasTerminadas) {
        n.textContent = 'Listo';
        t.textContent = '¡Terminaste todas las tareas! Gracias por participar.';
        skip.hidden = true;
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
      flashT = setTimeout(contenido, 1600);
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

    // Revisa el estado después de cada interacción (cuando el prototipo ya la procesó)
    const programar = () => setTimeout(revisar, 0);
    ['click', 'change', 'submit', 'keyup'].forEach(ev => document.addEventListener(ev, programar, true));
    window.addEventListener('hashchange', programar);
    setInterval(revisar, 1500); // respaldo
  }

  /* ---------- Arranque ---------- */
  // Al recargar, Chrome restaura el scroll usando un elemento de referencia; como la barra
  // desplaza la página hacia abajo, la restauración la dejaría recorrida. El prototipo ya
  // controla el scroll en cada cambio de pantalla, así que se desactiva la restauración.
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  if (!sesionActiva()) mostrarRegistro();
  else iniciarTareas();
})();
