/* =====================================================================
   Medición de usabilidad · módulo independiente del prototipo
   Fase 1: registro con alias e inicio de la sesión de medición.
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

  window.Medicion = Object.freeze({
    sesion: sesionActiva,
    registrar,
    todas: () => Store.all(),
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

  /* ---------- Arranque ---------- */
  if (!sesionActiva()) mostrarRegistro();
})();
