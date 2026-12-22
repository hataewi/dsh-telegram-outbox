import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import {
  TelegramClient,
  DEFAULT_API_HOSTS,
  normaliseHosts,
  encodeParams,
} from '../lib/telegram-api.js';

const TOKEN = '123456:test-token';

function methodOf(options) {
  return /^\/bot[^/]+\/([^/?]+)/.exec(options.path)?.[1];
}

function replyJson(onResponse, payload, statusCode = 200) {
  const res = new Readable({ read() {} });
  res.statusCode = statusCode;
  queueMicrotask(() => {
    res.push(JSON.stringify(payload));
    res.push(null);
  });
  onResponse(res);
}

function networkError(code = 'ECONNREFUSED') {
  return Object.assign(new Error('connect ' + code), { code });
}

function createFakeRequest(handler) {
  const calls = [];
  function request(options, onResponse) {
    const req = new EventEmitter();
    const call = {
      options,
      method: methodOf(options),
      payload: undefined,
      timeoutMs: undefined,
      onTimeout: undefined,
      destroyed: false,
    };
    calls.push(call);
    req.setTimeout = (ms, callback) => {
      call.timeoutMs = ms;
      call.onTimeout = callback;
      return req;
    };
    req.destroy = () => {
      call.destroyed = true;
      return req;
    };
    req.end = (payload) => {
      call.payload = payload;
      queueMicrotask(() => handler({ req, call, onResponse, calls }));
      return req;
    };
    return req;
  }
  return { request, calls };
}

test('normaliseHosts trims, deduplicates, and falls back to defaults', () => {
  assert.deepEqual(normaliseHosts([' api.telegram.org ', 'api.telegram.org', 'alt.test', '', 42]), ['api.telegram.org', 'alt.test']);
  assert.deepEqual(normaliseHosts([]), [...DEFAULT_API_HOSTS]);
  assert.deepEqual(normaliseHosts(undefined), [...DEFAULT_API_HOSTS]);
  assert.ok(Object.isFrozen(DEFAULT_API_HOSTS));
});

test('encodeParams keeps unicode text and omits undefined values', () => {
  const payload = new URLSearchParams(encodeParams({ chat_id: -100123, text: 'Привет 😀 & <ok>', disable_notification: undefined }));
  assert.equal(payload.get('chat_id'), '-100123');
  assert.equal(payload.get('text'), 'Привет 😀 & <ok>');
  assert.equal(payload.has('disable_notification'), false);
});

test('probes past an unreachable hostname, then caches the working route', async () => {
  const fake = createFakeRequest(({ req, call, onResponse }) => {
    if (call.options.host === 'api.telegram.org') {
      req.emit('error', networkError());
    } else if (call.method === 'getMe') {
      replyJson(onResponse, { ok: true, result: { id: 123 } });
    } else {
      replyJson(onResponse, { ok: true, result: { message_id: 42 } });
    }
  });
  const client = new TelegramClient({ hosts: ['api.telegram.org', 'alt.test'], request: fake.request });

  const first = await client.sendMessage({ token: TOKEN, chatId: 42, text: 'Привет 😀', silent: true });
  assert.deepEqual(first, { message_id: 42 });
  assert.deepEqual(fake.calls.map((call) => [call.options.host, call.method]), [
    ['api.telegram.org', 'getMe'],
    ['alt.test', 'getMe'],
    ['alt.test', 'sendMessage'],
  ]);

  const send = fake.calls[2];
  assert.equal(send.options.method, 'POST');
  assert.equal(send.options.host, 'alt.test');
  assert.equal(send.options.servername, 'api.telegram.org');
  assert.equal(send.options.headers.Host, 'api.telegram.org');
  const params = new URLSearchParams(send.payload);
  assert.equal(params.get('chat_id'), '42');
  assert.equal(params.get('text'), 'Привет 😀');
  assert.equal(params.get('disable_notification'), 'true');

  await client.sendMessage({ token: TOKEN, chatId: 42, text: 'second' });
  assert.deepEqual(fake.calls.slice(3).map((call) => [call.options.host, call.method]), [['alt.test', 'sendMessage']]);
  assert.equal(new URLSearchParams(fake.calls[3].payload).has('disable_notification'), false);
});

