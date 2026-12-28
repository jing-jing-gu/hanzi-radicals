import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CHARACTERS, RADICALS } from '../public/js/lib/radicals-data.js';
import { createBackend, createMemoryStorage } from '../public/js/lib/backend.js';
import { parseSyllable } from '../public/js/lib/pinyin.js';

const backend = (storage = createMemoryStorage()) => createBackend({ storage, rand: () => 0.99 });

describe('radicals deck', () => {
  it('has all 213 standard radicals with 1-10 characters each, readings, meanings and words', () => {
    assert.equal(RADICALS.length, 213);
    assert.ok(CHARACTERS.length > 1500);
    for (const r of RADICALS) {
      assert.ok(r.chars.length >= 1 && r.chars.length <= 10, `${r.radical} has 1-10 chars`);
      assert.ok(r.name && r.pinyin && r.meaning);
    }
    for (const c of CHARACTERS) {
      assert.ok(c.meaning, `${c.hanzi} has meaning`);
      for (const r of c.readings) {
        assert.ok(parseSyllable(r, { bareIsNeutral: true }), `${c.hanzi}: ${r} parses`);
      }
    }
  });
});

describe('radicals backend', () => {
  it('runs a 10-card session for a specific radical and tracks progress locally', async () => {
    const api = backend();
    const { session } = await api.startSession(10, 'r085');
    assert.equal(session.radicalId, 'r085');
    assert.equal(session.size, 10);

    const first = await api.next(session.id);
    assert.equal(first.card.radical.id, 'r085');

    const res = await api.answer(session.id, { charId: first.card.id, transcripts: [first.card.hanzi] });
    assert.equal(res.result.correct, true);

    const stats = await api.stats();
    const shui = stats.radicals.find((r) => r.id === 'r085');
    assert.equal(shui.seen, 1);
  });

  it('supports offline self-assessed answers', async () => {
    const api = backend();
    const { session } = await api.startSession(2, 'r009');
    const first = await api.next(session.id);
    const ok = await api.answer(session.id, { charId: first.card.id, selfAssessed: true, correct: true });
    assert.equal(ok.result.correct, true);
    assert.equal(ok.result.matchType, 'self');
  });
});
