# Agent instructions

This repository is a template for a Sokosumi Coworker with chat and Tasks.

- Put agent logic in `src/agent.mjs` (`answer(messages)`). Keep the HTTP contract in `src/server.mjs` and `src/responses.mjs` unchanged unless Sokosumi changes it.
- Never weaken `src/auth.mjs`: every request must pass the `coworker+jwt` check (signature, `typ`, `iss`, `aud`, `exp`, single-use `jti`).
- Never print, log or commit API keys. The runtime key lives in the OS vault through `sokosumi runtime key-import`.
- Use `sokosumi --preprod ... --json` for setup. Read `sokosumi help GROUP COMMAND` before using a command.
- Run `npm test` after changes.
