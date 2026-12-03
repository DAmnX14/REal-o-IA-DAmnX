/**
 * duel-rules.js — Reglas del modo Duelo cara a cara (lógica pura, sin DOM).
 *
 * Dos jugadores en el mismo dispositivo ven la misma imagen y responden cada uno con sus teclas
 * (o sus botones en pantalla). Cada uno responde una sola vez por imagen y su elección queda oculta
 * hasta la revelación, para que el otro no pueda copiarla.
 *
 *   Correcta ................................ +100
 *   Primero en acertar (más rápido) ........  +50 extra
 *   Incorrecta ..............................  −50 (para que no convenga apretar al azar)
 *   Sin responder ...........................    0
 * El puntaje nunca baja de 0. No suma al ranking competitivo.
 */

export const DUEL_RULES = Object.freeze({
  QUESTIONS: 10,      // cantidad por defecto (el jugador puede elegir 5, 10, 15…)
  TIME_MS: 15000,
  CORRECT: 100,
  FIRST_BONUS: 50,
  WRONG: -50,
  REVEAL_MS: 5000,
});

/** Teclas: jugador 1 (izquierda) A/S, jugador 2 (derecha) K/L. Índice de jugador 0 o 1. */
export const DUEL_KEYS = Object.freeze({
  a: [0, 'real'], s: [0, 'ai'],
  k: [1, 'real'], l: [1, 'ai'],
});

/**
 * Puntúa una ronda.
 * @param {Array<{choice:'real'|'ai', ms:number}|null>} answers  una entrada por jugador
 * @param {boolean} isAi  clasificación verdadera de la imagen
 * @returns {Array<{correct:boolean|null, first:boolean, points:number, choice:string|null, ms:number|null}>}
 */
export function scoreRound(answers, isAi) {
  const res = answers.map((a) => {
    if (!a || !a.choice) return { correct: null, first: false, points: 0, choice: null, ms: null };
    const correct = (a.choice === 'ai') === isAi;
    return { correct, first: false, points: correct ? DUEL_RULES.CORRECT : DUEL_RULES.WRONG, choice: a.choice, ms: a.ms };
  });
  const right = res.filter((r) => r.correct === true);
  if (right.length) {
    const best = Math.min(...right.map((r) => r.ms));
    for (const r of right) {
      if (r.ms === best) { r.first = true; r.points += DUEL_RULES.FIRST_BONUS; }
    }
  }
  return res;
}

/** Suma puntos sin bajar de 0. */
export function addPoints(score, points) {
  return Math.max(0, score + points);
}

/**
 * Resumen final del duelo.
 * @param {string[]} names
 * @param {Array<{results: ReturnType<typeof scoreRound>}>} rounds
 * @param {number[]} scores  puntajes finales
 * @returns {{ players: object[], winner: number|null }}  winner = índice o null si es empate
 */
export function duelSummary(names, rounds, scores) {
  const players = names.map((name, i) => {
    const mine = rounds.map((r) => r.results[i]);
    const answered = mine.filter((r) => r.correct != null);
    return {
      name,
      score: scores[i],
      correct: mine.filter((r) => r.correct === true).length,
      wrong: mine.filter((r) => r.correct === false).length,
      unanswered: mine.filter((r) => r.correct == null).length,
      firsts: mine.filter((r) => r.first).length,
      avgMs: answered.length ? Math.round(answered.reduce((s, r) => s + r.ms, 0) / answered.length) : null,
    };
  });
  const [a, b] = players;
  // Desempate: puntaje → aciertos → menor tiempo promedio. Si todo es igual, empate.
  const cmp = (b.score - a.score) || (b.correct - a.correct) || ((a.avgMs ?? Infinity) - (b.avgMs ?? Infinity));
  const winner = cmp === 0 || Number.isNaN(cmp) ? null : cmp < 0 ? 0 : 1;
  return { players, winner };
}
