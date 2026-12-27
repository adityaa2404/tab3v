import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const script = readFileSync(new URL('../../public/tablet/app.js', import.meta.url), 'utf8');

function gesture({ x = -50, y = 0, multiTouch = false, target = null, selection = '', consumed = true, allowLinkSwipes = false } = {}) {
  const listeners = {};
  const directions = [];
  let prevented = false;
  const window = { getSelection: () => selection };
  const surface = { addEventListener: (name, listener) => { listeners[name] = listener; } };
  runInNewContext(script, { window });
  window.StudyDeck.bindSwipe(surface, (direction) => {
    directions.push(direction);
    return consumed;
  }, allowLinkSwipes);
  listeners.touchstart({ target: target || surface, touches: [{ identifier: 1, clientX: 0, clientY: 0 }] });
  if (multiTouch) listeners.touchmove({ touches: [{ identifier: 1 }, { identifier: 2 }] });
  listeners.touchend({
    touches: [],
    changedTouches: [{ identifier: 1, clientX: x, clientY: y }],
    cancelable: true,
    preventDefault: () => { prevented = true; },
  });
  return { directions, prevented };
}

test('horizontal swipes meet the minimum distance and report direction', () => {
  assert.deepEqual(gesture(), { directions: [1], prevented: true });
  assert.deepEqual(gesture({ x: 75, y: 49 }), { directions: [-1], prevented: true });
});

test('short, vertical, diagonal, multi-touch, selection and input gestures do not switch panels', () => {
  for (const input of [
    { x: -49 }, { x: -20, y: 80 }, { x: 75, y: 50 }, { multiTouch: true },
    { selection: 'selected text' }, { target: { nodeName: 'INPUT' } }, { target: { nodeName: 'A' } },
  ]) {
    assert.deepEqual(gesture(input), { directions: [], prevented: false });
  }
});

test('an unavailable panel leaves the browser default behavior alone', () => {
  assert.deepEqual(gesture({ consumed: false }), { directions: [1], prevented: false });
});

test('the console can handle a swipe that starts on a launcher link', () => {
  assert.deepEqual(gesture({ target: { nodeName: 'A' }, allowLinkSwipes: true }), { directions: [1], prevented: true });
});
