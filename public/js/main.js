import { api, storageIsPersistent } from './api.js';
import { DEFAULT_STRICTNESS, STRICTNESS_LEVELS } from './lib/checker.js';
import { isFatalSpeechError, recognitionSupported, speechErrorMessage, startListening } from './speech.js';
import { hasChineseVoice, speakChinese, ttsSupported } from './tts.js';
import { playComplete, playFail, playPass, unlockAudio } from './sounds.js';

const app = document.getElementById('app');
const MASTERED_BOX = 5;
const MAX_BOX = 7;
const LISTEN_SECONDS = [5, 10, 15, 20];
const DEFAULT_LISTEN_SECONDS = 10;
const MAX_HEARD = 30;
const storedListen = Number(localStorage.getItem('hzr.listenSeconds'));
const STRICTNESS_LABELS = {
  strict: 'Strict — exact tones',
  normal: 'Normal — any tone',
  relaxed: 'Relaxed — accent-friendly',
  forgiving: 'Forgiving — kids & beginners',
};

function initialStrictness() {
  const stored = localStorage.getItem('hzr.strictness');
  if (STRICTNESS_LEVELS.includes(stored)) return stored;
  return DEFAULT_STRICTNESS;
}

const state = {
  view: 'loading',
  stats: null,
  query: '',
  filter: 'all',
  strictness: initialStrictness(),
  listenSeconds: storedListen > 0 && storedListen <= 60 ? storedListen : DEFAULT_LISTEN_SECONDS,
  practice: null,
  summary: null,
};

const esc = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const ICONS = {
  check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12.5l5 5L20 6.5" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  cross: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"/></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>',
  mic: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 14a3 3 0 0 0 3-3V6a3 3 0 1 0-6 0v5a3 3 0 0 0 3 3zm5-3a1 1 0 1 1 2 0 7 7 0 0 1-6 6.93V20h3a1 1 0 1 1 0 2H8a1 1 0 1 1 0-2h3v-2.07A7 7 0 0 1 5 11a1 1 0 1 1 2 0 5 5 0 0 0 10 0z" fill="currentColor"/></svg>',
  speaker: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4zm12.5 3a4.5 4.5 0 0 0-2.5-4.03v8.05A4.49 4.49 0 0 0 16.5 12zm-2.5-8.5v2.06a7 7 0 0 1 0 12.88v2.06a9 9 0 0 0 0-17z" fill="currentColor"/></svg>',
};

const PRAISE = ['Nice!', 'Correct!', 'Great job!', 'Excellent!', '太好了!', 'Well said!'];

// Hand-drawn panda head that rides at the leading tip of the session progress bar.
const PANDA = `<svg class="panda" viewBox="0 0 32 30" aria-hidden="true">
  <circle cx="7.5" cy="7.5" r="4.5" fill="#2b2b2b"/>
  <circle cx="24.5" cy="7.5" r="4.5" fill="#2b2b2b"/>
  <circle cx="16" cy="17" r="11.5" fill="#fff" stroke="#3c3c3c" stroke-width="1.5"/>
  <ellipse cx="11.5" cy="16" rx="2.7" ry="3.4" fill="#2b2b2b" transform="rotate(18 11.5 16)"/>
  <ellipse cx="20.5" cy="16" rx="2.7" ry="3.4" fill="#2b2b2b" transform="rotate(-18 20.5 16)"/>
  <circle cx="12.1" cy="15.2" r="1" fill="#fff"/>
  <circle cx="20.9" cy="15.2" r="1" fill="#fff"/>
  <ellipse cx="16" cy="19.5" rx="1.8" ry="1.2" fill="#2b2b2b"/>
  <path d="M14.2 21.5 Q16 23 17.8 21.5" fill="none" stroke="#3c3c3c" stroke-width="1.2" stroke-linecap="round"/>
  <circle cx="8.5" cy="19.8" r="1.7" fill="#ff9fb2" opacity="0.75"/>
  <circle cx="23.5" cy="19.8" r="1.7" fill="#ff9fb2" opacity="0.75"/>
</svg>`;

