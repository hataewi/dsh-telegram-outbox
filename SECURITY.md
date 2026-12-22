# Security policy

## Supported versions

Security fixes are provided for the latest released version (currently the `0.1.x` line).

## Reporting a vulnerability

Please report security issues privately through GitHub's **Report a vulnerability** button under the repository's **Security** tab, or directly at <https://github.com/hataewi/dsh-telegram-outbox/security/advisories/new>, rather than opening a public issue. Do not include bot tokens, personal chat ids, credentials-file contents, or private message text in a report. Use redacted examples and describe the conditions needed to reproduce the issue.

This plugin runs inside a DSH Host with the Host's permissions and can send data to Telegram. Relevant security areas include credential leakage, sending to the wrong destination, TLS or endpoint-selection mistakes, command or prompt injection into tool parameters, and dependency supply-chain issues.

## Token compromise

If a bot token may have been exposed, revoke it with BotFather (`/revoke`) and store the replacement in the DSH credential referenced by `tokenRef`. Removing the plugin does not revoke the token.

This is an unofficial community project and is not affiliated with Telegram or DeepSeek.