test('a network failure while sending is not retried on another address', async () => {
  let sendAttempts = 0;
  const fake = createFakeRequest(({ req, call, onResponse }) => {
    if (call.method === 'getMe') {
      replyJson(onResponse, { ok: true, result: { id: 123 } });
    } else if (++sendAttempts === 1) {
      req.emit('error', networkError('ECONNRESET'));
    } else {
      replyJson(onResponse, { ok: true, result: { message_id: 7 } });
    }
  });
  const client = new TelegramClient({ hosts: ['one.test', 'two.test'], request: fake.request });

  await assert.rejects(
    client.sendMessage({ token: TOKEN, chatId: 42, text: 'one' }),
    /ECONNRESET/,
  );
  assert.equal(fake.calls.filter((call) => call.method === 'sendMessage').length, 1);
  assert.equal(fake.calls[1].options.host, 'one.test');

  const retry = await client.sendMessage({ token: TOKEN, chatId: 42, text: 'one' });
  assert.deepEqual(retry, { message_id: 7 });
  assert.deepEqual(fake.calls.map((call) => call.method), ['getMe', 'sendMessage', 'getMe', 'sendMessage']);
  assert.ok(fake.calls.every((call) => call.options.host === 'one.test'));
});

test('an API error during probing is final and is not retried on another address', async () => {
  const fake = createFakeRequest(({ onResponse }) => {
    replyJson(onResponse, { ok: false, error_code: 401, description: 'Unauthorized' });
  });
  const client = new TelegramClient({ hosts: ['one.test', 'two.test'], request: fake.request });
  await assert.rejects(
    client.sendMessage({ token: 'bad-token', chatId: 42, text: 'hello' }),
    /Telegram API getMe failed: Unauthorized \(code 401\)/,
  );
  assert.equal(fake.calls.length, 1);
  assert.equal(fake.calls[0].method, 'getMe');
});

test('an API error during sending does not resend the message', async () => {
  const fake = createFakeRequest(({ call, onResponse }) => {
    if (call.method === 'getMe') replyJson(onResponse, { ok: true, result: { id: 123 } });
    else replyJson(onResponse, { ok: false, error_code: 429, description: 'Too Many Requests', parameters: { retry_after: 5 } });
  });
  const client = new TelegramClient({ hosts: ['one.test', 'two.test'], request: fake.request });
  await assert.rejects(
    client.sendMessage({ token: TOKEN, chatId: 42, text: 'hello' }),
    /Too Many Requests \(code 429\)/,
  );
  assert.deepEqual(fake.calls.map((call) => call.method), ['getMe', 'sendMessage']);
});

test('a timed-out probe moves on to the next address', async () => {
  const fake = createFakeRequest(({ call, onResponse }) => {
    if (call.options.host === 'slow.test') {
      queueMicrotask(() => call.onTimeout());
    } else if (call.method === 'getMe') {
      replyJson(onResponse, { ok: true, result: { id: 123 } });
    } else {
      replyJson(onResponse, { ok: true, result: { message_id: 8 } });
    }
  });
  const client = new TelegramClient({
    hosts: ['slow.test', 'fast.test'],
    request: fake.request,
    probeTimeoutMs: 10,
  });
  const result = await client.sendMessage({ token: TOKEN, chatId: 42, text: 'hello' });
  assert.deepEqual(result, { message_id: 8 });
  assert.deepEqual(fake.calls.map((call) => [call.options.host, call.method]), [
    ['slow.test', 'getMe'],
    ['fast.test', 'getMe'],
    ['fast.test', 'sendMessage'],
  ]);
  assert.equal(fake.calls[0].timeoutMs, 10);
  assert.equal(fake.calls[0].destroyed, true);
});

test('an abort signal rejects with AbortError and destroys the request', async () => {
  const fake = createFakeRequest(() => {});
  const client = new TelegramClient({ hosts: ['one.test'], request: fake.request });
  const controller = new AbortController();
  const pending = client.sendMessage({ token: TOKEN, chatId: 42, text: 'hello', signal: controller.signal });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(fake.calls.length, 1);
  controller.abort();
  await assert.rejects(pending, (error) => error.name === 'AbortError');
  assert.equal(fake.calls[0].destroyed, true);
});

test('an already-aborted signal never opens a request', async () => {
  const fake = createFakeRequest(() => {});
  const client = new TelegramClient({ hosts: ['one.test'], request: fake.request });
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    client.sendMessage({ token: TOKEN, chatId: 42, text: 'hello', signal: controller.signal }),
    (error) => error.name === 'AbortError',
  );
  assert.equal(fake.calls.length, 0);
});

test('an unreachable network produces one clear error without addresses or token', async () => {
  const fake = createFakeRequest(({ req }) => {
    req.emit('error', networkError('ETIMEDOUT'));
  });
  const client = new TelegramClient({ hosts: ['one.test', 'two.test'], request: fake.request });
  await assert.rejects(
    client.sendMessage({ token: TOKEN, chatId: 42, text: 'hello' }),
    (error) => /unreachable on all configured addresses/.test(error.message)
      && error.code === 'ETIMEDOUT'
      && !error.message.includes(TOKEN),
  );
  assert.deepEqual(fake.calls.map((call) => call.method), ['getMe', 'getMe']);
});