function levelLabel(box) {
  if (!box) return 'New';
  if (box >= MASTERED_BOX) return 'Mastered';
  if (box >= 3) return 'Reviewing';
  return 'Learning';
}

function levelDots(box) {
  return `<span class="dots" aria-label="Level ${box} of ${MAX_BOX}">${Array.from(
    { length: MAX_BOX },
    (_, i) => `<i class="${i < box ? 'on' : ''}"></i>`,
  ).join('')}</span>`;
}

function setView(name) {
  state.view = name;
  document.body.dataset.view = name;
}

function deviceNote() {
  return storageIsPersistent
    ? '🔒 Progress is saved in this browser on this device.'
    : '⚠️ This browser is blocking storage, so your progress will be lost when you close the tab.';
}

// ---------------------------------------------------------------------------
// Home / dashboard
// ---------------------------------------------------------------------------

function topbar() {
  return `
    <header class="topbar">
      <div class="brand"><span class="brand-mark" lang="zh-CN">偏</span> Hanzi Radicals</div>
    </header>`;
}

function heroText(t) {
  if (!t) return 'Loading radicals…';
  if (t.seen === 0) return 'Pick a radical below to learn 10 common characters and their words!';
  if (t.due > 0) return `${t.due} character${t.due === 1 ? ' is' : 's are'} ready for review.`;
  return 'Pick any radical below to keep practicing!';
}

async function showHome() {
  setView('home');
  state.practice = null;
  renderHome();
  try {
    state.stats = await api.stats();
  } catch {
    state.stats = null;
  }
  if (state.view === 'home') renderHome();
}

function radicalCard(r) {
  const done = r.mastered === r.chars.length;
  const pct = Math.round((r.seen / r.chars.length) * 100);
  const wide = r.radical.length > 2;
  return `
    <button class="radical-card ${done ? 'done' : ''}" data-action="practice-radical" data-radical="${esc(r.id)}" data-count="${r.chars.length}">
      <div class="rad-top">
        <span class="rad-glyph ${wide ? 'wide' : ''}" lang="zh-CN">${esc(r.radical)}</span>
        <span class="rad-meta">
          <strong lang="zh-CN">${esc(r.name)}</strong>
          <small>${r.pinyin ? `${esc(r.pinyin)} · ` : ''}${esc(r.meaning)}</small>
        </span>
        <span class="rad-badge ${done ? 'ok' : ''}">${r.seen}/${r.chars.length}</span>
      </div>
      <div class="rad-chars" lang="zh-CN">
        ${r.charsInfo
          .map((c) => `<span class="rad-ch ${c.mastered ? 'ok' : c.attempts > 0 ? 'seen' : ''}">${esc(c.hanzi)}</span>`)
          .join('')}
      </div>
      <div class="rad-bar" aria-hidden="true"><div style="width:${pct}%"></div></div>
    </button>`;
}

function filteredRadicals(radicals) {
  const q = state.query.trim().toLowerCase();
  return radicals.filter((r) => {
    if (state.filter === 'progress' && (r.seen === 0 || r.mastered === r.chars.length)) return false;
    if (state.filter === 'mastered' && r.mastered < r.chars.length) return false;
    if (!q) return true;
    return (
      r.radical.toLowerCase().includes(q) ||
      r.name.toLowerCase().includes(q) ||
      r.pinyin.toLowerCase().includes(q) ||
      r.meaning.toLowerCase().includes(q) ||
      r.chars.some((ch) => ch === q)
    );
  });
}

