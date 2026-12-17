// English mode: every fixed string of the curriculum must be English, and the structure (chapters,
// missions, beats) must be the same in both languages. Text built at run time is checked in the browser.
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.CC_LANG = 'en';
const { CHAPTERS, PARTS } = await import('../src/game/content/index.js');
const { LANG } = await import('../src/i18n.js');

const ARABIC = /[\u0600-\u06FF]/;

function strings(o, path, out, seen = new Set(), d = 0) {
  if (o == null || d > 14) return out;
  if (typeof o === 'string') { if (ARABIC.test(o)) out.push(`${path}: ${o.slice(0, 80)}`); return out; }
  if (typeof o !== 'object' || seen.has(o)) return out;
  seen.add(o);
  for (const [k, v] of Object.entries(o)) strings(v, `${path}.${k}`, out, seen, d + 1);
  return out;
}

test('the language switch reads CC_LANG', () => assert.equal(LANG, 'en'));

test('no Arabic left in English mode (fixed strings of every chapter)', () => {
  const left = strings(PARTS, 'PARTS', []);
  for (const c of CHAPTERS) strings(c, c.id, left);
  assert.deepEqual(left.slice(0, 20), [], `${left.length} Arabic strings in English mode`);
});
