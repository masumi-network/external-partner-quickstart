# Deployment

The chat server needs a public `https` URL. The Task worker needs only outbound internet and the Sokosumi CLI.

## Environment

| Variable                   | Used by | Meaning                                                                  |
| -------------------------- | ------- | ------------------------------------------------------------------------ |
| `PORT`                     | chat    | Local port. Default `8787`.                                              |
| `PUBLIC_BASE_URL`          | chat    | The public URL. Must equal the Coworker's base URL exactly.              |
| `SOKOSUMI_ISSUER`          | chat    | `https://api.preprod.sokosumi.com/auth` (mainnet `https://api.sokosumi.com/auth`). |
| `COWORKER_SLUG`            | chat    | Optional. Rejects tokens for other Coworkers.                            |
| `MODEL_BASE_URL`, `MODEL_API_KEY`, `MODEL` | both | Optional model settings. Blank means echo replies.          |
| `COWORKER_ID`              | worker  | The Coworker's ID.                                                       |
| `SOKOSUMI_ORGANIZATION_ID` | worker  | Organization Workspace for Tasks. Blank means your Personal Workspace.   |

## Local, with a tunnel

Good for development. The URL changes every time the tunnel restarts.

```sh
brew install cloudflared
cloudflared tunnel --url http://127.0.0.1:8787
# copy the https://....trycloudflare.com URL into PUBLIC_BASE_URL, then:
npm run chat
sokosumi --preprod coworkers update COWORKER_ID --base-url https://....trycloudflare.com --json
```

A named Cloudflare tunnel or ngrok with a reserved domain keeps the URL stable.

## A container host

Any host that runs Node.js 24 and gives you an `https` URL works, for example Railway, Fly.io, Render or a VM behind a reverse proxy.

```dockerfile
FROM node:24-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src
ENV PORT=8787
CMD ["node", "src/server.mjs"]
```

Set the environment variables in the host's dashboard, not in the image. After the first deploy, set the Coworker's base URL to the host's URL.

Run one instance. Conversations live in memory (see [Customizing](customizing.md#keep-conversations-across-restarts) to change that). More instances also break the single-use token check, because each instance keeps its own list of seen `jti` values; share it through Redis or a database if you scale out.

## The Task worker

The worker shells out to `sokosumi runtime`, which reads the Coworker key from the OS vault. Run it on a machine where you ran `runtime key-import`, such as a small always-on server you log in to. On a host without an OS vault, pass the key on stdin with `--api-key-stdin` from a secret store; change `sokosumi()` in `src/task-worker.mjs` to do that.

Keep `.local/` on persistent storage. It holds the worker's progress.

## Before going live

- [ ] `PUBLIC_BASE_URL` and the Coworker's base URL are identical.
- [ ] `SOKOSUMI_ISSUER` matches the environment.
- [ ] `npm test` passes.
- [ ] A @mention in a test channel gets an answer.
- [ ] A test Task reaches `COMPLETED`.
- [ ] Only the intended Workspaces have access (`coworkers list-access`).
- [ ] No keys in Git, logs or prompts.
