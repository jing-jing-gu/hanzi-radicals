// Browser-local backend for Hanzi Radicals: stores progress and sessions in localStorage.
import { checkPronunciation } from './checker.js';
import { CHARACTERS, RADICALS } from './radicals-data.js';
import { MASTERED_BOX, RECENT_WINDOW, applyResult, pickNext } from './scheduler.js';

const PREFIX = 'hanzi-radicals:v1:';
const MAX_ATTEMPTS = 2000;
const LOCAL_USER = { id: 'local', username: 'Learner' };

export const DECK = CHARACTERS;
const charById = new Map(DECK.map((c) => [c.id, c]));
const radicalById = new Map(RADICALS.map((r) => [r.id, r]));

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function createMemoryStorage() {
  const store = new Map();
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
}

export function browserStorage() {
  try {
    const key = `${PREFIX}probe`;
    window.localStorage.setItem(key, '1');
    window.localStorage.removeItem(key);
    return window.localStorage;
  } catch {
    return null;
  }
}

function cardView(character, progress) {
  const rad = radicalById.get(character.radicalId);
  return {
    id: character.id,
    hanzi: character.hanzi,
    pinyin: character.pinyin,
    readings: character.readings,
    meaning: character.meaning,
    words: character.words,
    radical: rad ? { id: rad.id, radical: rad.radical, name: rad.name, pinyin: rad.pinyin, meaning: rad.meaning } : null,
    isNew: !progress || progress.attempts === 0,
    box: progress?.box ?? 0,
    attempts: progress?.attempts ?? 0,
    correct: progress?.correct ?? 0,
  };
}

function practiceView(s) {
  return {
    id: s.id,
    radicalId: s.radicalId ?? null,
    size: s.size,
    answered: s.answered,
    correct: s.correct,
    done: s.answered >= s.size,
  };
}

function progressView(p) {
  return {
    box: p.box,
    attempts: p.attempts,
    correct: p.correct,
    incorrect: p.incorrect,
    streak: p.streak,
    mastered: p.box >= MASTERED_BOX,
  };
}

function candidatesFrom(payload) {
  return Array.isArray(payload?.transcripts) ? payload.transcripts.filter((t) => typeof t === 'string' && t.trim()) : [];
}

