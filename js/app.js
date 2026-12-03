/**
 * app.js — Punto de entrada: navegación entre pantallas, identificación del jugador,
 * selección de modo, animación de introducción y conexión de los módulos.
 */
import { getBackend, loadLocalBank } from './database.js';
import { GameController, renderResults } from './game.js';
import { RankingView } from './ranking.js';
import { loadStats } from './statistics.js';
import { sound } from './sound.js';
import { music } from './music.js';
import { storage } from './storage.js';
import { RULES, countOptions, normalizeCount, isRankedGame } from './scoring.js';
import { recordGame, loadProgress, unlockedBlockHtml, achievementsScreenHtml } from './achievements.js';
import { DuelController } from './duel.js';
import { attachLoupe } from './loupe.js';
import { $, $$, el, escapeHtml, validateName, shuffle, resolveImageUrl, NAME_MAX, MODE_LABELS, DIFFICULTY_LABELS } from './utils.js';

const ROUTES = { home: '', ranking: 'ranking', howto: 'como-jugar', stats: 'estadisticas', credits: 'creditos', name: 'jugar', achievements: 'logros' };
const SCREEN_BY_ROUTE = Object.fromEntries(Object.entries(ROUTES).map(([k, v]) => [v, k]));

const app = {
  screen: null,
  player: storage.lastName(),
  lastGame: null,
  controller: null,
};

/* -------------------- Utilidades de interfaz -------------------- */

function toast(message, type = 'info') {
  const box = $('#toasts');
  const t = el('div', { class: `toast ${type}`, role: type === 'error' ? 'alert' : 'status' }, message);
  box.append(t);
  setTimeout(() => t.classList.add('out'), 3800);
  setTimeout(() => t.remove(), 4400);
}

