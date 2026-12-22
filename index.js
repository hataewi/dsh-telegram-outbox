import Schema from '@deepseek-ai/schemastery';
import { TelegramClient, DEFAULT_API_HOSTS, normaliseHosts } from './lib/telegram-api.js';
import { createTelegramTool, TOKEN_REF } from './lib/tool.js';

export const name = 'telegram-outbox';
export const inject = ['tools', 'credentials'];

/**
 * Plugin configuration. The bot token is deliberately not a configuration
 * field: it belongs in the DSH credential named by `tokenRef`.
 */
export const Config = Schema.object({
  /** Numeric Telegram chat id that receives every message. Zero means unset. */
  chatId: Schema.number()
    .step(1)
    .default(0),
  /** DSH credential reference that holds the BotFather token. */
  tokenRef: Schema.string()
    .pattern(/^[A-Z_][A-Z0-9_]*$/)
    .default(TOKEN_REF),
  /** Bot API addresses to try, in order, during endpoint selection. */
  apiHosts: Schema.array(Schema.string()).default([...DEFAULT_API_HOSTS]),
});

/**
 * Register the one-way `telegram_send` tool.
 * @param {object} ctx - Cordis host context.
 * @param {object} [rawConfig] - Loaded and schema-validated plugin config.
 */
export function apply(ctx, rawConfig = {}) {
  const config = Config(rawConfig ?? {});
  if (!Number.isSafeInteger(config.chatId)) {
    throw new Error('Invalid Telegram outbox configuration: "chatId" must be a safe integer (0 means unset).');
  }
  const hosts = normaliseHosts(config.apiHosts);
  const client = new TelegramClient({ hosts });
  ctx.tools.register(createTelegramTool({
    credentials: ctx.credentials,
    config,
    client,
  }));
}
