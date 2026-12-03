/**
 * duel.js — Modo Duelo cara a cara: dos jugadores, una pantalla.
 *
 * Funciona siempre en el dispositivo (banco local data/questions.json), sin servidor y sin
 * ranking. Jugador 1 responde con A (REAL) / S (IA); jugador 2 con K (REAL) / L (IA).
 * En pantallas táctiles cada jugador tiene su par de botones a su lado.
 * Reglas y puntaje en duel-rules.js.
 */
import { loadLocalBank } from './database.js';
import { selectQuestions } from './selection.js';
import { storage } from './storage.js';
import { Countdown } from './timer.js';
import { sound } from './sound.js';
import { music } from './music.js';
import { confetti, floatText, pulse } from './effects.js';
import { $, $$, escapeHtml, preloadImage, resolveImageUrl, formatSeconds, CATEGORY_LABELS, DIFFICULTY_LABELS } from './utils.js';
import { DUEL_RULES, DUEL_KEYS, scoreRound, addPoints, duelSummary } from './duel-rules.js';

const RING_C = 2 * Math.PI * 26;

export class DuelController {
  /**
   * @param {object} deps
   * @param {(screen:string)=>void} deps.show
   * @param {(msg:string, type?:string)=>void} deps.toast
   */
  constructor({ show, toast }) {
    this.show = show;
    this.toast = toast;
    this.state = null;
    this.last = null; // { names, difficulty } para la revancha
    this._bind();
  }

  get active() { return Boolean(this.state && this.state.phase !== 'ended'); }

  _bind() {
    $$('.duel-pad button[data-p]').forEach((b) => b.addEventListener('click', () => this.press(Number(b.dataset.p), b.dataset.c)));
    $('#btn-duel-next').addEventListener('click', () => this.next());
    $('#btn-duel-quit').addEventListener('click', () => this.quit());
    document.addEventListener('keydown', (e) => {
      const st = this.state;
      if (!st || e.target?.closest?.('input, textarea, select') || e.repeat) return;
      const k = e.key.toLowerCase();
      if (st.phase === 'question' && DUEL_KEYS[k]) {
        e.preventDefault();
        const [p, c] = DUEL_KEYS[k];
        this.press(p, c);
      } else if (st.phase === 'reveal' && (k === 'enter' || k === ' ')) {
        e.preventDefault();
        this.next();
      }
    });
  }

  /* -------------------- Inicio -------------------- */

  async start({ names, difficulty, count = DUEL_RULES.QUESTIONS }) {
    this.stop();
    const { questions } = await loadLocalBank();
    const bank = questions.filter((q) => q.active);
    const list = selectQuestions(bank, { count, difficulty, recent: storage.recentQuestions() });
    if (list.length < 2) throw new Error('No hay suficientes imágenes disponibles para el duelo.');
    this.last = { names, difficulty, count };
    this.state = { names, difficulty, list, index: -1, scores: [0, 0], rounds: [], answers: [null, null], phase: 'loading', t0: 0 };
    names.forEach((n, i) => {
      $(`#duel-p${i + 1}-name`).textContent = n;
      $(`#duel-pad-${i + 1}-name`).textContent = n;
      const sc = $(`#duel-p${i + 1}-score`); sc.textContent = '0';
    });
    $('#duel-difficulty').textContent = DIFFICULTY_LABELS[difficulty] || '';
    document.body.dataset.mode = 'duel';
    this.show('duel');
    await this._nextRound();
  }

  /* -------------------- Rondas -------------------- */

  async _nextRound() {
    const st = this.state;
    if (!st) return;
    st.index += 1;
    if (st.index >= st.list.length) return this._finish();
    st.phase = 'loading';
    st.answers = [null, null];
    this._resetPads();
    $('#duel-reveal').hidden = true;
    $('#duel-pads').hidden = false;
    const stage = $('#duel-stage');
    stage.classList.remove('is-correct', 'is-wrong', 'is-timeout');
    stage.classList.add('is-loading');
    $('#duel-round').textContent = `${st.index + 1}/${st.list.length}`;
    this._paintTimer(DUEL_RULES.TIME_MS, 1);

    const q = st.list[st.index];
    const url = resolveImageUrl(q.image_url);
    const ok = await preloadImage(url);
    if (st !== this.state) return;
    if (!ok) {
      this.toast('Una imagen no cargó: se pasa a la siguiente.', 'error');
      st.list.splice(st.index, 1);
      st.index -= 1;
      return this._nextRound();
    }
    const img = $('#duel-image');
    img.src = url;
    img.alt = `Imagen ${st.index + 1}: ¿fotografía real o generada por inteligencia artificial?`;
    stage.classList.remove('is-loading');
    pulse(stage, 'enter');
    $('#duel-meta').textContent = CATEGORY_LABELS[q.category] || q.category;
    const nextQ = st.list[st.index + 1];
    if (nextQ) preloadImage(resolveImageUrl(nextQ.image_url));

    st.phase = 'question';
    st.t0 = performance.now();
    this._setPadsEnabled(true);
    this.timer = new Countdown(DUEL_RULES.TIME_MS, {
      onTick: (rem, f) => this._paintTimer(rem, f),
      onSecond: (s) => { if (s <= 5 && s > 0) sound.play(s <= 3 ? 'tickUrgent' : 'tick'); },
      onExpire: () => this._reveal(),
    }).start();
  }