function show(name, { push = true } = {}) {
  if (app.screen === 'ranking' && name !== 'ranking') ranking.close();
  if (app.screen === 'game' && name !== 'game' && name !== 'results' && app.controller?.state && !app.controller.state.ended) {
    app.controller.state.ended = true;
    app.controller._cleanup();
  }
  if (app.screen === 'duel' && name !== 'duel' && name !== 'duel-results') duel.stop();
  $$('.screen').forEach((s) => {
    const active = s.id === `screen-${name}`;
    s.hidden = !active;
    s.classList.toggle('active', active);
  });
  document.body.dataset.screen = name;
  music.play(name === 'game' || name === 'duel' ? 'suspense' : 'menu');
  app.screen = name;
  if (name !== 'home') intro.stop(); else intro.start();
  window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
  const route = ROUTES[name];
  if (push && route !== undefined && location.hash.replace(/^#\/?/, '') !== route) {
    history.pushState({ screen: name }, '', route ? `#/${route}` : location.pathname + location.search);
  }
  const heading = $(`#screen-${name} h1, #screen-${name} h2`);
  heading?.setAttribute('tabindex', '-1');
  if (name !== 'home' && name !== 'game' && name !== 'duel') heading?.focus({ preventScroll: true });
  // Carga de contenido por pantalla
  if (name === 'ranking') ranking.open(app.rankingOpts || {});
  if (name === 'stats') loadStats(getBackend);
  if (name === 'credits') loadCredits();
  if (name === 'achievements') loadAchievements();
  if (name === 'name') prepareNameScreen();
  app.rankingOpts = null;
}

window.addEventListener('popstate', () => {
  const route = location.hash.replace(/^#\/?/, '');
  const screen = SCREEN_BY_ROUTE[route] || 'home';
  const inGame = app.screen === 'game' && app.controller?.state && !app.controller.state.ended;
  const inDuel = app.screen === 'duel' && duel.active;
  if (inGame || inDuel) {
    if (!confirm(inDuel ? '¿Terminar el duelo? Se pierde el resultado.' : '¿Abandonar la partida? No se guardará el resultado.')) {
      history.pushState({}, '', '#/jugar');
      return;
    }
  }
  show(screen, { push: false });
});

/* -------------------- Animación de introducción -------------------- */

const intro = {
  timer: null,
  images: [],
  i: 0,
  async load() {
    try {
      const { questions } = await loadLocalBank({ checkImages: false });
      // Mezcla imágenes reales y generadas SIN revelar cuál es cuál.
      const real = shuffle(questions.filter((q) => !q.is_ai)).slice(0, 4);
      const ai = shuffle(questions.filter((q) => q.is_ai)).slice(0, 4);
      this.images = shuffle([...real, ...ai]).map((q) => resolveImageUrl(q.file));
    } catch { this.images = []; }
    const stack = $('#intro-stack');
    stack.replaceChildren(...this.images.map((src, k) => el('img', { src, alt: '', class: k === 0 ? 'on' : '', loading: k < 2 ? 'eager' : 'lazy', decoding: 'async' })));
    if (app.screen === 'home') this.start();
  },
  start() {
    if (this.timer || this.images.length < 2) return;
    if (document.body.classList.contains('reduce-motion')) return;
    this.timer = setInterval(() => {
      const imgs = $$('#intro-stack img');
      if (!imgs.length) return;
      imgs[this.i % imgs.length].classList.remove('on');
      this.i += 1;
      imgs[this.i % imgs.length].classList.add('on');
      const label = $('#intro-label');
      label.textContent = this.i % 2 ? '¿IA?' : '¿REAL?';
      label.classList.remove('flip'); void label.offsetWidth; label.classList.add('flip');
    }, 2200);
  },
  stop() { clearInterval(this.timer); this.timer = null; },
};

/* -------------------- Identificación del jugador -------------------- */

function prepareNameScreen() {
  const input = $('#player-name');
  input.value = app.player || storage.lastName() || '';
  $('#name-error').textContent = '';
  input.setAttribute('aria-invalid', 'false');
  $('#name-counter').textContent = `${[...input.value].length}/${NAME_MAX}`;
  setTimeout(() => input.focus(), 60);
}

function bindNameForm() {
  const input = $('#player-name');
  input.maxLength = NAME_MAX;
  input.addEventListener('input', () => {
    $('#name-counter').textContent = `${[...input.value].length}/${NAME_MAX}`;
    if ($('#name-error').textContent) {
      const v = validateName(input.value);
      $('#name-error').textContent = v.ok ? '' : v.error;
      input.setAttribute('aria-invalid', String(!v.ok));
    }
  });
  $('#name-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const v = validateName(input.value);
    if (!v.ok) {
      $('#name-error').textContent = v.error;
      input.setAttribute('aria-invalid', 'true');
      input.focus();
      $('#name-form').classList.remove('shake'); void input.offsetWidth; $('#name-form').classList.add('shake');
      return;
    }
    app.player = v.value;
    storage.setLastName(v.value);
    sound.play('click');
    goToModes(true);
  });
}

function goToModes(isNew) {
  const hello = $('#welcome-title');
  hello.textContent = `¡Hola, ${app.player}!`;
  $('#welcome-sub').textContent = isNew
    ? 'Te damos la bienvenida a REAL OR AI. Elegí cómo querés jugar.'
    : 'Elegí un modo y una dificultad para la próxima partida.';
  show('mode');
}

/* -------------------- Selección de modo y dificultad -------------------- */

function bindModeScreen() {
  const prefs = storage.prefs();
  const diff = $(`input[name="difficulty"][value="${prefs.difficulty}"]`);
  if (diff) diff.checked = true;
  $$('input[name="difficulty"]').forEach((r) => r.addEventListener('change', () => storage.setPref('difficulty', r.value)));
  $('#btn-change-name').addEventListener('click', () => show('name'));
  renderCountOptions();
  // Duelo: se piden los dos nombres (el jugador 1 arranca con el nombre actual)
  const syncDuelSetup = () => {
    const isDuel = $('input[name="mode"]:checked')?.value === 'duel';
    $('#duel-setup').hidden = !isDuel;
    if (isDuel && !$('#duel-p1').value) $('#duel-p1').value = app.player || '';
  };
  $$('input[name="mode"]').forEach((r) => r.addEventListener('change', () => {
    syncDuelSetup();
    syncCountSetup();
    if (r.value === 'duel' && r.checked) setTimeout(() => ($('#duel-p1').value ? $('#duel-p2') : $('#duel-p1')).focus(), 50);
  }));
  syncDuelSetup();
  syncCountSetup();
  $('#mode-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const mode = $('input[name="mode"]:checked')?.value || 'classic';
    const difficulty = $('input[name="difficulty"]:checked')?.value || 'mixed';
    const count = selectedCount();
    if (mode === 'duel') return startDuel(difficulty, count);
    await startGame({ mode, difficulty, count });
  });
  $('#btn-duel-rematch').addEventListener('click', () => runDuel(() => duel.rematch()));
  $('#btn-duel-modes').addEventListener('click', () => goToModes(false));
}

