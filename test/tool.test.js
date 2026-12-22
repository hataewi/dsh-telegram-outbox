import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as plugin from '../index.js';
import {
  createTelegramTool,
  normaliseChatId,
  resolveRecipient,
  TOKEN_REF,
  CHAT_ID_REF,
} from '../lib/tool.js';
import { MAX_MESSAGE_UNITS } from '../lib/message.js';

const TOKEN = '123456:test-token';
const CHAT_ID = 987654321;

function credentialStore(values) {
  return {
    async resolve(ref) {
      return values.has(ref) ? { value: values.get(ref) } : undefined;
    },
  };
}

function fakeClient(handler) {
  const calls = [];
  return {
    calls,
    async sendMessage(request) {
      calls.push(request);
      return handler(request, calls.length);
    },
  };
}

function baseValues() {
  return new Map([
    [TOKEN_REF, TOKEN],
    [CHAT_ID_REF, String(CHAT_ID)],
  ]);
}

test('exports the plugin contract and schema defaults', () => {
  assert.equal(plugin.name, 'telegram-outbox');
  assert.deepEqual(plugin.inject, ['tools', 'credentials']);
  assert.equal(typeof plugin.apply, 'function');
  const defaults = plugin.Config({});
  assert.equal(defaults.chatId, 0);
  assert.equal(defaults.tokenRef, 'TELEGRAM_BOT_TOKEN');
  assert.ok(Array.isArray(defaults.apiHosts) && defaults.apiHosts.includes('api.telegram.org'));
  assert.equal(plugin.Config({ tokenRef: 'CUSTOM_TOKEN' }).tokenRef, 'CUSTOM_TOKEN');
  assert.equal(plugin.Config({ chatId: -1001234567890 }).chatId, -1001234567890);
  assert.throws(() => plugin.Config({ tokenRef: 'not a ref' }), /pattern|match regexp/i);
  assert.throws(() => plugin.Config({ chatId: '42' }), /number/i);
  assert.throws(() => plugin.Config({ chatId: 1.5 }), /multiple of 1/i);
  assert.throws(() => plugin.Config({ chatId: Number.NaN }), /multiple of 1/i);
});

test('apply registers telegram_send with the expected schema', () => {
  const tools = [];
  const ctx = {
    tools: { register(tool) { tools.push(tool); } },
    credentials: credentialStore(baseValues()),
  };
  plugin.apply(ctx, { chatId: CHAT_ID, tokenRef: TOKEN_REF, apiHosts: ['api.telegram.org'] });
  assert.equal(tools.length, 1);
  const tool = tools[0];
  assert.equal(tool.name, 'telegram_send');
  assert.equal(tool.host, 'independent');
  assert.deepEqual(tool.parameters.required, ['text']);
  assert.equal(tool.parameters.additionalProperties, false);
  assert.equal(tool.parameters.properties.text.type, 'string');
  assert.equal(tool.parameters.properties.silent.type, 'boolean');
  assert.deepEqual(tool.output.schema.required, ['messageIds']);
  assert.match(tool.description, /One-way notification only/i);
  assert.match(tool.description, /recipient is fixed/i);
  assert.match(tool.output.render({}, { messageIds: [5, 6] })[0].text, /message_id: 5, 6/);
});

test('normaliseChatId accepts safe integers and numeric strings, rejects unset values', () => {
  assert.equal(normaliseChatId(42), 42);
  assert.equal(normaliseChatId(-1001234567890), -1001234567890);
  assert.equal(normaliseChatId(' 987654321 '), 987654321);
  for (const value of [0, '0', '', ' ', 'abc', 1.5, NaN, Infinity, null, undefined, {}]) {
    assert.equal(normaliseChatId(value), undefined, String(value));
  }
});

test('resolveRecipient prefers explicit config and falls back to TELEGRAM_CHAT_ID', async () => {
  const credentials = credentialStore(new Map([[CHAT_ID_REF, String(CHAT_ID)]]));
  assert.equal(await resolveRecipient({ credentials, chatId: 42 }), 42);
  assert.equal(await resolveRecipient({ credentials, chatId: 0 }), CHAT_ID);
  assert.equal(await resolveRecipient({ credentials, chatId: undefined }), CHAT_ID);
  assert.equal(await resolveRecipient({ credentials: credentialStore(new Map()), chatId: 0 }), undefined);
});

