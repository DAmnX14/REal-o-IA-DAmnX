/**
 * achievements.js — Logros e insignias.
 *
 * Se guardan en este dispositivo, separados por nombre de jugador (en una compu compartida
 * de la expo, cada apodo tiene sus propios logros). No afectan el puntaje ni el ranking.
 *
 * Cada logro es de uno de dos tipos:
 *  • de partida  (game):      se gana con lo que pasó en UNA partida (racha, perfecta, rapidez…).
 *  • acumulado   (progress):  se gana sumando partidas (imágenes acertadas, partidas jugadas…);
 *                             devuelve [actual, meta] para mostrar una barra de progreso.
 */
import { CATEGORY_LABELS, escapeHtml } from './utils.js';

const CATEGORY_COUNT = Object.keys(CATEGORY_LABELS).length;

export const ACHIEVEMENTS = Object.freeze([
  { id: 'first', icon: '🎬', name: '¡Primera partida!', desc: 'Terminá tu primera partida.', progress: (p) => [p.games, 1] },
  { id: 'streak5', icon: '🔥', name: 'En racha', desc: 'Lográ 5 aciertos seguidos en una partida.', game: (g) => g.bestStreak >= 5 },
  { id: 'lightning', icon: '⚡', name: 'Rayo', desc: 'Acertá 5 imágenes en menos de 3 segundos cada una, en una misma partida.', game: (g) => g.answers.filter((a) => a.correct === true && a.elapsedMs < 3000).length >= 5 },
  { id: 'perfect', icon: '🦅', name: 'Ojo de halcón', desc: 'Hacé una partida clásica perfecta: 10 de 10.', game: (g) => g.mode === 'classic' && g.total >= 10 && g.correct === g.total },
  { id: 'streak10', icon: '☄️', name: 'Imparable', desc: 'Lográ 10 aciertos seguidos en una partida.', game: (g) => g.bestStreak >= 10 },
  { id: 'legend', icon: '👑', name: 'Leyenda', desc: 'Sumá 1500 puntos o más en una partida clásica.', game: (g) => g.mode === 'classic' && g.score >= 1500 },
  { id: 'hard', icon: '🧠', name: 'Nivel experto', desc: 'Acertá 8 o más en una partida clásica en dificultad Difícil.', game: (g) => g.mode === 'classic' && g.difficulty === 'hard' && g.correct >= 8 },
  { id: 'timeattack15', icon: '⏱️', name: 'Contra el reloj', desc: 'Acertá 15 imágenes en una partida contrarreloj.', game: (g) => g.mode === 'timeattack' && g.correct >= 15 },
  { id: 'student', icon: '🎓', name: 'Estudiante aplicado', desc: 'Completá 3 partidas en modo Aprendizaje.', progress: (p) => [p.learningGames, 3] },
  { id: 'aiHunter', icon: '🤖', name: 'Cazador de IA', desc: 'Descubrí 25 imágenes generadas por IA.', progress: (p) => [p.aiCorrect, 25] },
  { id: 'realDefender', icon: '📷', name: 'Defensor de lo real', desc: 'Reconocé 25 fotografías reales.', progress: (p) => [p.realCorrect, 25] },
  { id: 'allround', icon: '🌎', name: 'Todoterreno', desc: `Acertá al menos una imagen de cada una de las ${CATEGORY_COUNT} categorías.`, progress: (p) => [p.categories.length, CATEGORY_COUNT] },
  { id: 'veteran', icon: '🎖️', name: 'Veterano', desc: 'Jugá 10 partidas.', progress: (p) => [p.games, 10] },
]);

export function emptyProgress() {
  return { unlocked: {}, games: 0, learningGames: 0, aiCorrect: 0, realCorrect: 0, categories: [] };
}

/**
 * Suma una partida terminada al progreso y devuelve los logros nuevos.
 * Función pura (no toca el almacenamiento): fácil de probar.
 * @param {object} progress  progreso anterior del jugador
 * @param {object} game { mode, difficulty, score, correct, total, bestStreak,
 *                        answers: [{ correct, isAi, elapsedMs, category }] }
 * @param {string} [now]     fecha ISO del desbloqueo
 * @returns {{ progress: object, unlocked: object[] }}
 */
export function evaluateGame(progress, game, now = new Date().toISOString()) {
  const p = { ...emptyProgress(), ...progress };
  p.unlocked = { ...p.unlocked };
  const cats = new Set(p.categories);
  p.games += 1;
  if (game.mode === 'learning') p.learningGames += 1;
  for (const a of game.answers) {
    if (a.correct !== true) continue;
    if (a.isAi) p.aiCorrect += 1; else p.realCorrect += 1;
    if (a.category && CATEGORY_LABELS[a.category]) cats.add(a.category);
  }
  p.categories = [...cats];

  const unlocked = [];
  for (const def of ACHIEVEMENTS) {
    if (p.unlocked[def.id]) continue;
    const earned = def.game ? def.game(game) : (() => { const [cur, goal] = def.progress(p); return cur >= goal; })();
    if (earned) { p.unlocked[def.id] = now; unlocked.push(def); }
  }
  return { progress: p, unlocked };
}