/* -------------------- Cantidad de imágenes (5, 10, 15, 20…) -------------------- */

/** Cantidad elegida en la pantalla de modos. */
function selectedCount() {
  return normalizeCount($('input[name="count"]:checked')?.value);
}

/** Dibuja las opciones de cantidad según las imágenes disponibles en el banco. */
function renderCountOptions(available) {
  const box = $('#count-options');
  if (!box) return; // página desactualizada en caché: no romper la pantalla de modos
  const opts = countOptions(available);
  const current = normalizeCount($('input[name="count"]:checked')?.value ?? storage.prefs().count);
  const pick = opts.includes(current) ? current : opts.includes(RULES.CLASSIC_QUESTIONS) ? RULES.CLASSIC_QUESTIONS : opts[opts.length - 1];
  box.replaceChildren(...opts.map((n) => {
    const input = el('input', { type: 'radio', name: 'count', value: String(n) });
    input.checked = n === pick;
    input.addEventListener('change', () => { storage.setPref('count', n); syncCountSetup(); });
    return el('label', {}, input, el('span', {}, String(n)));
  }));
  syncCountSetup();
}

/** Muestra u oculta el selector (contrarreloj va por tiempo) y explica si la partida suma al ranking. */
function syncCountSetup() {
  const mode = $('input[name="mode"]:checked')?.value || 'classic';
  const count = selectedCount();
  const setup = $('#count-setup');
  if (setup) setup.hidden = mode === 'timeattack';
  $$('[data-rule="n"]').forEach((n) => { n.textContent = count; });
  const ranked = $('#classic-ranked');
  if (ranked) ranked.textContent = isRankedGame('classic', count) ? 'suma al ranking' : 'práctica (no suma al ranking)';
  let note = '';
  if (mode === 'classic') {
    note = isRankedGame(mode, count)
      ? `Las partidas de ${RULES.CLASSIC_QUESTIONS} imágenes suman al ranking.`
      : `Partida de práctica: al ranking solo suman las de ${RULES.CLASSIC_QUESTIONS} imágenes.`;
  }
  const noteEl = $('#count-note');
  if (noteEl) noteEl.textContent = note;
}

/** Valida los dos nombres del duelo y lo arranca. */
function startDuel(difficulty, count) {
  const err = $('#duel-error');
  const inputs = [$('#duel-p1'), $('#duel-p2')];
  const checks = inputs.map((i) => validateName(i.value));
  const bad = checks.findIndex((c) => !c.ok);
  inputs.forEach((i, k) => i.setAttribute('aria-invalid', String(!checks[k].ok)));
  if (bad >= 0) {
    err.textContent = `Jugador ${bad + 1}: ${checks[bad].error}`;
    inputs[bad].focus();
    return;
  }
  if (checks[0].value.toLowerCase() === checks[1].value.toLowerCase()) {
    err.textContent = 'Los dos jugadores necesitan nombres distintos.';
    inputs[1].setAttribute('aria-invalid', 'true');
    inputs[1].focus();
    return;
  }
  err.textContent = '';
  const names = checks.map((c) => c.value);
  return runDuel(() => duel.start({ names, difficulty, count }));
}

async function runDuel(fn) {
  const btns = [$('#btn-start'), $('#btn-duel-rematch')];
  btns.forEach((b) => { b.disabled = true; b.classList.add('loading'); });
  sound.unlock();
  try {
    await fn();
    history.pushState({ screen: 'duel' }, '', '#/jugar');
  } catch (err) {
    toast(err.message || 'No se pudo iniciar el duelo.', 'error');
    if (app.screen === 'duel') show('mode', { push: false });
  } finally {
    btns.forEach((b) => { b.disabled = false; b.classList.remove('loading'); });
  }
}