function renderHome() {
  const s = state.stats;
  const t = s?.totals;
  const accuracy = t?.accuracy == null ? '—' : `${Math.round(t.accuracy * 100)}%`;
  const voiceWarning = ttsSupported && !hasChineseVoice();
  app.innerHTML = `
    ${topbar()}
    <main class="home">
      <section class="hero">
        <div class="hero-text">
          <h1><span lang="zh-CN">偏旁部首</span> · Learn by Radicals</h1>
          <p>${heroText(t)}</p>
        </div>
        <div class="hero-actions">
          <button class="btn btn-primary btn-big" data-action="start">Mixed review (10 cards)</button>
          <label class="toggle">
            <span>Matching</span>
            <select data-setting="strictness" aria-label="Pronunciation matching">
              ${STRICTNESS_LEVELS.map(
                (level) => `<option value="${level}" ${level === state.strictness ? 'selected' : ''}>${STRICTNESS_LABELS[level]}</option>`,
              ).join('')}
            </select>
          </label>
          <label class="toggle">
            <span>Time to answer</span>
            <select data-setting="listen-seconds" aria-label="Time to answer">
              ${[...new Set([...LISTEN_SECONDS, state.listenSeconds])]
                .sort((a, b) => a - b)
                .map((n) => `<option value="${n}" ${n === state.listenSeconds ? 'selected' : ''}>${n} seconds</option>`)
                .join('')}
            </select>
          </label>
        </div>
      </section>

      ${recognitionSupported ? '' : `<div class="notice warn" data-testid="unsupported">${esc(speechErrorMessage('unsupported'))}</div>`}
      ${voiceWarning ? '<div class="notice warn">No Chinese text-to-speech voice was found, so correct pronunciations may not play. Install a Chinese (zh-CN) voice in your system settings.</div>' : ''}

      <section class="tiles">
        <div class="tile"><b>${t ? t.radicals : '—'}</b><span>Radicals</span></div>
        <div class="tile"><b>${t ? t.seen : '—'}<small>/${t ? t.characters : '—'}</small></b><span>Characters seen</span></div>
        <div class="tile"><b>${t ? t.mastered : '—'}</b><span>Mastered</span></div>
        <div class="tile"><b>${accuracy}</b><span>Accuracy</span></div>
      </section>

      <section class="panel">
        <div class="panel-head">
          <h2>All radicals (${t ? t.radicals : '…'})</h2>
          <div class="rad-controls">
            <input class="rad-search" type="search" placeholder="Search radical, name, or char…" value="${esc(state.query)}" data-setting="rad-search" aria-label="Search radicals">
            <div class="chips" role="group" aria-label="Filter radicals">
              <button class="chip ${state.filter === 'all' ? 'on' : ''}" data-action="rad-filter" data-filter="all">All</button>
              <button class="chip ${state.filter === 'progress' ? 'on' : ''}" data-action="rad-filter" data-filter="progress">Learning</button>
              <button class="chip ${state.filter === 'mastered' ? 'on' : ''}" data-action="rad-filter" data-filter="mastered">Mastered</button>
            </div>
          </div>
        </div>
        <div class="radicals-grid">
          ${s ? (filteredRadicals(s.radicals).map(radicalCard).join('') || '<p class="muted">No matching radicals.</p>') : '<p class="muted">Loading…</p>'}
        </div>
      </section>

      <p class="device-note">${deviceNote()} Clearing this site's data in your browser deletes it.</p>
    </main>`;
}

// ---------------------------------------------------------------------------
// Practice session
// ---------------------------------------------------------------------------

async function startPractice(radicalId = null, count = 10) {
  unlockAudio();
  try {
    const { session } = await api.startSession(count, radicalId);
    state.practice = {
      id: session.id,
      radicalId,
      size: session.size,
      answered: 0,
      correct: 0,
      card: null,
      phase: 'loading',
      result: null,
      message: '',
      blocked: false,
      listener: null,
    };
    setView('practice');
    await loadNextCard();
  } catch (err) {
    alert(err.message);
  }
}

async function loadNextCard() {
  const p = state.practice;
  p.phase = 'loading';
  p.card = null;
  p.result = null;
  p.message = '';
  renderPractice();
  const data = await api.next(p.id);
  if (state.practice !== p) return;
  if (data.done) {
    state.summary = data;
    renderSummary();
    playComplete();
    return;
  }
  Object.assign(p, { card: data.card, answered: data.session.answered, correct: data.session.correct, phase: 'ready' });
  renderPractice();
}

