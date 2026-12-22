# Contributing

Issues and pull requests are welcome. This project intentionally stays small: a one-way, plain-text Telegram notification tool with a fixed recipient chat. Features such as incoming messages, webhooks, attachments, rich formatting, or multiple recipients are out of scope; use a full IM bridge for those.

## Development

```sh
npm ci --ignore-scripts
npm test
npm pack --dry-run
```

Node.js 22 or newer is required. Tests use `node:test`, `node:assert`, and an in-memory fake of the HTTPS transport, so no token or network access is needed. If your environment blocks the test runner's child processes, run `node --test --test-isolation=none`.

## Rules for contributions

- Add or update tests for behaviour changes. Do not weaken a test just to make it pass.
- Never commit real bot tokens, chat ids, credentials files, message contents, or logs from a live run. Use synthetic values such as `123456:test-token` and `987654321`.
- Keep the model-facing tool surface limited to `telegram_send` and do not add a caller-supplied chat id.
- Do not automatically retry a `sendMessage` that failed after transmission; that could duplicate a notification. Report uncertain delivery clearly.
- Update README.md and CHANGELOG.md when behaviour or configuration changes.
- Keep runtime dependencies minimal and explain any addition.

By contributing you agree that your contributions are licensed under the repository's MIT license.