async function startGame({ mode, difficulty, count }) {
  const btn = $('#btn-start');
  btn.disabled = true;
  btn.classList.add('loading');
  sound.unlock();
  try {
    const backend = await getBackend();
    if (!backend.report?.playable) throw new Error('El banco de imágenes no está completo. Revisá la consola o el panel de administración.');
    if (!app.controller) {
      app.controller = new GameController({
        backend, show: (s) => show(s, { push: s !== 'game' }), toast,
        onFinish: (summary, ctx) => {
          app.lastGame = { mode: ctx.mode, difficulty: ctx.difficulty, count: ctx.count };
          const unlocked = recordGame(storage, summary, ctx);
          ctx.achievementsHtml = unlockedBlockHtml(unlocked, loadProgress(storage, ctx.name));
          renderResults(summary, ctx);
          show('results', { push: false });
          if (unlocked.length) setTimeout(() => sound.play('streak'), 700);
        },
      });
    }
    app.lastGame = { mode, difficulty, count };
    await app.controller.start({ name: app.player, mode, difficulty, count });
    history.pushState({ screen: 'game' }, '', '#/jugar');
  } catch (err) {
    toast(err.message || 'No se pudo iniciar la partida.', 'error');
    if (app.screen === 'game') show('mode', { push: false });
  } finally {
    btn.disabled = false;
    btn.classList.remove('loading');
  }
}

/* -------------------- Créditos -------------------- */

async function loadCredits() {
  const box = $('#credits-body');
  box.innerHTML = '<p class="loading-row"><span class="spinner"></span> Cargando créditos…</p>';
  try {
    const backend = await getBackend();
    const list = await backend.getCredits();
    // Orden alfabético (no se revela qué imagen corresponde a cada clasificación).
    list.sort((a, b) => a.title.localeCompare(b.title, 'es'));
    const link = (u, t) => (u ? `<a href="${escapeHtml(u)}" target="_blank" rel="noopener noreferrer">${escapeHtml(t)}</a>` : escapeHtml(t || '—'));
    box.innerHTML = `<table class="credits-table"><thead><tr><th>Imagen</th><th>Autor / generador</th><th>Fuente</th><th>Licencia</th></tr></thead><tbody>
      ${list.map((c) => `<tr><td>${escapeHtml(c.title)}</td><td>${escapeHtml(c.author || '—')}</td><td>${link(c.source_url, c.source)}</td><td>${link(c.license_url, c.license)}</td></tr>`).join('')}
    </tbody></table>`;
  } catch (e) {
    box.innerHTML = `<p class="error-box">${escapeHtml(e.message)}</p>`;
  }
}

/* -------------------- Logros -------------------- */

function loadAchievements() {
  const box = $('#achievements-body');
  if (!app.player) {
    box.innerHTML = `<div class="card narrow center"><p>Los logros se guardan con tu nombre o apodo.</p>
      <p class="muted">Ingresá tu nombre y jugá una partida para empezar a desbloquearlos.</p>
      <button id="btn-ach-name" class="btn btn-primary" type="button">▶ Ingresar mi nombre</button></div>`;
    $('#btn-ach-name').addEventListener('click', () => show('name'));
    return;
  }
  box.innerHTML = achievementsScreenHtml(app.player, loadProgress(storage, app.player));
}

/* -------------------- Inicialización -------------------- */

const ranking = new RankingView(getBackend);
const duel = new DuelController({ show: (s) => show(s, { push: false }), toast });