async function startListeningTurn() {
  const p = state.practice;
  if (p.phase !== 'ready') return;
  unlockAudio();
  window.speechSynthesis?.cancel();
  const card = p.card;
  const turn = { concluded: false, checking: false, pending: false, heard: [] };
  p.turn = turn;
  p.phase = 'listening';
  p.message = '';
  p.liveText = '';
  p.listenStarted = false;
  renderPractice();

  const conclude = (payload) => {
    if (turn.concluded || state.practice !== p || p.turn !== turn) return;
    turn.concluded = true;
    p.listener?.stop();
    submitAnswer(payload);
  };

  const remember = (candidates) => {
    turn.heard = [...new Set([...candidates, ...turn.heard])].slice(0, MAX_HEARD);
  };

  const liveCheck = async () => {
    if (turn.checking) {
      turn.pending = true;
      return;
    }
    turn.checking = true;
    const transcripts = turn.heard;
    try {
      const res = await api.check(p.id, { charId: card.id, transcripts, strictness: state.strictness });
      if (res.correct) conclude({ transcripts });
    } catch {
      // ignore
    } finally {
      turn.checking = false;
      if (turn.pending && !turn.concluded) {
        turn.pending = false;
        liveCheck();
      }
    }
  };

  p.listener = startListening({
    timeoutMs: state.listenSeconds * 1000,
    onStart: () => {
      p.listenStarted = true;
      const bar = app.querySelector('.countdown-fill');
      if (bar) {
        bar.style.animationDuration = `${state.listenSeconds}s`;
        bar.classList.add('running');
      }
    },
    onResult: (candidates) => {
      p.liveText = candidates[0] ?? '';
      const live = app.querySelector('.live-heard');
      if (live) live.textContent = p.liveText ? `Heard: ${p.liveText}` : '';
      remember(candidates);
      liveCheck();
    },
  });

  try {
    const { reason, candidates } = await p.listener.done;
    remember(candidates);
    if (reason === 'timeout') conclude({ transcripts: turn.heard, timedOut: true });
  } catch (err) {
    if (state.practice !== p || turn.concluded) return;
    turn.concluded = true;
    p.phase = 'ready';
    p.message = err.message;
    p.blocked = isFatalSpeechError(err.code);
    renderPractice();
  }
}

async function submitAnswer(payload) {
  const p = state.practice;
  const card = p.card;
  p.phase = 'checking';
  renderPractice();
  let data;
  try {
    data = await api.answer(p.id, { charId: card.id, strictness: state.strictness, ...payload });
  } catch (err) {
    p.phase = 'ready';
    p.message = err.message;
    renderPractice();
    return;
  }
  if (state.practice !== p) return;
  Object.assign(p, {
    phase: 'feedback',
    result: data.result,
    progress: data.progress,
    answered: data.session.answered,
    correct: data.session.correct,
    praise: PRAISE[Math.floor(Math.random() * PRAISE.length)],
  });
  renderPractice();
  if (data.result.correct) {
    await playPass();
  } else {
    await playFail();
    if (state.practice === p) await speakChinese(card.hanzi);
  }
}