/** Estado de cada logro para mostrarlo (desbloqueado, fecha y progreso). */
export function describeAll(progress) {
  const p = { ...emptyProgress(), ...progress };
  return ACHIEVEMENTS.map((def) => {
    const date = p.unlocked[def.id] || null;
    let current = null, goal = null;
    if (def.progress) {
      [current, goal] = def.progress(p);
      current = Math.min(current, goal);
    }
    return { ...def, unlocked: Boolean(date), date, current, goal };
  });
}

/* ---------------- Almacenamiento (por jugador, en este dispositivo) ---------------- */

const keyFor = (name) => `achievements:${String(name || '').trim().toLowerCase()}`;

export function loadProgress(storage, name) {
  return { ...emptyProgress(), ...storage.read(keyFor(name), {}) };
}

/**
 * Registra una partida terminada y devuelve los logros nuevos.
 * Las partidas marcadas como sospechosas no cuentan.
 */
export function recordGame(storage, summary, ctx) {
  if (!summary || summary.flagged || !ctx?.name) return [];
  const game = {
    mode: ctx.mode, difficulty: ctx.difficulty, score: summary.score, correct: summary.correct,
    total: summary.total, bestStreak: summary.bestStreak,
    answers: (ctx.history || []).map((h) => ({ correct: h.correct, isAi: h.isAi, elapsedMs: h.elapsedMs, category: h.question?.category })),
  };
  const { progress, unlocked } = evaluateGame(loadProgress(storage, ctx.name), game);
  storage.write(keyFor(ctx.name), progress);
  return unlocked;
}

/* ---------------- Vistas (HTML escapado) ---------------- */

function badgeHtml(a, { fresh = false, index = 0 } = {}) {
  const pct = a.goal ? Math.round((a.current / a.goal) * 100) : 0;
  const state = a.unlocked ? 'Desbloqueado' : 'Bloqueado';
  const progress = !a.unlocked && a.goal
    ? `<div class="ach-progress" role="progressbar" aria-valuemin="0" aria-valuemax="${a.goal}" aria-valuenow="${a.current}" aria-label="Progreso: ${a.current} de ${a.goal}"><span style="width:${pct}%"></span></div><small class="ach-count">${a.current} / ${a.goal}</small>`
    : '';
  const date = a.unlocked && a.date && !fresh
    ? `<small class="ach-date">${escapeHtml(new Date(a.date).toLocaleDateString('es-AR'))}</small>` : '';
  return `<li class="ach-badge ${a.unlocked ? 'on' : 'off'}${fresh ? ' fresh' : ''}" style="--i:${index}">
      <span class="ach-ico" aria-hidden="true">${a.icon}</span>
      <div class="ach-text">
        <strong>${escapeHtml(a.name)}</strong><span class="sr-only"> (${state})</span>
        <span class="ach-desc">${escapeHtml(a.desc)}</span>
        ${progress}${date}
      </div>
    </li>`;
}

/** Bloque para la pantalla de resultados con los logros recién desbloqueados. */
export function unlockedBlockHtml(list, progress) {
  if (!list?.length) return '';
  const total = ACHIEVEMENTS.length;
  const have = Object.keys(progress?.unlocked || {}).length;
  return `<section class="achievements-new" aria-labelledby="ach-new-title">
      <h3 id="ach-new-title">🏅 ${list.length === 1 ? '¡Logro desbloqueado!' : `¡${list.length} logros desbloqueados!`}</h3>
      <ul class="ach-grid">${list.map((a, i) => badgeHtml({ ...a, unlocked: true }, { fresh: true, index: i })).join('')}</ul>
      <p class="muted small center">Llevás ${have} de ${total} logros · <a href="#/logros" data-go-achievements>ver todos</a></p>
    </section>`;
}

/** Contenido de la pantalla «Logros». */
export function achievementsScreenHtml(name, progress) {
  const all = describeAll(progress);
  const have = all.filter((a) => a.unlocked).length;
  const pct = Math.round((have / all.length) * 100);
  return `<div class="ach-summary card">
      <p class="ach-player">Logros de <strong>${escapeHtml(name)}</strong> en este dispositivo</p>
      <div class="ach-total"><span class="ach-num">${have}</span><span class="muted">de ${all.length} desbloqueados</span></div>
      <div class="ach-progress big" role="progressbar" aria-valuemin="0" aria-valuemax="${all.length}" aria-valuenow="${have}" aria-label="Logros desbloqueados"><span style="width:${pct}%"></span></div>
    </div>
    <ul class="ach-grid">${all.map((a, i) => badgeHtml(a, { index: i })).join('')}</ul>`;
}
