import https from 'node:https';

/**
 * The first address uses normal DNS. The literal addresses are spare Telegram
 * API front-ends used only when the hostname is unreachable (for example, when
 * the local DNS answer is blocked). Every request keeps TLS SNI and certificate
 * verification for api.telegram.org, and sends that name in the Host header.
 */
export const DEFAULT_API_HOSTS = Object.freeze([
  'api.telegram.org',
  '149.154.167.220',
  '149.154.166.110',
  '149.154.167.50',
  '149.154.175.53',
]);

/** Accept a non-empty list of hostnames or IP literals, removing duplicates. */
export function normaliseHosts(value) {
  const candidates = Array.isArray(value) ? value : [];
  const hosts = candidates
    .filter((item) => typeof item === 'string')
    .map((item) => item.trim())
    .filter(Boolean);
  const unique = [...new Set(hosts)];
  return unique.length > 0 ? unique : [...DEFAULT_API_HOSTS];
}

/** Encode Bot API parameters, omitting values that were not supplied. */
export function encodeParams(params = {}) {
  const body = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) body.set(key, String(value));
  }
  return body.toString();
}

function abortError(message = 'Telegram request aborted') {
  const error = new Error(message);
  error.name = 'AbortError';
  return error;
}

/**
 * Make one POST to one Telegram API address. A response carrying an API error
 * is marked `apiError`; the caller must not retry it elsewhere.
 */
function requestTelegram({ request, host, token, method, params, signal, timeoutMs }) {
  if (signal && signal.aborted) return Promise.reject(abortError());
  const payload = encodeParams(params);
  return new Promise((resolve, reject) => {
    let req;
    let settled = false;

    const finish = (settle, value) => {
      if (settled) return;
      settled = true;
      if (signal) signal.removeEventListener('abort', onAbort);
      settle(value);
    };
    const onAbort = () => {
      finish(reject, abortError());
      if (req) req.destroy();
    };

    try {
      req = request({
        host,
        port: 443,
        method: 'POST',
        path: '/bot' + token + '/' + method,
        servername: 'api.telegram.org',
        headers: {
          Host: 'api.telegram.org',
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
          'Content-Length': Buffer.byteLength(payload),
        },
      }, (res) => {
        let data = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => { data += chunk; });
        res.on('error', (error) => finish(reject, error));
        res.on('end', () => {
          if (settled) return;
          let parsed;
          try {
            parsed = JSON.parse(data);
          } catch {
            const error = new Error('Telegram API returned a non-JSON response (HTTP ' + res.statusCode + ')');
            error.code = 'EBADRESPONSE';
            finish(reject, error);
            return;
          }
          if (!parsed || parsed.ok !== true) {
            const error = new Error('Telegram API ' + method + ' failed: '
              + ((parsed && parsed.description) || 'unknown error')
              + ' (code ' + ((parsed && parsed.error_code) || res.statusCode) + ')');
            error.apiError = true;
            finish(reject, error);
            return;
          }
          finish(resolve, parsed.result);
        });
      });
    } catch (error) {
      finish(reject, error);
      return;
    }

    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    req.setTimeout(timeoutMs, () => {
      const error = new Error('Telegram API request timed out');
      error.code = 'ETIMEDOUT';
      finish(reject, error);
      req.destroy();
    });
    req.on('error', (error) => finish(reject, error));
    req.end(payload);
  });
}

/**
 * A small Bot API transport with a cached, probed route. Selecting a route uses
 * the safe getMe method; sendMessage is never retried automatically because a
 * lost response can mean the message was already delivered.
 */
export class TelegramClient {
  constructor({
    hosts = DEFAULT_API_HOSTS,
    request = https.request,
    timeoutMs = 15000,
    probeTimeoutMs = 3000,
  } = {}) {
    this.hosts = normaliseHosts(hosts);
    this.request = request;
    this.timeoutMs = timeoutMs;
    this.probeTimeoutMs = probeTimeoutMs;
    this.preferredHost = undefined;
  }

  async #selectHost(token, signal) {
    if (this.preferredHost) return this.preferredHost;
    let lastError;
    for (const host of this.hosts) {
      try {
        const me = await requestTelegram({
          request: this.request,
          host,
          token,
          method: 'getMe',
          params: {},
          signal,
          timeoutMs: this.probeTimeoutMs,
        });
        if (!me || typeof me.id !== 'number') {
          const error = new Error('Telegram API returned an unexpected getMe result');
          error.code = 'EBADRESPONSE';
          throw error;
        }
        this.preferredHost = host;
        return host;
      } catch (error) {
        if (error && (error.name === 'AbortError' || error.apiError)) throw error;
        lastError = error;
      }
    }
    const detail = lastError ? (lastError.code || lastError.message) : 'no addresses configured';
    const error = new Error('Telegram API is unreachable on all configured addresses: ' + detail);
    if (lastError && lastError.code) error.code = lastError.code;
    throw error;
  }

  /**
   * Send one message. `text` must already fit Telegram's length limit.
   * @returns {Promise<{message_id: number}>}
   */
  async sendMessage({ token, chatId, text, silent = false, signal }) {
    if (typeof text !== 'string' || text.length === 0) {
      throw new TypeError('text must be a non-empty string');
    }
    const host = await this.#selectHost(token, signal);
    try {
      const result = await requestTelegram({
        request: this.request,
        host,
        token,
        method: 'sendMessage',
        params: {
          chat_id: chatId,
          text,
          disable_notification: silent === true ? 'true' : undefined,
        },
        signal,
        timeoutMs: this.timeoutMs,
      });
      if (!result || typeof result.message_id !== 'number') {
        const error = new Error('Telegram API returned an unexpected sendMessage result');
        error.code = 'EBADRESPONSE';
        throw error;
      }
      return result;
    } catch (error) {
      // A lost response may still mean the message was accepted. The caller
      // reports the ambiguity; the next explicit call probes the route again.
      if (error && error.name !== 'AbortError' && !error.apiError) this.preferredHost = undefined;
      throw error;
    }
  }
}