function micBlock(p) {
  if (p.phase === 'feedback') return '';
  if (p.phase === 'reveal') {
    return `
      <div class="answer-area">
        <div class="mic-label">Did you say it right?</div>
        <div class="self-check-actions">
          <button class="btn btn-primary" data-action="self-ok">Got it</button>
          <button class="btn btn-danger" data-action="self-miss">Missed it</button>
        </div>
      </div>`;
  }
  if (!recognitionSupported) {
    return `
      <div class="answer-area">
        <button class="btn btn-secondary btn-big" data-action="reveal">Show answer</button>
        <div class="notice warn" role="alert">${esc(speechErrorMessage('unsupported'))}</div>
      </div>`;
  }
  const listening = p.phase === 'listening';
  const busy = p.phase !== 'ready';
  const label = { listening: 'Listening… say the character', checking: 'Checking…', loading: '' }[p.phase] ?? 'Tap to speak';
  return `
    <div class="answer-area">
      <button class="mic ${listening ? 'listening' : ''}" data-action="speak" ${busy ? 'disabled' : ''}
        aria-label="${listening ? 'Listening' : 'Speak the character'}">${ICONS.mic}</button>
      <div class="mic-label" aria-live="polite">${p.blocked && !listening ? 'Tap to try again' : label}</div>
      ${
        listening
          ? `<div class="countdown" aria-hidden="true"><div class="countdown-fill"></div></div>
             <div class="live-heard" lang="zh-CN" aria-live="polite"></div>`
          : `<button class="btn btn-ghost btn-small" data-action="reveal" ${busy ? 'disabled' : ''}>Offline / no mic? Show answer</button>`
      }
      ${p.message ? `<div class="notice ${p.blocked ? 'warn' : ''}" role="alert">${esc(p.message)}</div>` : ''}
    </div>`;
}

function otherReadings(c) {
  const others = (c.readings ?? []).filter((r) => r !== c.pinyin);
  return others.length ? `<div class="readings">also ${others.map(esc).join(' · ')}</div>` : '';
}

function exampleWords(c) {
  if (!c.words) return '';
  const entries = (c.readings ?? [])
    .map((r) => [r, c.words[r]])
    .filter(([, w]) => Boolean(w));
  if (!entries.length) return '';
  if (entries.length === 1 && c.readings.length === 1) {
    return `<div class="words" lang="zh-CN">${esc(entries[0][1])}</div>`;
  }
  return `<div class="words" lang="zh-CN">${entries
    .map(([r, w]) => `<span class="word-item"><span class="word-pinyin">${esc(r)}</span> ${esc(w)}</span>`)
    .join('<span class="word-sep"> · </span>')}</div>`;
}

function feedbackTip(r) {
  const heard = `<b>${esc(r.heardSyllable)}</b>`;
  const standard = `<b>${esc(r.matchedReading)}</b>`;
  let tip = '';
  if (r.correct && r.lenient === 'tone') tip = `Counted! It sounded like ${heard}; the standard tone is ${standard}.`;
  else if (r.correct && r.lenient === 'accent') tip = `Counted! It sounded like ${heard}, close to the standard ${standard}.`;
  else if (r.correct && r.lenient === 'forgiving') tip = `Counted! Close enough — it sounded like ${heard} (standard ${standard}).`;
  else if (r.reason === 'tone') tip = 'So close — the sound was right but the tone was different.';
  else if (r.reason === 'accent') tip = `Close — that sounded like ${heard}. Relaxed matching accepts accents like this.`;
  else if (r.reason === 'forgiving') tip = `Close — that sounded like ${heard}. Forgiving matching accepts beginner pronunciations like this.`;
  return tip ? `<div class="tip" data-testid="tip">${tip}</div>` : '';
}

function feedbackSheet(p) {
  const r = p.result;
  const c = p.card;
  const heard = r.heard
    ? `<div class="heard">You said: <b lang="zh-CN">${esc(r.heard)}</b>${
        r.heardPinyin && r.heardPinyin !== r.heard ? ` <span class="muted">(${esc(r.heardPinyin)})</span>` : ''
      }</div>`
    : '';
  let title = 'Not quite';
  if (r.correct) title = p.praise;
  else if (r.matchType === 'skipped') title = 'Skipped — here’s the answer';
  else if (r.matchType === 'timeout' || r.timedOut) title = 'Time’s up';
  return `
    <div class="sheet ${r.correct ? 'ok' : 'bad'}" role="status">
      <div class="sheet-inner">
        <div class="sheet-icon">${r.correct ? ICONS.check : ICONS.cross}</div>
        <div class="sheet-text">
          <div class="sheet-title">${esc(title)}</div>
          ${heard}
          ${
            r.correct
              ? ''
              : `<div>Correct answer: <b lang="zh-CN">${esc(c.hanzi)}</b> <b>${esc(c.pinyin)}</b> — ${esc(c.meaning)}</div>`
          }
          ${feedbackTip(r)}
        </div>
        <div class="sheet-actions">
          ${r.correct ? '' : `<button class="btn btn-ghost btn-icon" data-action="listen" aria-label="Hear it again">${ICONS.speaker}</button>`}
          <button class="btn ${r.correct ? 'btn-primary' : 'btn-danger'}" data-action="continue">Continue</button>
        </div>
      </div>
    </div>`;
}