test('an invalid chatId is rejected instead of silently falling back to a credential', async () => {
  const credentials = credentialStore(new Map([[CHAT_ID_REF, String(CHAT_ID)]]));
  for (const chatId of [1.5, Number.MAX_SAFE_INTEGER + 1, '42', NaN, Infinity]) {
    await assert.rejects(
      resolveRecipient({ credentials, chatId }),
      /Invalid Telegram outbox configuration: "chatId" must be a safe integer/,
    );
  }
});

test('apply rejects a non-safe-integer chatId that passes the numeric step check', () => {
  const ctx = {
    tools: { register() {} },
    credentials: credentialStore(baseValues()),
  };
  assert.throws(
    () => plugin.apply(ctx, { chatId: Number.MAX_SAFE_INTEGER + 1, tokenRef: TOKEN_REF }),
    /Invalid Telegram outbox configuration: "chatId" must be a safe integer/,
  );
});

test('sends plain text to the configured chat and returns message ids', async () => {
  const client = fakeClient(() => ({ message_id: 11 }));
  const tool = createTelegramTool({
    credentials: credentialStore(baseValues()),
    config: { chatId: 42, tokenRef: TOKEN_REF },
    client,
  });
  const result = await tool.execute({ text: 'Hello & <world> 😀', silent: true }, { signal: undefined });
  assert.deepEqual(result, { messageIds: [11] });
  assert.equal(client.calls.length, 1);
  assert.deepEqual(client.calls[0], {
    token: TOKEN,
    chatId: 42,
    text: 'Hello & <world> 😀',
    silent: true,
    signal: undefined,
  });
});

test('uses the TELEGRAM_CHAT_ID credential when no chatId is configured', async () => {
  const client = fakeClient(() => ({ message_id: 12 }));
  const tool = createTelegramTool({
    credentials: credentialStore(baseValues()),
    config: { chatId: 0, tokenRef: TOKEN_REF },
    client,
  });
  assert.deepEqual(await tool.execute({ text: 'hello' }, {}), { messageIds: [12] });
  assert.equal(client.calls[0].chatId, CHAT_ID);
  assert.equal(client.calls[0].silent, false);
});

test('a missing recipient produces an actionable error without calling the API', async () => {
  const client = fakeClient(() => ({ message_id: 1 }));
  const tool = createTelegramTool({
    credentials: credentialStore(new Map([[TOKEN_REF, TOKEN]])),
    config: { chatId: 0, tokenRef: TOKEN_REF },
    client,
  });
  await assert.rejects(tool.execute({ text: 'hello' }, {}), /recipient is not configured.*chatId.*TELEGRAM_CHAT_ID/s);
  assert.equal(client.calls.length, 0);
});

test('a fractional config chatId is rejected by the tool even when direct construction bypasses the schema', async () => {
  const client = fakeClient(() => ({ message_id: 1 }));
  const tool = createTelegramTool({
    credentials: credentialStore(baseValues()),
    config: { chatId: 1.5, tokenRef: TOKEN_REF },
    client,
  });
  await assert.rejects(
    tool.execute({ text: 'hello' }, {}),
    /Invalid Telegram outbox configuration: "chatId" must be a safe integer/,
  );
  assert.equal(client.calls.length, 0);
});

test('a missing or malformed bot token is rejected before any request', async () => {
  const client = fakeClient(() => ({ message_id: 1 }));
  for (const [value, expected] of [
    [undefined, /bot token is not configured/],
    ['', /bot token is not configured/],
    ['not-a-token', /does not contain a valid Telegram bot token/],
  ]) {
    const values = baseValues();
    if (value === undefined) values.delete(TOKEN_REF);
    else values.set(TOKEN_REF, value);
    const tool = createTelegramTool({
      credentials: credentialStore(values),
      config: { chatId: CHAT_ID, tokenRef: TOKEN_REF },
      client,
    });
    await assert.rejects(tool.execute({ text: 'hello' }, {}), expected);
  }
  assert.equal(client.calls.length, 0);
});