export function createBackend({ storage = createMemoryStorage(), now = () => Date.now(), rand = Math.random } = {}) {
  const dataKey = `${PREFIX}data:${LOCAL_USER.id}`;

  function load() {
    try {
      const raw = storage.getItem(dataKey);
      return raw ? JSON.parse(raw) : { progress: {}, sessions: [], attempts: [], nextSessionId: 1 };
    } catch {
      return { progress: {}, sessions: [], attempts: [], nextSessionId: 1 };
    }
  }

  function save(data) {
    try {
      storage.setItem(dataKey, JSON.stringify(data));
    } catch {
      throw new ApiError(507, 'Could not save: browser storage is full or disabled.');
    }
  }

  function findPractice(data, id) {
    const practice = data.sessions.find((s) => s.id === Number(id));
    if (!practice) throw new ApiError(404, 'Practice session not found.');
    return practice;
  }

  function currentCard(data, id, charId) {
    const practice = findPractice(data, id);
    if (practice.answered >= practice.size) throw new ApiError(409, 'This session is already finished.');
    if (!practice.current_char_id || charId !== practice.current_char_id) {
      throw new ApiError(409, 'That card is not the current card.');
    }
    return { practice, character: charById.get(practice.current_char_id) };
  }

  const progressRows = (data) => Object.entries(data.progress).map(([charId, p]) => ({ ...p, char_id: charId }));

  return {
    async me() {
      return { user: LOCAL_USER };
    },

    async stats() {
      const data = load();
      const t = now();
      const rows = Object.values(data.progress);
      const seen = rows.filter((p) => p.attempts > 0).length;
      const mastered = rows.filter((p) => p.box >= MASTERED_BOX).length;
      const due = rows.filter((p) => p.attempts > 0 && p.next_due <= t).length;
      const attempts = rows.reduce((sum, p) => sum + p.attempts, 0);
      const correct = rows.reduce((sum, p) => sum + p.correct, 0);

      const radicals = RADICALS.map((r) => {
        const chars = r.chars.map((ch) => {
          const id = `${r.id}:${ch}`;
          const p = data.progress[id];
          return {
            id,
            hanzi: ch,
            box: p?.box ?? 0,
            attempts: p?.attempts ?? 0,
            mastered: (p?.box ?? 0) >= MASTERED_BOX,
          };
        });
        return {
          ...r,
          seen: chars.filter((c) => c.attempts > 0).length,
          mastered: chars.filter((c) => c.mastered).length,
          charsInfo: chars,
        };
      });

      const recentSessions = data.sessions
        .filter((s) => s.ended_at != null)
        .slice(-10)
        .reverse()
        .map((s) => ({
          id: s.id,
          radicalId: s.radicalId ?? null,
          size: s.size,
          answered: s.answered,
          correct: s.correct,
          started_at: s.started_at,
          ended_at: s.ended_at,
        }));

      return {
        totals: {
          radicals: RADICALS.length,
          characters: DECK.length,
          seen,
          mastered,
          due,
          attempts,
          correct,
          accuracy: attempts ? correct / attempts : null,
        },
        radicals,
        recentSessions,
      };
    },

    async startSession(size = 10, radicalId = null) {
      if (radicalId && !radicalById.has(radicalId)) {
        throw new ApiError(404, 'Radical not found.');
      }
      const poolLen = radicalId ? DECK.filter((c) => c.radicalId === radicalId).length : DECK.length;
      const n = Math.min(30, poolLen, Math.max(1, Number(size) || 10));
      const data = load();
      const practice = {
        id: data.nextSessionId++,
        radicalId: radicalId ?? null,
        size: n,
        answered: 0,
        correct: 0,
        current_char_id: null,
        recent_ids: [],
        started_at: now(),
        ended_at: null,
      };
      data.sessions.push(practice);
      if (data.sessions.length > 200) data.sessions = data.sessions.slice(-200);
      save(data);
      return { session: practiceView(practice) };
    },

    async next(id) {
      const data = load();
      const practice = findPractice(data, id);
      if (practice.answered >= practice.size) {
        const attempts = data.attempts
          .filter((a) => a.session_id === practice.id)
          .map((a) => {
            const c = charById.get(a.char_id);
            return { ...a, hanzi: c.hanzi, pinyin: c.pinyin, meaning: c.meaning };
          });
        return { done: true, session: practiceView(practice), summary: attempts };
      }

      const pool = practice.radicalId
        ? DECK.filter((c) => c.radicalId === practice.radicalId)
        : DECK;

      let character = practice.current_char_id ? charById.get(practice.current_char_id) : null;
      if (!character) {
        const recentIds = practice.recent_ids ?? [];
        if (practice.radicalId) {
          // For a single-radical session, prefer unseen characters in order first, then due/weakest.
          const seenSet = new Set(Object.keys(data.progress).filter((k) => data.progress[k]?.attempts > 0));
          const recentSet = new Set(recentIds);
          const unseen = pool.filter((c) => !seenSet.has(c.id) && !recentSet.has(c.id));
          character = unseen[0] ?? pickNext({ characters: pool, progress: progressRows(data), recentIds, now: now(), rand });
        } else {
          character = pickNext({ characters: pool, progress: progressRows(data), recentIds, now: now(), rand });
        }
        practice.current_char_id = character.id;
        practice.recent_ids = [...recentIds, character.id].slice(-RECENT_WINDOW);
        save(data);
      }
      return { done: false, session: practiceView(practice), card: cardView(character, data.progress[character.id]) };
    },

    async check(id, payload = {}) {
      const data = load();
      const { character } = currentCard(data, id, payload.charId);
      const result = checkPronunciation(character, candidatesFrom(payload), { strictness: payload.strictness });
      return { correct: result.correct, matchType: result.matchType };
    },

    async answer(id, payload = {}) {
      const data = load();
      const { practice, character } = currentCard(data, id, payload.charId);
      const candidates = candidatesFrom(payload);
      if (!payload.skipped && !payload.timedOut && !payload.selfAssessed && candidates.length === 0) {
        throw new ApiError(400, 'No answer was provided.');
      }

      let result;
      if (payload.skipped) {
        result = { correct: false, matchType: 'skipped', heard: '', heardPinyin: '', reason: 'skipped' };
      } else if (payload.selfAssessed) {
        const correct = Boolean(payload.correct);
        result = { correct, matchType: 'self', heard: '', heardPinyin: '', reason: correct ? null : 'self' };
      } else if (candidates.length === 0) {
        result = { correct: false, matchType: 'timeout', heard: '', heardPinyin: '', reason: 'timeout' };
      } else {
        result = checkPronunciation(character, candidates, { strictness: payload.strictness });
        if (payload.timedOut && !result.correct) result.timedOut = true;
      }

      const t = now();
      const progress = applyResult(data.progress[character.id] ?? null, result.correct, t);
      data.progress[character.id] = progress;
      data.attempts.push({
        char_id: character.id,
        session_id: practice.id,
        correct: result.correct,
        match_type: result.matchType ?? null,
        heard: result.heard ?? '',
        created_at: t,
      });
      if (data.attempts.length > MAX_ATTEMPTS) data.attempts = data.attempts.slice(-MAX_ATTEMPTS);
      practice.answered += 1;
      if (result.correct) practice.correct += 1;
      practice.current_char_id = null;
      if (practice.answered >= practice.size) practice.ended_at = t;
      save(data);

      return {
        result: {
          ...result,
          expected: { hanzi: character.hanzi, pinyin: character.pinyin, readings: character.readings, meaning: character.meaning },
        },
        progress: progressView(progress),
        session: practiceView(practice),
      };
    },
  };
}
