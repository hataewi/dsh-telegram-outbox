# dsh-telegram-outbox

[![CI](https://github.com/hataewi/dsh-telegram-outbox/actions/workflows/ci.yml/badge.svg)](https://github.com/hataewi/dsh-telegram-outbox/actions/workflows/ci.yml)

A small, explicit, **one-way** Telegram notification tool for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness).

The plugin adds one model-facing tool, `telegram_send`. The agent can call it when you ask to be messaged on Telegram or when a scheduled task asks for a Telegram notification. It sends plain text to one Telegram chat that you configure. It does not listen for incoming messages, does not register a webhook, and does not give Telegram a way to control the agent.

## Why another Telegram plugin?

Large IM plugins such as [@xmanrui/dsh-im](https://github.com/xmanrui/dsh-im) turn Telegram into a two-way remote control for your agent, with conversations, files, buttons and approval handling. This package deliberately does something much smaller:

- outbound plain-text notifications only;
- one fixed recipient chat — the tool has no `chat_id` parameter;
- one dependency (`@deepseek-ai/schemastery`, for the plugin configuration schema);
- an explicit `telegram_send` call instead of automatic event forwarding.

It is not a replacement for those plugins. It is an alternative for people who only want a small, auditable outbox. The similarly named npm package `dsh-telegram-notify` is a different, event-driven community project; this package is `dsh-telegram-outbox`.

## Requirements

- DeepSeek Harness `^0.4.0-rc.1` or the earlier `^0.3.0-rc.4` line (tested on `0.3.0-rc.4` and `0.4.0-rc.1`; the Host APIs may change in later DSH releases).
- Node.js 22 or newer.
- A bot token from [@BotFather](https://t.me/BotFather).
- A running DSH Host when the tool is called. Scheduled notifications only run while DSH is running.

No public IP address, port forwarding or webhook is required.

## Install

From npm, once the package is published:

```sh
dsh plugin --profile desktop add dsh-telegram-outbox
```

Or install from a checkout of this repository:

```sh
git clone https://github.com/hataewi/dsh-telegram-outbox.git
cd dsh-telegram-outbox
npm ci --ignore-scripts
dsh plugin --profile desktop add .
```

You can also use **Plugins → Add plugin** in the DSH Desktop interface and provide the package name or checkout directory. Use your actual profile name instead of `desktop` if you are not using DSH Desktop. Reload or restart DSH if your installation asks for it.

## Setup

### 1. Create a bot and open its chat

In Telegram, talk to [@BotFather](https://t.me/BotFather), send `/newbot`, and follow the prompts. Keep the token private.

Open the new bot in Telegram and press **Start** (or send `/start`). Telegram bots cannot initiate a private chat with a user who has never started one. For a group or channel, add the bot there and make sure it may send messages; group and channel chat ids are negative numbers.

### 2. Find the recipient chat id

After sending a message to the bot, request:

```text
https://api.telegram.org/bot<YOUR_TOKEN>/getUpdates
```

Look for `result[].message.chat.id`. Use that numeric id as `chatId`. Avoid pasting your token into third-party websites or issue reports.

### 3. Store the bot token in DSH credentials

The token is a secret and is never a plugin configuration field. By default the plugin reads the DSH credential reference `TELEGRAM_BOT_TOKEN`. For the default local credential store, add it to `~/.dsh/.credentials.yaml` (`%USERPROFILE%\.dsh\.credentials.yaml` on Windows), preserving any entries already there:

```yaml
version: 1
refs:
  TELEGRAM_BOT_TOKEN: "123456789:replace-with-your-bot-token"
```

Alternatively, set `TELEGRAM_BOT_TOKEN` in the environment that launches DSH. A value stored in the DSH credential store takes precedence over the launch environment. See the DSH credentials documentation for the exact resolution order.

### 4. Configure the recipient

Set the plugin's `chatId` option in its configuration UI in Plugin Manager. For a configuration-file managed profile, a user-layer override in `cordis.patch.yml` looks like this:

```yaml
- id: telegram-notify
  name: dsh-telegram-outbox
  config:
    chatId: 123456789
```

`chatId` belongs in configuration because it is not a secret. If you prefer to keep the profile YAML unchanged, leave `chatId` at `0` and store the numeric id in the DSH credential `TELEGRAM_CHAT_ID` instead; the plugin falls back to that credential. The tool reports a clear error when neither value is configured.

After configuration, ask the agent to send a test message. The tool returns Telegram's `message_id` values; the delivery itself appears in the configured chat.

## Usage

Examples of requests to the agent:

- “Send me the result in Telegram.”
- “Send this summary to my Telegram outbox silently.”
- In a scheduled task: “Send the daily report to Telegram.”

The exact tool contract is:

- **Name:** `telegram_send`
- **`text`** (string, required): plain text. Text longer than 4096 UTF-16 code units is split into consecutive messages, breaking at whitespace near the end of a part when possible. Joining the parts reproduces the original text.
- **`silent`** (boolean, optional): omit the notification sound when `true`.
- **Result:** `{ "messageIds": [ ... ] }`, one Telegram message id per delivered part.

## Configuration

| Option | Type | Default | Meaning |
| --- | --- | --- | --- |
| `chatId` | integer | `0` | The one recipient chat. Zero means “use the `TELEGRAM_CHAT_ID` DSH credential”. Negative ids are allowed for groups and channels. |
| `tokenRef` | string | `TELEGRAM_BOT_TOKEN` | Name of the DSH credential that holds the BotFather token. It must look like an environment variable name: `^[A-Z_][A-Z0-9_]*$`. |
| `apiHosts` | string array | `api.telegram.org` plus four Telegram API fallback addresses | Hostnames or IP literals tried, in order, while choosing an API endpoint. Port is always 443. |

The defaults for `apiHosts` are:

```text
api.telegram.org
149.154.167.220
149.154.166.110
149.154.167.50
149.154.175.53
```

The first entry is the normal DNS route. The literal addresses are spares used only if earlier candidates fail during a safe `getMe` probe. This helps on networks where the DNS answer for `api.telegram.org` is blocked, without weakening TLS: the SNI name, certificate verification and `Host` header always remain `api.telegram.org`. To force only the normal hostname, set:

```yaml
apiHosts:
  - api.telegram.org
```

This option changes the destination address, not an HTTP proxy. The plugin does not implement `HTTPS_PROXY`/HTTP CONNECT tunneling.

## Delivery behaviour

- Before the first send, the transport calls the safe `getMe` method to pick the first reachable address, then caches that choice for the life of the Host process. The probe is not repeated for every message.
- `sendMessage` is **not automatically retried** after an uncertain network failure. The server may already have accepted the message, so retrying would risk duplicates. A later explicit tool call chooses a route again.
- Telegram API errors (bad token, chat not found, rate limit, and so on) are reported as rejections and are not retried.
- If a multi-part message fails part-way, the error states how many parts were already sent and lists their message ids. A transport error is reported as “delivery was not confirmed”, not as a definite failure.
- Tool cancellation is forwarded to the active request. If it happens after some parts were sent, the cancelled error still lists what was confirmed.
- A `429` response is surfaced with Telegram's description. Automatic retry-after handling is not implemented.
- The plugin adds no logging of its own, and request errors are reworded without including the bot-token-bearing URL. The token and configured chat id are not tool arguments. DSH itself records every tool call in the Session history, so the `text` argument is stored there; see Security and privacy below.

## Security and privacy

- **One fixed destination.** The model cannot choose a chat id. Prompt-injected content can still try to send sensitive text or spam to the configured chat, so use normal DSH tool permissions and approval policies for the agent that can call `telegram_send`.
- **Token handling.** Put the token only in DSH credentials or the launch environment, never in `cordis.patch.yml`, issues, or screenshots. The plugin resolves it at call time, so rotating the stored value takes effect without editing the plugin.
- **Telegram is not end-to-end encrypted for bots.** Message text is visible to Telegram and is subject to Telegram's retention rules. Do not use this for secrets you would not send through Telegram.
- **DSH records tool calls.** Like any DSH tool, `telegram_send` has its arguments (`text`, `silent`) and result written to the Session history. The plugin adds no logging of its own, but the message text is retained locally in that history. Do not send secrets you would not want stored there.
- **No inbound surface.** There is no webhook server, update polling, or Telegram-to-agent command path. Replies to the bot are ignored by this plugin.
- **Fallback addresses are not a proxy.** They still connect to Telegram endpoints and still verify the `api.telegram.org` certificate.
- **Runs at your DSH Host's network privileges.** The tool only performs outbound HTTPS to the configured API addresses, but like any plugin it is code running in the Host process. Review the source or pin a version if that matters to you.

See [SECURITY.md](SECURITY.md) for reporting vulnerabilities.

## Known limitations

- One-way, plain-text messages only: no Markdown/HTML parse mode, images, documents, buttons, replies or message editing.
- Exactly one configured recipient chat.
- No background scheduler: scheduling belongs to DSH or another tool. DSH must be running when a scheduled turn calls the tool.
- Delivery is not guaranteed against process crashes or an unconfirmed response. A lost response may still correspond to a delivered message; the tool will say it was not confirmed and will not resend automatically.
- Tested live on Windows with a private chat on DSH `0.3.0-rc.4` and `0.4.0-rc.1`. Group/channel delivery and other operating systems rely on the platform APIs and are not covered by live tests in this repository.

## Development

```sh
npm ci --ignore-scripts
npm test
npm pack --dry-run
```

The tests use Node's built-in test runner and a fake HTTPS transport; they never contact Telegram. If your sandbox blocks Node's test-runner child processes, run the same tests in-process:

```sh
node --test --test-isolation=none
```

See [CONTRIBUTING.md](CONTRIBUTING.md). Changes are recorded in [CHANGELOG.md](CHANGELOG.md).

## License

[MIT](LICENSE). This is an unofficial community plugin, not affiliated with or endorsed by Telegram or DeepSeek.