function renderPractice() {
  const p = state.practice;
  const c = p.card;
  const r = p.phase === 'feedback' ? p.result : null;
  const revealed = Boolean(r || p.phase === 'reveal');
  const pct = Math.round((p.answered / p.size) * 100);
  const shownPct = p.shownPct ?? pct;

  let body = '<div class="spinner" aria-label="Loading"></div>';
  if (c) {
    const radBadge = c.radical
      ? `<span class="badge rad-pill" lang="zh-CN"><b>${esc(c.radical.radical)}</b> ${esc(c.radical.name)} · ${esc(c.radical.meaning)}</span>`
      : '';
    body = `
      <div class="prompt">
        <div class="prompt-badges">
          ${radBadge}
          ${c.isNew ? '<span class="badge new">New</span>' : `<span class="badge">${levelLabel(c.box)} ${levelDots(c.box)}</span>`}
        </div>
        <h2>Say this character</h2>
      </div>
      <div class="card ${r ? (r.correct ? 'correct' : 'wrong') : ''}">
        <div class="hanzi" lang="zh-CN">${esc(c.hanzi)}</div>
        ${
          revealed
            ? `<div class="pinyin">${esc(c.pinyin)}</div>${otherReadings(c)}<div class="meaning">${esc(c.meaning)}</div>${exampleWords(c)}
               <button class="listen-btn" data-action="listen" aria-label="Play pronunciation">${ICONS.speaker}</button>
               ${r ? `<div class="mark ${r.correct ? 'ok' : 'bad'}" data-testid="mark">${r.correct ? ICONS.check : ICONS.cross}</div>` : ''}`
            : ''
        }
      </div>
      ${micBlock(p)}`;
  }

  app.innerHTML = `
    <div class="practice">
      <div class="practice-top">
        <button class="icon-btn" data-action="exit" aria-label="End session">${ICONS.close}</button>
        <div class="progress-track" style="--p:${shownPct}">
          <div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="${p.size}" aria-valuenow="${p.answered}">
            <div class="progress-fill"></div>
          </div>
          <div class="panda-rider" aria-hidden="true">${PANDA}</div>
        </div>
        <span class="progress-label">${p.answered}/${p.size}</span>
      </div>
      <main class="practice-main">${body}</main>
      ${
        r
          ? feedbackSheet(p)
          : `<footer class="practice-footer"><button class="btn btn-ghost" data-action="skip" ${p.phase === 'ready' ? '' : 'disabled'}>Skip</button></footer>`
      }
    </div>`;

  if (shownPct !== pct) {
    const track = app.querySelector('.progress-track');
    const rider = track.querySelector('.panda-rider');
    void track.offsetWidth;
    track.style.setProperty('--p', pct);
    rider.classList.add('moving');
    setTimeout(() => rider.classList.remove('moving'), 700);
  }
  p.shownPct = pct;

  if (r) app.querySelector('[data-action=continue]')?.focus();
}

function exitPractice() {
  if (state.practice?.turn) state.practice.turn.concluded = true;
  state.practice?.listener?.stop();
  window.speechSynthesis?.cancel();
  showHome();
}

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------