  /** Un jugador responde. Su elección queda oculta hasta la revelación. */
  press(p, choice) {
    const st = this.state;
    if (!st || st.phase !== 'question' || st.answers[p] || !['real', 'ai'].includes(choice)) return;
    st.answers[p] = { choice, ms: Math.round(performance.now() - st.t0) };
    sound.play('click');
    const pad = $(`#duel-pad-${p + 1}`);
    pad.classList.add('locked');
    pad.querySelectorAll('button').forEach((b) => { b.disabled = true; });
    const lock = $(`#duel-p${p + 1}-lock`);
    lock.textContent = '✔ Listo';
    lock.classList.add('on');
    pulse(pad, 'bump');
    if (st.answers.every(Boolean)) this._reveal();
  }

  _reveal() {
    const st = this.state;
    if (!st || st.phase !== 'question') return;
    st.phase = 'reveal';
    this.timer?.stop();
    this._setPadsEnabled(false);
    const q = st.list[st.index];
    const results = scoreRound(st.answers, q.is_ai);
    const deltas = results.map((r, i) => {
      const before = st.scores[i];
      st.scores[i] = addPoints(before, r.points);
      return st.scores[i] - before;
    });
    st.rounds.push({ q, results });

    const anyRight = results.some((r) => r.correct === true);
    const anyAnswer = results.some((r) => r.correct != null);
    $('#duel-stage').classList.add(anyRight ? 'is-correct' : anyAnswer ? 'is-wrong' : 'is-timeout');
    sound.play(anyRight ? 'correct' : anyAnswer ? 'wrong' : 'timeout');
    results.forEach((r, i) => {
      $(`#duel-p${i + 1}-score`).textContent = st.scores[i].toLocaleString('es-AR');
      if (deltas[i]) floatText($(`#duel-p${i + 1}-score`), `${deltas[i] > 0 ? '+' : ''}${deltas[i]}`, deltas[i] > 0 ? 'good' : '');
    });

    const row = (r, i) => {
      const name = escapeHtml(st.names[i]);
      const delta = deltas[i] > 0 ? `+${deltas[i]}` : String(deltas[i]);
      if (r.correct == null) return `<li class="warn"><span class="dr-name">${name}</span><span class="dr-res">Sin responder</span><span class="dr-pts">0</span></li>`;
      const said = r.choice === 'ai' ? 'IA' : 'REAL';
      return `<li class="${r.correct ? 'good' : 'bad'}">
          <span class="dr-name">${name}</span>
          <span class="dr-res">${r.correct ? '✔ Acertó' : '✖ Falló'} · dijo ${said} en ${formatSeconds(r.ms)}${r.first ? ' · <b class="dr-first">⚡ ¡Primero!</b>' : ''}</span>
          <span class="dr-pts">${delta}</span>
        </li>`;
    };
    const clue = (q.features && q.features[0]) || q.explanation || '';
    $('#duel-reveal-body').innerHTML = `
      <div class="dr-verdict">
        <span class="stamp ${q.is_ai ? 'stamp-ai' : 'stamp-real'}">${q.is_ai ? 'GENERADA POR IA' : 'FOTOGRAFÍA REAL'}</span>
        <h3>${escapeHtml(q.title)}</h3>
      </div>
      <ul class="dr-rows">${results.map(row).join('')}</ul>
      <p class="dr-clue"><strong>${q.is_ai ? 'La pista:' : 'Por qué es real:'}</strong> ${escapeHtml(clue)}</p>`;
    $('#duel-pads').hidden = true;
    $('#duel-reveal').hidden = false;
    this._startAutoNext();
  }

  _startAutoNext() {
    this._stopAutoNext();
    const btn = $('#btn-duel-next');
    const isLast = this.state.index >= this.state.list.length - 1;
    const label = isLast ? 'VER RESULTADO' : 'SIGUIENTE';
    let left = Math.round(DUEL_RULES.REVEAL_MS / 1000);
    const paint = () => { btn.textContent = `${label} (${left}) ›`; };
    paint();
    this._autoTick = setInterval(() => { left = Math.max(0, left - 1); paint(); }, 1000);
    this._autoTimer = setTimeout(() => this.next(), DUEL_RULES.REVEAL_MS);
    setTimeout(() => btn.focus({ preventScroll: true }), 50);
  }

  _stopAutoNext() {
    clearTimeout(this._autoTimer); clearInterval(this._autoTick);
    this._autoTimer = this._autoTick = null;
  }

