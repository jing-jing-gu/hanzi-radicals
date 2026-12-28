import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CHARACTERS, RADICALS } from '../public/js/lib/radicals-data.js';
import { createBackend, createMemoryStorage } from '../public/js/lib/backend.js';
import { parseSyllable } from '../public/js/lib/pinyin.js';

const backend = (storage = createMemoryStorage()) => createBackend({ storage, rand: () => 0.99 });

describe('radicals deck', () => {
  it('has 30 radicals with 10 characters each, all with readings, meanings and words', () => {
    assert.equal(RADICALS.length, 30);
    assert.equal(CHARACTERS.length, 300);
    for (const r of RADICALS) {
      assert.equal(r.chars.length, 10, `${r.radical} has 10 chars`);
      assert.ok(r.name && r.pinyin && r.meaning);
    }
    for (const c of CHARACTERS) {
      assert.ok(c.meaning, `${c.hanzi} has meaning`);
      assert.ok(c.words && Object.keys(c.words).length > 0, `${c.hanzi} has example words`);
      for (const r of c.readings) {
        assert.ok(parseSyllable(r, { bareIsNeutral: true }), `${c.hanzi}: ${r} parses`);
      }
    }
  });
});

describe('radicals backend', () => {
  it('runs a 10-card session for a specific radical and tracks progress locally', async () => {
    const api = backend();
    const { session } = await api.startSession(10, 'shui');
    assert.equal(session.radicalId, 'shui');
    assert.equal(session.size, 10);

    const first = await api.next(session.id);
    assert.equal(first.card.radical.id, 'shui');
    assert.equal(first.card.hanzi, '河');

    const res = await api.answer(session.id, { charId: first.card.id, transcripts: ['河'] });
    assert.equal(res.result.correct, true);

    const stats = await api.stats();
    const shui = stats.radicals.find((r) => r.id === 'shui');
    assert.equal(shui.seen, 1);
  });

  it('supports offline self-assessed answers', async () => {
    const api = backend();
    const { session } = await api.startSession(2, 'ren');
    const first = await api.next(session.id);
    const ok = await api.answer(session.id, { charId: first.card.id, selfAssessed: true, correct: true });
    assert.equal(ok.result.correct, true);
    assert.equal(ok.result.matchType, 'self');
  });
});