function renderSummary() {
  setView('summary');
  const { session, summary } = state.summary;
  const accuracy = session.answered ? Math.round((session.correct / session.answered) * 100) : 0;
  const cheer = accuracy === 100 ? 'Perfect session!' : accuracy >= 70 ? 'Great work!' : 'Keep practicing!';
  app.innerHTML = `
    <main class="summary">
      <div class="summary-card">
        <div class="summary-score" style="--pct:${accuracy}"><span>${accuracy}%</span></div>
        <h1>${cheer}</h1>
        <p class="muted">${session.correct} of ${session.answered} characters correct</p>
        <ul class="results">
          ${summary
            .map(
              (a) => `<li class="${a.correct ? 'ok' : 'bad'}">
                <span class="r-hanzi" lang="zh-CN">${esc(a.hanzi)}</span>
                <span class="r-pinyin">${esc(a.pinyin)}</span>
                <span class="r-meaning muted">${esc(a.meaning)}</span>
                <span class="r-mark">${a.correct ? ICONS.check : ICONS.cross}</span>
              </li>`,
            )
            .join('')}
        </ul>
        <div class="summary-actions">
          <button class="btn btn-primary" data-action="practice-again">Practice again</button>
          <button class="btn btn-ghost" data-action="home">Back to radicals</button>
        </div>
      </div>
    </main>`;
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

const actions = {
  start: () => startPractice(null, 10),
  'practice-radical': (el) => startPractice(el.dataset.radical, Number(el.dataset.count) || 10),
  'practice-again': () => startPractice(state.practice?.radicalId ?? null, state.practice?.size ?? 10),
  'rad-filter': (el) => {
    state.filter = el.dataset.filter;
    renderHome();
  },
  home: () => showHome(),
  exit: () => exitPractice(),
  speak: () => startListeningTurn(),
  listen: () => {
    if (state.practice?.phase === 'feedback' || state.practice?.phase === 'reveal') {
      speakChinese(state.practice.card.hanzi);
    }
  },
  reveal: () => {
    const p = state.practice;
    if (!p || p.phase !== 'ready' || !p.card) return;
    unlockAudio();
    p.phase = 'reveal';
    renderPractice();
    speakChinese(p.card.hanzi);
  },
  'self-ok': () => {
    if (state.practice?.phase !== 'reveal') return;
    unlockAudio();
    submitAnswer({ selfAssessed: true, correct: true });
  },
  'self-miss': () => {
    if (state.practice?.phase !== 'reveal') return;
    unlockAudio();
    submitAnswer({ selfAssessed: true, correct: false });
  },
  skip: () => {
    if (state.practice?.phase !== 'ready') return;
    unlockAudio();
    submitAnswer({ skipped: true });
  },
  continue: () => {
    window.speechSynthesis?.cancel();
    loadNextCard().catch((err) => alert(err.message));
  },
};

app.addEventListener('click', (event) => {
  const el = event.target.closest('[data-action]');
  if (!el || el.disabled) return;
  actions[el.dataset.action]?.(el, event);
});

app.addEventListener('input', (event) => {
  if (event.target.dataset.setting === 'rad-search') {
    state.query = event.target.value;
    const grid = app.querySelector('.radicals-grid');
    if (grid && state.stats) {
      grid.innerHTML = filteredRadicals(state.stats.radicals).map(radicalCard).join('') || '<p class="muted">No matching radicals.</p>';
    }
  }
});

app.addEventListener('change', (event) => {
  if (event.target.dataset.setting === 'strictness') {
    state.strictness = event.target.value;
    localStorage.setItem('hzr.strictness', state.strictness);
  }
  if (event.target.dataset.setting === 'listen-seconds') {
    state.listenSeconds = Number(event.target.value) || DEFAULT_LISTEN_SECONDS;
    localStorage.setItem('hzr.listenSeconds', String(state.listenSeconds));
  }
});

document.addEventListener('keydown', (event) => {
  if (state.view !== 'practice' || event.target.matches('input, textarea')) return;
  const p = state.practice;
  if (event.code === 'Space' && event.target.closest('button')) return;
  if (event.code === 'Space' && p.phase === 'ready' && recognitionSupported) {
    event.preventDefault();
    startListeningTurn();
  } else if (event.key === 'Enter' && p.phase === 'feedback') {
    event.preventDefault();
    actions.continue();
  }
});

showHome();