  next() {
    if (!this.state || this.state.phase !== 'reveal') return;
    this._stopAutoNext();
    sound.play('click');
    this._nextRound();
  }

  /* -------------------- Final -------------------- */

  _finish() {
    const st = this.state;
    st.phase = 'ended';
    this.timer?.stop();
    this._stopAutoNext();
    storage.pushRecentQuestions(st.rounds.map((r) => r.q.id));
    const summary = duelSummary(st.names, st.rounds, st.scores);
    renderDuelResults(summary, st);
    this.show('duel-results');
    sound.play('finish');
    setTimeout(() => confetti(summary.winner == null ? 0.6 : 1.2), 250);
  }

  rematch() {
    if (this.last) return this.start(this.last);
    return null;
  }

  quit() {
    if (!this.active) return;
    if (!confirm('¿Terminar el duelo? Se pierde el resultado.')) return;
    this.stop();
    this.show('home');
  }

  /** Detiene todo sin preguntar (al salir de la pantalla). */
  stop() {
    this.timer?.stop();
    this._stopAutoNext();
    this.state = null;
    music.setIntensity(0);
  }

  /* -------------------- UI -------------------- */

  _resetPads() {
    for (const i of [1, 2]) {
      const pad = $(`#duel-pad-${i}`);
      pad.classList.remove('locked');
      const lock = $(`#duel-p${i}-lock`);
      lock.textContent = 'Pensando…';
      lock.classList.remove('on');
    }
    this._setPadsEnabled(false);
  }

  _setPadsEnabled(on) {
    $$('.duel-pad button[data-p]').forEach((b) => {
      const p = Number(b.dataset.p);
      b.disabled = !on || Boolean(this.state?.answers[p]);
    });
  }

  _paintTimer(remMs, fraction) {
    music.setIntensity(remMs <= 5000 ? 1 : 0.15 + (1 - fraction) * 0.4);
    const secs = Math.ceil(remMs / 1000);
    $('#duel-timer-text').textContent = secs;
    const ring = $('#duel-timer-ring');
    ring.style.strokeDasharray = RING_C;
    ring.style.strokeDashoffset = RING_C * (1 - fraction);
    $('#duel-timer').classList.toggle('urgent', secs <= 5);
  }
}

/* ======================================================================
 *  Resultado del duelo
 * ====================================================================== */

export function renderDuelResults(summary, st) {
  const { players, winner } = summary;
  const head = winner == null
    ? `<p class="dres-kicker">// VEREDICTO</p><h2 class="dres-title">¡Empate técnico!</h2><p class="muted">Mismo puntaje, mismos aciertos y mismo tiempo. Toca revancha.</p>`
    : `<p class="dres-kicker">// VEREDICTO</p><h2 class="dres-title">🏆 ¡Gana ${escapeHtml(players[winner].name)}!</h2><p class="muted">${players[winner].score.toLocaleString('es-AR')} a ${players[1 - winner].score.toLocaleString('es-AR')} puntos · ${DIFFICULTY_LABELS[st.difficulty] || ''}</p>`;
  const card = (p, i) => `
    <article class="dres-card p${i + 1} ${winner === i ? 'winner' : ''}">
      <header><span class="dres-tag">JUGADOR ${i + 1}</span>${winner === i ? '<span class="dres-crown" aria-label="Ganador">👑</span>' : ''}</header>
      <h3>${escapeHtml(p.name)}</h3>
      <p class="dres-score">${p.score.toLocaleString('es-AR')}<small>puntos</small></p>
      <dl>
        <div><dt>Aciertos</dt><dd>${p.correct}/${st.rounds.length}</dd></div>
        <div><dt>Primero en acertar</dt><dd>${p.firsts}</dd></div>
        <div><dt>Errores</dt><dd>${p.wrong}</dd></div>
        <div><dt>Tiempo promedio</dt><dd>${formatSeconds(p.avgMs)}</dd></div>
      </dl>
    </article>`;
  const mark = (r) => (r.correct === true ? `<span class="ok">✔${r.first ? '⚡' : ''}</span>` : r.correct === false ? '<span class="no">✖</span>' : '<span class="na">—</span>');
  $('#duel-results-body').innerHTML = `
    <div class="dres-head">${head}</div>
    <div class="dres-cards">${players.map(card).join('<div class="dres-vs" aria-hidden="true">VS</div>')}</div>
    <details class="review">
      <summary>Revisar las ${st.rounds.length} imágenes del duelo</summary>
      <table class="dres-table">
        <thead><tr><th>Imagen</th><th>Era</th><th>${escapeHtml(players[0].name)}</th><th>${escapeHtml(players[1].name)}</th></tr></thead>
        <tbody>${st.rounds.map((r) => `<tr><td>${escapeHtml(r.q.title)}</td><td>${r.q.is_ai ? 'IA' : 'Real'}</td><td>${mark(r.results[0])}</td><td>${mark(r.results[1])}</td></tr>`).join('')}</tbody>
      </table>
    </details>`;
}
