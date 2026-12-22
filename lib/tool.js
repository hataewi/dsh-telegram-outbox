import { splitMessage } from './message.js';

export const TOOL_NAME = 'telegram_send';
export const TOKEN_REF = 'TELEGRAM_BOT_TOKEN';
export const CHAT_ID_REF = 'TELEGRAM_CHAT_ID';
export const TOKEN_PATTERN = /^\d+:[A-Za-z0-9_-]+$/;

/** Return a valid Telegram chat id, or undefined for an unset/invalid value. */
export function normaliseChatId(value) {
  if (typeof value !== 'number' && typeof value !== 'string') return undefined;
  if (typeof value === 'string' && value.trim() === '') return undefined;
  const chatId = typeof value === 'number' ? value : Number(value.trim());
  return Number.isSafeInteger(chatId) && chatId !== 0 ? chatId : undefined;
}

/** Resolve the configured recipient, falling back to a DSH credential. */
export async function resolveRecipient({ credentials, chatId }) {
  if (chatId !== undefined && chatId !== 0) {
    if (typeof chatId !== 'number' || !Number.isSafeInteger(chatId)) {
      throw new Error('Invalid Telegram outbox configuration: "chatId" must be a safe integer (0 means unset).');
    }
    return chatId;
  }
  const stored = await credentials.resolve(CHAT_ID_REF);
  return normaliseChatId(stored && stored.value);
}

/**
 * Build the model-facing tool over injected DSH credentials and a Bot API
 * transport. Kept independent from the plugin entry point for unit testing.
 */
export function createTelegramTool({ credentials, config = {}, client }) {
  const tokenRef = typeof config.tokenRef === 'string' && /^[A-Z_][A-Z0-9_]*$/.test(config.tokenRef)
    ? config.tokenRef
    : TOKEN_REF;

  return {
    name: TOOL_NAME,
    host: 'independent',
    description: 'Send a plain-text Telegram message to the owner\'s configured chat through their bot. '
      + 'Use when the user explicitly asks to be messaged on Telegram or when a scheduled task calls for a Telegram notification. '
      + 'One-way notification only: replies in Telegram do not return to this session, and the recipient is fixed by plugin configuration.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        text: {
          type: 'string',
          description: 'Plain text to deliver. Text longer than 4096 UTF-16 code units is split into consecutive messages at whitespace where possible.',
        },
        silent: {
          type: 'boolean',
          description: 'When true, deliver without a notification sound. Defaults to false.',
        },
      },
      required: ['text'],
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          messageIds: {
            type: 'array',
            items: { type: 'integer' },
          },
        },
        required: ['messageIds'],
      },
      render(_args, value) {
        return [{
          type: 'text',
          text: 'Telegram message delivered. message_id: ' + value.messageIds.join(', ') + '.',
        }];
      },
    },
    async execute(args, exec) {
      if (typeof args.text !== 'string' || args.text.trim().length === 0) {
        throw new Error('Telegram message text must not be empty.');
      }

      const chatId = await resolveRecipient({ credentials, chatId: config.chatId });
      if (chatId === undefined) {
        throw new Error('Telegram recipient is not configured. Set the plugin option "chatId", '
          + 'or store a numeric chat id in the DSH credential ' + CHAT_ID_REF + '.');
      }

      const hit = await credentials.resolve(tokenRef);
      const token = hit && typeof hit.value === 'string' ? hit.value.trim() : '';
      if (!token) {
        throw new Error('Telegram bot token is not configured. Store a BotFather token in the DSH credential "' + tokenRef + '".');
      }
      if (!TOKEN_PATTERN.test(token)) {
        throw new Error('The DSH credential "' + tokenRef + '" does not contain a valid Telegram bot token.');
      }

      const parts = splitMessage(args.text);
      const messageIds = [];
      const signal = exec && exec.signal;
      for (const text of parts) {
        try {
          const result = await client.sendMessage({
            token,
            chatId,
            text,
            silent: args.silent === true,
            signal,
          });
          if (!result || typeof result.message_id !== 'number') {
            throw new Error('Telegram API returned an unexpected sendMessage result.');
          }
          messageIds.push(result.message_id);
        } catch (error) {
          const detail = error instanceof Error ? error.message : String(error);
          if (error && error.name === 'AbortError') {
            const aborted = new Error(messageIds.length > 0
              ? 'Telegram delivery was aborted after ' + messageIds.length + ' of ' + parts.length
                + ' parts were sent (message_id: ' + messageIds.join(', ') + ').'
              : 'Telegram send aborted.');
            aborted.name = 'AbortError';
            throw aborted;
          }
          // An API rejection is definitive. A transport failure after the
          // request was written may still mean Telegram accepted the message,
          // so say "not confirmed" rather than claiming it failed.
          const outcome = error && error.apiError
            ? 'Telegram API rejected the message'
            : 'Telegram delivery was not confirmed';
          const prefix = messageIds.length > 0
            ? outcome + ' after ' + messageIds.length + ' of ' + parts.length
              + ' parts were sent (message_id: ' + messageIds.join(', ') + '). '
            : outcome + '. ';
          throw new Error(prefix + detail);
        }
      }
      return { messageIds };
    },
  };
}
