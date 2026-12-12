# Changelog

## 0.2.0

Breaking: parameter types now match what Desktop V6 advertises. A caller that sent
strings for these must send the new types.

- `tags` is an array of strings, not a comma-separated string.
- `limit` and `sessionNumber` are numbers.
- `ai_chat_read` `since` is Unix time in **milliseconds** or an ISO-8601 string.
  `chatRead()` refuses a seconds-sized number (`RangeError`), since the desktop
  would read it as a 1970 date and return old history without an error.
- `rootz_list_sessions` sends only `query`, `hasErrors` and `limit`. The desktop
  ignored `projectSlug` and `search`; `search` is still accepted by
  `listPastSessions()` and sent as `query`.
- `rootz_write_note` is removed. The relay has no `write_note`; the desktop's
  `agent_write_note` needs an agent session token. `writeNote()` throws.

Relay protocol (from Rootz's `fix/relay-protocol`):

- Tool calls go to `POST /w/<wallet>/`; auth uses `/w/<wallet>/auth/challenge`
  and `/w/<wallet>/auth/verify`.
- The bearer token is sent exactly as issued (already `epistery:`-prefixed).
- A tool failure (`result.isError: true`) throws `RootzToolError` on JSON and SSE.
- The request timeout covers reading the body, not only the headers.

Also: custom `fetch` and `headers` options (the default global `fetch` is bound to
`globalThis`, so browsers and Workers do not throw "Illegal invocation"), token expiry check, CRLF-safe SSE
parsing, and a drift test against the desktop's `tools/list` snapshot
(`test/desktop-schema.test.mjs`, active once `test/fixtures/desktop-tools.json`
is added).
