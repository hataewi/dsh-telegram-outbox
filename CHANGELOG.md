# Changelog

## 0.1.0 — 2026-12-22

Initial public release.

- Adds the `telegram_send` tool for plain-text, one-way Telegram notifications to one configured chat.
- Stores the bot token only in DSH credentials, resolved at call time.
- Supports `chatId`, `tokenRef`, and `apiHosts` configuration with a DSH config schema; `TELEGRAM_CHAT_ID` is an optional credential fallback for the recipient.
- Breaks messages longer than 4096 UTF-16 code units at whitespace when possible without splitting surrogate pairs.
- Selects a reachable Telegram API address with a safe `getMe` probe and TLS verification for `api.telegram.org`; includes fallback addresses for networks where the hostname resolves to an unreachable endpoint.
- Does not automatically resend an unconfirmed `sendMessage`; partial deliveries and cancellation report confirmed message ids.
- Adds unit tests, CI, documentation, security policy, and an MIT license.
