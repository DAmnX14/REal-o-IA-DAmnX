/**
 * Pruebas unitarias (node --test) de la lógica pura: puntuación, selección y validación.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RULES, scoreAnswer, summarize, rating, compareRanking, countOptions, normalizeCount, isRankedGame } from '../js/scoring.js';
import { selectQuestions, timeAttackSequence } from '../js/selection.js';
import { validateName, escapeHtml } from '../js/utils.js';
import { Countdown } from '../js/timer.js';
import { DUEL_RULES, DUEL_KEYS, scoreRound, addPoints, duelSummary } from '../js/duel-rules.js';
import { ACHIEVEMENTS, evaluateGame, emptyProgress, describeAll, recordGame, loadProgress } from '../js/achievements.js';

const bank = JSON.parse(readFileSync(new URL('../data/questions.json', import.meta.url)))
  .questions.map((q) => ({ ...q, is_ai: q.classification === 'IA', active: true }));

test('puntos: correcta rápida, lenta, incorrecta y sin responder', () => {
  assert.deepEqual(scoreAnswer({ correct: true, elapsedMs: 3000, streakBefore: 0, mode: 'classic' }), { base: 100, speed: 50, streak: 0, total: 150, newStreak: 1 });
  assert.equal(scoreAnswer({ correct: true, elapsedMs: 5000, streakBefore: 0, mode: 'classic' }).speed, 0, '5 s exactos = 10 s restantes, no "más de 10"');
  assert.equal(scoreAnswer({ correct: true, elapsedMs: 4999, streakBefore: 0, mode: 'classic' }).speed, 50);
  assert.equal(scoreAnswer({ correct: true, elapsedMs: 1000, streakBefore: 0, mode: 'timeattack' }).speed, 0, 'sin bonus de rapidez fuera del clásico');
  assert.deepEqual(scoreAnswer({ correct: false, elapsedMs: 1000, streakBefore: 4, mode: 'classic' }), { base: 0, speed: 0, streak: 0, total: 0, newStreak: 0 });
  assert.equal(scoreAnswer({ correct: null, elapsedMs: 15000, streakBefore: 2, mode: 'classic' }).newStreak, 0);
});

test('bonus de racha en 3 y 5 aciertos', () => {
  assert.equal(scoreAnswer({ correct: true, elapsedMs: 9000, streakBefore: 2, mode: 'classic' }).streak, 50);
  assert.equal(scoreAnswer({ correct: true, elapsedMs: 9000, streakBefore: 4, mode: 'classic' }).streak, 100);
  assert.equal(scoreAnswer({ correct: true, elapsedMs: 9000, streakBefore: 5, mode: 'classic' }).streak, 0);
});

test('partida perfecta = 1650 puntos y resumen correcto', () => {
  let streak = 0; const answers = [];
  for (let i = 0; i < 10; i++) {
    const p = scoreAnswer({ correct: true, elapsedMs: 2000, streakBefore: streak, mode: 'classic' });
    streak = p.newStreak; answers.push({ correct: true, elapsedMs: 2000, points: p });
  }
  const s = summarize(answers, { startedAt: 0, finishedAt: 60000 });
  assert.equal(s.score, 1650);
  assert.equal(s.accuracy, 1);
  assert.equal(s.bestStreak, 10);
  assert.equal(s.avgMs, 2000);
  assert.equal(s.durationMs, 60000);
});

test('calificaciones por cantidad de aciertos', () => {
  assert.equal(rating(0).text, '¡Todavía hay mucho por descubrir!');
  assert.equal(rating(3).text, '¡Todavía hay mucho por descubrir!');
  assert.equal(rating(4).text, '¡Vas por buen camino!');
  assert.equal(rating(6).text, '¡Vas por buen camino!');
  assert.equal(rating(7).text, '¡Tenés muy buen ojo!');
  assert.equal(rating(8).text, '¡Tenés muy buen ojo!');
  assert.equal(rating(9).text, '¡Experto en detectar IA!');
  assert.equal(rating(10).text, '¡Experto en detectar IA!');
});

test('desempates del ranking', () => {
  const rows = [
    { name: 'a', score: 900, accuracy: 0.8, avgMs: 4000 },
    { name: 'b', score: 900, accuracy: 0.9, avgMs: 6000 },
    { name: 'c', score: 900, accuracy: 0.9, avgMs: 3000 },
    { name: 'd', score: 1200, accuracy: 0.7, avgMs: 9000 },
  ].sort(compareRanking);
  assert.deepEqual(rows.map((r) => r.name), ['d', 'c', 'b', 'a']);
});

test('selección: 10 sin repetir, 5 REAL + 5 IA, sin categorías consecutivas, y variada', () => {
  const sequences = new Set();
  for (let k = 0; k < 300; k++) {
    for (const difficulty of ['mixed', 'easy', 'medium', 'hard']) {
      const sel = selectQuestions(bank, { count: 10, difficulty });
      assert.equal(sel.length, 10);
      assert.equal(new Set(sel.map((q) => q.id)).size, 10, 'sin repetidas');
      assert.equal(sel.filter((q) => q.is_ai).length, 5, 'equilibrio REAL/IA');
      if (difficulty !== 'mixed') assert.ok(sel.every((q) => q.difficulty === difficulty));
      for (let i = 2; i < sel.length; i++) {
        assert.ok(!(sel[i].is_ai === sel[i - 1].is_ai && sel[i].is_ai === sel[i - 2].is_ai), 'no 3 iguales seguidas');
      }
      if (difficulty === 'mixed') sequences.add(sel.map((q) => q.id).join());
    }
  }
  assert.ok(sequences.size > 290, 'las secuencias no se repiten');
});

test('selección prioriza imágenes no vistas', () => {
  const first = selectQuestions(bank, { count: 10 });
  const second = selectQuestions(bank, { count: 10, recent: first.map((q) => q.id) });
  const overlap = second.filter((q) => first.some((f) => f.id === q.id)).length;
  assert.equal(overlap, 0);
});

test('contrarreloj recorre todo el banco sin repetir', () => {
  const seq = timeAttackSequence(bank, {});
  assert.equal(seq.length, bank.length);
  assert.equal(new Set(seq.map((q) => q.id)).size, bank.length);
});

test('validación de nombre', () => {
  assert.equal(validateName('').ok, false);
  assert.equal(validateName('   ').ok, false);
  assert.equal(validateName('ab').ok, false);
  assert.equal(validateName('a'.repeat(21)).ok, false);
  assert.equal(validateName('<script>').ok, false);
  assert.equal(validateName('Robert"); DROP').ok, false);
  assert.equal(validateName('___').ok, false);
  assert.equal(validateName('  Ana   María ').value, 'Ana María');
  assert.equal(validateName('Ñandú_99').ok, true);
  assert.equal(validateName('José.P-2').ok, true);
  assert.equal(escapeHtml('<img onerror=x>'), '&lt;img onerror=x&gt;');
});

test('reglas coinciden con el SQL del servidor', () => {
  const sql = readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8');
  const rule = (k) => Number(sql.match(new RegExp(`when '${k}' then (\\d+)`))[1]);
  assert.equal(rule('base'), RULES.BASE_POINTS);
  assert.equal(rule('speed_bonus'), RULES.SPEED_BONUS);
  assert.equal(rule('classic_ms'), RULES.CLASSIC_TIME_MS);
  assert.equal(rule('speed_threshold_ms'), RULES.SPEED_THRESHOLD_MS);
  assert.equal(rule('streak3'), RULES.STREAK_BONUSES[3]);
  assert.equal(rule('streak5'), RULES.STREAK_BONUSES[5]);
  assert.equal(rule('timeattack_ms'), RULES.TIMEATTACK_MS);
  assert.equal(rule('classic_questions'), RULES.CLASSIC_QUESTIONS);
  assert.equal(rule('count_step'), RULES.COUNT_STEP);
  assert.equal(rule('count_max'), RULES.COUNT_MAX);
});

test('reloj: descuenta el tiempo de carga ya transcurrido', () => {
  let expired = 0;
  const t = new Countdown(15000, { onExpire: () => { expired++; } }).start(4000);
  const rem = t.remaining();
  assert.ok(rem <= 11000 && rem > 10900, `quedan ~11 s, quedan ${rem}`);
  assert.ok(t.stop() >= 4000, 'el tiempo informado incluye la carga');
  const late = new Countdown(15000, { onExpire: () => { expired++; } }).start(20000);
  assert.equal(late.remaining(), 0, 'si la carga superó el tiempo, se agota enseguida');
  assert.equal(expired, 1);
  assert.equal(late.running, false);
});

const cats = ['people', 'animals', 'landscapes', 'cities', 'food', 'sports', 'everyday', 'objects', 'nature', 'surreal'];
const perfectClassic = () => ({
  mode: 'classic', difficulty: 'hard', score: 1650, correct: 10, total: 10, bestStreak: 10,
  answers: cats.map((category, i) => ({ correct: true, isAi: i % 2 === 0, elapsedMs: 2000, category })),
});

test('logros: una partida perfecta desbloquea los de partida', () => {
  const { progress, unlocked } = evaluateGame(emptyProgress(), perfectClassic(), '2026-12-03T00:00:00Z');
  const ids = unlocked.map((a) => a.id).sort();
  assert.deepEqual(ids, ['allround', 'first', 'hard', 'legend', 'lightning', 'perfect', 'streak10', 'streak5'].sort());
  assert.equal(progress.games, 1);
  assert.equal(progress.aiCorrect, 5);
  assert.equal(progress.realCorrect, 5);
  assert.equal(progress.unlocked.perfect, '2026-12-03T00:00:00Z');
  // no se vuelven a desbloquear
  assert.equal(evaluateGame(progress, perfectClassic()).unlocked.length, 0);
});

test('logros: partida floja no regala nada salvo la primera', () => {
  const game = { mode: 'classic', difficulty: 'mixed', score: 300, correct: 3, total: 10, bestStreak: 2,
    answers: [{ correct: true, isAi: true, elapsedMs: 8000, category: 'food' }, { correct: false, isAi: false, elapsedMs: 4000, category: 'people' }, { correct: null, isAi: true, elapsedMs: 15000, category: 'cities' }] };
  const { progress, unlocked } = evaluateGame(emptyProgress(), game);
  assert.deepEqual(unlocked.map((a) => a.id), ['first']);
  assert.equal(progress.aiCorrect, 1);
  assert.equal(progress.realCorrect, 0);
  assert.deepEqual(progress.categories, ['food']);
});

test('logros: acumulados (aprendizaje, cazador de IA, veterano) y progreso', () => {
  let p = emptyProgress();
  const learning = { mode: 'learning', difficulty: 'mixed', score: 0, correct: 5, total: 10, bestStreak: 1,
    answers: Array.from({ length: 5 }, () => ({ correct: true, isAi: true, elapsedMs: 9000, category: 'objects' })) };
  const got = [];
  for (let i = 0; i < 10; i++) { const r = evaluateGame(p, learning); p = r.progress; got.push(...r.unlocked.map((a) => a.id)); }
  assert.ok(got.includes('student'), 'tres partidas de aprendizaje');
  assert.ok(got.includes('aiHunter'), '50 IA acertadas >= 25');
  assert.ok(got.includes('veteran'), '10 partidas');
  assert.ok(!got.includes('realDefender'));
  const real = describeAll(p).find((a) => a.id === 'realDefender');
  assert.equal(real.unlocked, false);
  assert.deepEqual([real.current, real.goal], [0, 25]);
  assert.equal(describeAll(p).length, ACHIEVEMENTS.length);
});

test('logros: se guardan por jugador y no cuentan partidas marcadas', () => {
  const mem = new Map();
  const store = { read: (k, d) => (mem.has(k) ? structuredClone(mem.get(k)) : d), write: (k, v) => mem.set(k, structuredClone(v)) };
  const history = [{ correct: true, isAi: true, elapsedMs: 1000, question: { category: 'food' } }];
  const summary = { score: 150, correct: 1, total: 1, bestStreak: 1, flagged: false };
  assert.deepEqual(recordGame(store, { ...summary, flagged: true }, { name: 'Ana', mode: 'classic', history }), []);
  assert.equal(loadProgress(store, 'Ana').games, 0);
  assert.deepEqual(recordGame(store, summary, { name: 'Ana', mode: 'classic', history }).map((a) => a.id), ['first']);
  assert.equal(loadProgress(store, 'ana').games, 1, 'sin distinguir mayúsculas');
  assert.equal(loadProgress(store, 'Beto').games, 0, 'otro jugador empieza de cero');
});

test('duelo: puntos de una ronda (acierto, primero, error, sin responder)', () => {
  // imagen IA: el jugador 2 acierta más rápido que el 1
  let r = scoreRound([{ choice: 'ai', ms: 4000 }, { choice: 'ai', ms: 2500 }], true);
  assert.deepEqual(r.map((x) => [x.correct, x.first, x.points]), [[true, false, 100], [true, true, 150]]);
  // uno acierta lento, el otro se equivoca rápido: el que acierta igual es "primero"
  r = scoreRound([{ choice: 'real', ms: 900 }, { choice: 'ai', ms: 9000 }], true);
  assert.deepEqual(r.map((x) => [x.correct, x.first, x.points]), [[false, false, -50], [true, true, 150]]);
  // nadie responde
  r = scoreRound([null, null], false);
  assert.deepEqual(r.map((x) => [x.correct, x.points]), [[null, 0], [null, 0]]);
  // empate exacto de tiempo: ambos se llevan el bonus
  r = scoreRound([{ choice: 'real', ms: 1200 }, { choice: 'real', ms: 1200 }], false);
  assert.ok(r.every((x) => x.first && x.points === DUEL_RULES.CORRECT + DUEL_RULES.FIRST_BONUS));
});

test('duelo: el puntaje no baja de 0 y las teclas son A/S y K/L', () => {
  assert.equal(addPoints(0, -50), 0);
  assert.equal(addPoints(30, -50), 0);
  assert.equal(addPoints(100, 150), 250);
  assert.deepEqual(DUEL_KEYS.a, [0, 'real']);
  assert.deepEqual(DUEL_KEYS.s, [0, 'ai']);
  assert.deepEqual(DUEL_KEYS.k, [1, 'real']);
  assert.deepEqual(DUEL_KEYS.l, [1, 'ai']);
});

test('duelo: ganador, desempates y empate', () => {
  const round = (a, b) => ({ results: [a, b] });
  const ok = (ms, first = false) => ({ correct: true, first, points: 0, ms });
  const bad = (ms) => ({ correct: false, first: false, points: 0, ms });
  const rounds = [round(ok(1000, true), bad(800)), round(ok(3000), ok(2000, true))];
  let s = duelSummary(['Ana', 'Beto'], rounds, [250, 150]);
  assert.equal(s.winner, 0);
  assert.equal(s.players[0].correct, 2);
  assert.equal(s.players[1].firsts, 1);
  assert.equal(s.players[0].avgMs, 2000);
  // mismo puntaje: gana el que tiene más aciertos
  s = duelSummary(['Ana', 'Beto'], rounds, [200, 200]);
  assert.equal(s.winner, 0);
  // todo igual: empate
  const same = [round(ok(1000), ok(1000))];
  assert.equal(duelSummary(['Ana', 'Beto'], same, [100, 100]).winner, null);
  // nadie respondió nada: empate (sin NaN)
  assert.equal(duelSummary(['Ana', 'Beto'], [round({ correct: null, ms: null }, { correct: null, ms: null })], [0, 0]).winner, null);
});

test('cantidad de imágenes: opciones de 5 en 5 según el banco', () => {
  assert.deepEqual(countOptions(50), [5, 10, 15, 20, 25, 30, 35, 40, 45, 50]);
  assert.deepEqual(countOptions(23), [5, 10, 15, 20], 'no ofrece más imágenes de las que hay');
  assert.deepEqual(countOptions(500), countOptions(50), 'tope de 50');
  assert.deepEqual(countOptions(3), [5], 'siempre hay al menos una opción');
  assert.equal(normalizeCount('15'), 15);
  assert.equal(normalizeCount(7), RULES.CLASSIC_QUESTIONS, 'no múltiplo de 5 → estándar');
  assert.equal(normalizeCount(55), RULES.CLASSIC_QUESTIONS);
  assert.equal(normalizeCount(undefined), RULES.CLASSIC_QUESTIONS);
});

test('cantidad de imágenes: solo el clásico de 10 compite en el ranking', () => {
  assert.equal(isRankedGame('classic', 10), true);
  assert.equal(isRankedGame('classic', 5), false);
  assert.equal(isRankedGame('classic', 20), false);
  assert.equal(isRankedGame('timeattack', 10), true);
  assert.equal(isRankedGame('learning', 10), false);
});

test('selección con cantidades elegidas: equilibrada y sin repetir', () => {
  for (const count of [5, 15, 20, 50]) {
    const list = selectQuestions(bank, { count, difficulty: 'mixed' });
    assert.equal(list.length, count, `cantidad ${count}`);
    assert.equal(new Set(list.map((q) => q.id)).size, count, 'sin repetir');
    const ai = list.filter((q) => q.is_ai).length;
    assert.ok(Math.abs(ai - (count - ai)) <= 1, `mitad y mitad con ${count}: ${ai} IA`);
  }
});
