# Changelog

## 0.1.2 — 2026-12-27

- Extend `engines.dsh` from `^0.3.0-rc.4` to `^0.3.0-rc.4 || ^0.4.0-rc.1`, so DSH `0.4.0-rc.1` no longer refuses to load the plugin. The previous range admitted only 0.3.x releases.
- Verify the unchanged tool, credentials and configuration APIs against DSH `0.4.0-rc.1`: activation with the default configuration, the registered `telegram_send` tool, and a live Telegram delivery.
- Refresh the locked `@deepseek-ai/schemastery` dependency to the 3.21.0 line shipped by DSH `0.4.0-rc.1`, and update the compatibility notes in the README.

## 0.1.1 — 2026-12-22

- Validate `chatId` as an integer in the configuration schema and as a safe integer at runtime. Fractional, unsafe, or otherwise invalid configured values now produce an explicit configuration error instead of silently falling back to `TELEGRAM_CHAT_ID`.
- Add regression tests for fractional and unsafe chat ids, including direct tool construction that bypasses the DSH configuration schema.
- Clarify that the plugin adds no logging of its own, while DSH's normal Session history records tool calls including the message `text` argument.
- Point security reports to the repository's private vulnerability reporting link.

## 0.1.0 — 2026-12-22

Initial public release.

- Adds the `telegram_send` tool for plain-text, one-way Telegram notifications to one configured chat.
- Stores the bot token only in DSH credentials, resolved at call time.
- Supports `chatId`, `tokenRef`, and `apiHosts` configuration with a DSH config schema; `TELEGRAM_CHAT_ID` is an optional credential fallback for the recipient.
- Breaks messages longer than 4096 UTF-16 code units at whitespace when possible without splitting surrogate pairs.
- Selects a reachable Telegram API address with a safe `getMe` probe and TLS verification for `api.telegram.org`; includes fallback addresses for networks where the hostname resolves to an unreachable endpoint.
- Does not automatically resend an unconfirmed `sendMessage`; partial deliveries and cancellation report confirmed message ids.
- Adds unit tests, CI, documentation, security policy, and an MIT license.
