import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import { answer } from "./agent.mjs";
import { createVerifier } from "./auth.mjs";
import { createResponsesStore, HttpError, responseToSseEvents } from "./responses.mjs";

const MAX_BODY_BYTES = 1024 * 1024;

async function readJson(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, "too_large", "Request body too large");
    chunks.push(chunk);
  }
  try {
    return chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
  } catch {
    throw new HttpError(400, "invalid_json", "Request body is not JSON");
  }
}

function sendJson(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

export function createApp({ verify, store, log = console }) {
  return async function handle(req, res) {
    const url = URL.parse(req.url, "http://localhost");
    if (!url) return sendJson(res, 400, { error: { code: "invalid_url", message: "Bad request URL" } });
    try {
      if (req.method === "GET" && url.pathname === "/health") {
        return sendJson(res, 200, { ok: true });
      }

      let caller;
      try {
        caller = await verify(req.headers.authorization);
      } catch (error) {
        throw new HttpError(401, "invalid_api_key", `Unauthorized: ${error.message}`);
      }

      if (req.method === "POST" && url.pathname === "/conversations") {
        const body = await readJson(req);
        return sendJson(res, 200, store.createConversation(caller, body.metadata));
      }

      if (req.method === "POST" && url.pathname === "/responses") {
        const body = await readJson(req);
        log.info(`chat turn from user ${caller.userId} org ${caller.organizationId ?? "personal"}`);
        const response = await store.createResponse(caller, body);
        if (!body.stream) return sendJson(res, 200, response);
        res.writeHead(200, {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache",
          Connection: "keep-alive",
        });
        for (const event of responseToSseEvents(response)) res.write(event);
        return res.end();
      }

      const match = /^\/responses\/([^/]+)$/.exec(url.pathname);
      if (req.method === "GET" && match) {
        let id;
        try {
          id = decodeURIComponent(match[1]);
        } catch {
          throw new HttpError(400, "invalid_id", "Bad response ID");
        }
        return sendJson(res, 200, store.getResponse(caller, id));
      }

      throw new HttpError(404, "not_found", "Not found");
    } catch (error) {
      const status = error instanceof HttpError ? error.status : 500;
      if (status >= 500) log.error(error);
      else log.warn(`${req.method} ${url.pathname} -> ${status} ${error.message}`);
      const message = status >= 500 ? "Internal error" : error.message;
      if (!res.headersSent) sendJson(res, status, { error: { code: error.code ?? "server_error", message } });
      else res.end();
    }
  };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { PORT = "8787", PUBLIC_BASE_URL, SOKOSUMI_ISSUER, COWORKER_SLUG } = process.env;
  if (!PUBLIC_BASE_URL || !SOKOSUMI_ISSUER) {
    throw new Error("Set PUBLIC_BASE_URL and SOKOSUMI_ISSUER in .env");
  }
  const verify = createVerifier({
    issuer: SOKOSUMI_ISSUER,
    audience: PUBLIC_BASE_URL,
    coworkerSlug: COWORKER_SLUG || undefined,
  });
  const store = createResponsesStore((messages, caller) => answer(messages, caller));
  createServer(createApp({ verify, store })).listen(Number(PORT), () => {
    console.log(`Coworker chat listening on :${PORT} for ${PUBLIC_BASE_URL}`);
  });
}