test('rejects empty, whitespace-only, and non-string text before any request', async () => {
  const client = fakeClient(() => ({ message_id: 1 }));
  const tool = createTelegramTool({
    credentials: credentialStore(baseValues()),
    config: { chatId: CHAT_ID, tokenRef: TOKEN_REF },
    client,
  });
  for (const text of ['', ' \n\t ', null, 42]) {
    await assert.rejects(tool.execute({ text }, {}), /must not be empty/);
  }
  assert.equal(client.calls.length, 0);
});

test('splits a long message into consecutive calls and joins exactly to the original', async () => {
  const text = ('Строка с текстом и эмодзи 😀. '.repeat(180)) + 'Конец.';
  let nextId = 100;
  const client = fakeClient(() => ({ message_id: nextId++ }));
  const tool = createTelegramTool({
    credentials: credentialStore(baseValues()),
    config: { chatId: CHAT_ID, tokenRef: TOKEN_REF },
    client,
  });
  const result = await tool.execute({ text }, {});
  assert.ok(client.calls.length > 1);
  assert.equal(client.calls.map((call) => call.text).join(''), text);
  for (const call of client.calls) assert.ok(call.text.length <= MAX_MESSAGE_UNITS);
  assert.equal(result.messageIds.length, client.calls.length);
  assert.deepEqual(result.messageIds, Array.from({ length: client.calls.length }, (_, i) => 100 + i));
});

test('a partial delivery failure reports how many parts were already sent', async () => {
  const text = 'word '.repeat(1500);
  const client = fakeClient((_request, index) => {
    if (index === 1) return { message_id: 77 };
    throw new Error('Telegram delivery failed. connection lost');
  });
  const tool = createTelegramTool({
    credentials: credentialStore(baseValues()),
    config: { chatId: CHAT_ID, tokenRef: TOKEN_REF },
    client,
  });
  await assert.rejects(tool.execute({ text }, {}), (error) => {
    assert.match(error.message, /not confirmed after 1 of \d+ parts were sent/);
    assert.match(error.message, /message_id: 77/);
    assert.ok(!error.message.includes(TOKEN));
    return true;
  });
  assert.ok(client.calls.length >= 2);
});

test('an abort during a later part preserves AbortError and the partial delivery report', async () => {
  const text = 'word '.repeat(1500);
  const client = fakeClient((_request, index) => {
    if (index === 1) return { message_id: 78 };
    const error = new Error('cancelled');
    error.name = 'AbortError';
    throw error;
  });
  const tool = createTelegramTool({
    credentials: credentialStore(baseValues()),
    config: { chatId: CHAT_ID, tokenRef: TOKEN_REF },
    client,
  });
  await assert.rejects(tool.execute({ text }, {}), (error) => {
    assert.equal(error.name, 'AbortError');
    assert.match(error.message, /aborted after 1 of \d+ parts were sent/);
    assert.match(error.message, /message_id: 78/);
    return true;
  });
});

test('an unexpected API result is an error and never silently succeeds', async () => {
  const client = fakeClient(() => ({}));
  const tool = createTelegramTool({
    credentials: credentialStore(baseValues()),
    config: { chatId: CHAT_ID, tokenRef: TOKEN_REF },
    client,
  });
  await assert.rejects(tool.execute({ text: 'hello' }, {}), /Telegram delivery was not confirmed\. Telegram API returned an unexpected sendMessage result/);
});

test('an API rejection is reported as rejected, not as an unconfirmed delivery', async () => {
  const client = fakeClient(() => {
    const error = new Error('Telegram API sendMessage failed: Bad Request (code 400)');
    error.apiError = true;
    throw error;
  });
  const tool = createTelegramTool({
    credentials: credentialStore(baseValues()),
    config: { chatId: CHAT_ID, tokenRef: TOKEN_REF },
    client,
  });
  await assert.rejects(
    tool.execute({ text: 'hello' }, {}),
    /Telegram API rejected the message\. Telegram API sendMessage failed: Bad Request/,
  );
});
