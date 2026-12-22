import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitMessage, MAX_MESSAGE_UNITS } from '../lib/message.js';

test('returns short and exactly-at-limit messages unchanged', () => {
  const exact = 'a'.repeat(MAX_MESSAGE_UNITS);
  assert.deepEqual(splitMessage('hello'), ['hello']);
  assert.deepEqual(splitMessage(exact), [exact]);
  assert.deepEqual(splitMessage(''), ['']);
});

test('splits long text without losing a single character', () => {
  const text = ('Alpha beta gamma delta epsilon zeta eta theta. '.repeat(260)) + 'The end.';
  const parts = splitMessage(text);
  assert.ok(parts.length > 1);
  for (const part of parts) assert.ok(part.length <= MAX_MESSAGE_UNITS);
  assert.equal(parts.join(''), text);
});

test('prefers a newline close to the end of a part', () => {
  const first = 'a'.repeat(3500) + '\n' + 'b'.repeat(3000);
  const parts = splitMessage(first);
  assert.equal(parts[0].length, 3501);
  assert.ok(parts[0].endsWith('\n'));
  assert.equal(parts.join(''), first);
});

test('prefers whitespace when there is no suitable newline', () => {
  const text = 'a'.repeat(3500) + ' ' + 'b'.repeat(3000);
  const parts = splitMessage(text);
  assert.equal(parts[0].length, 3501);
  assert.ok(parts[0].endsWith(' '));
  assert.equal(parts.join(''), text);
});

test('hard-splits a long run with no whitespace', () => {
  const text = 'x'.repeat(MAX_MESSAGE_UNITS * 2 + 7);
  const parts = splitMessage(text);
  assert.deepEqual(parts.map((part) => part.length), [MAX_MESSAGE_UNITS, MAX_MESSAGE_UNITS, 7]);
  assert.equal(parts.join(''), text);
});

test('never splits a surrogate pair', () => {
  const emoji = '😀';
  const parts = splitMessage(emoji.repeat(3000));
  assert.ok(parts.length > 1);
  for (const part of parts) {
    assert.ok(part.length <= MAX_MESSAGE_UNITS);
    assert.equal(part.length % 2, 0);
    assert.equal(part.isWellFormed(), true);
  }
  assert.equal(parts.join(''), emoji.repeat(3000));
});

test('handles a custom limit at a code-point boundary', () => {
  const parts = splitMessage('ab😀cd', 4);
  assert.deepEqual(parts, ['ab😀', 'cd']);
  for (const part of parts) assert.ok(part.length <= 4);
});

test('rejects invalid inputs', () => {
  assert.throws(() => splitMessage(null), /must be a string/);
  assert.throws(() => splitMessage('abc', 1), /at least 2/);
  assert.throws(() => splitMessage('abc', 2.5), /integer/);
});