function bindGlobal() {
  const unlockAudio = () => { sound.unlock(); music.unlock(); };
  document.addEventListener('pointerdown', unlockAudio, { once: true });
  document.addEventListener('keydown', unlockAudio, { once: true });
  $$('[data-go]').forEach((b) => b.addEventListener('click', (e) => {
    e.preventDefault();
    sound.play('click');
    const target = b.dataset.go;
    if (target === 'play') return app.player ? goToModes(false) : show('name');
    show(target);
  }));
  const st = $('#btn-sound');
  const paint = () => {
    st.setAttribute('aria-pressed', String(sound.enabled));
    st.title = sound.enabled ? 'Desactivar sonido' : 'Activar sonido';
    st.querySelector('.ico').textContent = sound.enabled ? '🔊' : '🔇';
  };
  st.addEventListener('click', () => { sound.toggle(); paint(); sound.play('click'); });
  paint();
  // Animaciones (✨): activadas por defecto, aunque el sistema operativo las tenga apagadas
  const fx = $('#btn-motion');
  const paintMotion = () => {
    const on = storage.prefs().motion !== false;
    document.body.classList.toggle('reduce-motion', !on);
    fx.setAttribute('aria-pressed', String(on));
    fx.title = on ? 'Desactivar animaciones' : 'Activar animaciones';
    fx.classList.toggle('off', !on);
  };
  fx.addEventListener('click', () => { storage.setPref('motion', storage.prefs().motion === false); paintMotion(); });
  paintMotion();

  // Efecto "onda" al tocar botones
  document.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('.btn, .answer-btn, .icon-btn, .mode-card, .tabs button');
    if (!b || b.disabled || document.body.classList.contains('reduce-motion')) return;
    const r = b.getBoundingClientRect();
    const size = Math.max(r.width, r.height) * 1.4;
    const w = el('span', { class: 'ripple' });
    w.style.cssText = `width:${size}px;height:${size}px;left:${e.clientX - r.left - size / 2}px;top:${e.clientY - r.top - size / 2}px`;
    b.append(w);
    setTimeout(() => w.remove(), 650);
  });

  const mb = $('#btn-music');
  const paintMusic = () => {
    mb.setAttribute('aria-pressed', String(music.enabled));
    mb.title = music.enabled ? 'Desactivar música' : 'Activar música';
    mb.classList.toggle('off', !music.enabled);
  };
  mb.addEventListener('click', () => { music.toggle(); paintMusic(); });
  paintMusic();

  $('#btn-play-again').addEventListener('click', () => startGame(app.lastGame || { mode: 'classic', difficulty: 'mixed' }));
  $('#btn-results-ranking').addEventListener('click', () => {
    app.rankingOpts = { mode: app.lastGame?.mode, highlight: app.player };
    show('ranking');
  });
  $('#btn-results-home').addEventListener('click', () => show('home'));
  // Enlace «ver todos» del bloque de logros (se crea dinámicamente en los resultados)
  $('#results-body').addEventListener('click', (e) => {
    if (!e.target.closest('[data-go-achievements]')) return;
    e.preventDefault();
    show('achievements');
  });
  $('#btn-results-modes').addEventListener('click', () => goToModes(false));

  // Textos de reglas tomados de scoring.js (fuente única)
  $$('[data-rule]').forEach((n) => {
    const map = {
      base: RULES.BASE_POINTS, speed: RULES.SPEED_BONUS, s3: RULES.STREAK_BONUSES[3], s5: RULES.STREAK_BONUSES[5],
      time: RULES.CLASSIC_TIME_MS / 1000, ta: RULES.TIMEATTACK_MS / 1000, n: RULES.CLASSIC_QUESTIONS,
    };
    n.textContent = map[n.dataset.rule];
  });
}

async function init() {
  bindGlobal();
  attachLoupe($('#stage'), $('#q-image'));
  attachLoupe($('#duel-stage'), $('#duel-image'));
  bindNameForm();
  bindModeScreen();
  const route = location.hash.replace(/^#\/?/, '');
  const initial = SCREEN_BY_ROUTE[route] && route !== 'jugar' ? SCREEN_BY_ROUTE[route] : 'home';
  history.replaceState({ screen: initial }, '', initial === 'home' ? location.pathname + location.search : `#/${ROUTES[initial]}`);
  show(initial, { push: false });
  intro.load();

  const status = $('#conn-status');
  try {
    const backend = await getBackend();
    const unreachable = backend.fallbackReason === 'unreachable';
    status.className = `pill ${backend.kind === 'online' ? 'online' : 'local'}`;
    status.textContent = backend.kind === 'online' ? '● En línea' : '● Modo local';
    status.title = backend.kind === 'online'
      ? 'Conectado a Supabase: ranking global compartido entre dispositivos.'
      : unreachable
        ? 'El servidor del juego no responde: se juega en modo local y el ranking se guarda solo en este dispositivo.'
        : 'Sin Supabase configurado: el ranking se guarda solo en este dispositivo.';
    if (unreachable) toast('El servidor del juego no responde. Podés jugar igual: el ranking se guarda en este dispositivo.', 'info');
    const r = backend.report;
    $('#bank-status').textContent = `${r.valid} imágenes verificadas (${r.real} reales · ${r.ai} IA)`;
    renderCountOptions(r.valid);
    if (!r.playable) {
      $('#btn-play').disabled = true;
      toast('El banco de imágenes no está completo: el juego queda deshabilitado.', 'error');
    }
  } catch (e) {
    status.className = 'pill error';
    status.textContent = '● Sin conexión';
    $('#btn-play').disabled = true;
    toast(e.message || 'No se pudo cargar el juego.', 'error');
  }
}

init();

// Exposición mínima para pruebas automatizadas (no afecta al juego).
window.__REALORAI__ = { app, getBackend, music, MODE_LABELS, DIFFICULTY_LABELS };
