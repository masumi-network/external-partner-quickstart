import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { after, before, test } from "node:test";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { createVerifier } from "../src/auth.mjs";
import { createResponsesStore } from "../src/responses.mjs";
import { createApp } from "../src/server.mjs";

const issuer = "https://api.preprod.sokosumi.com/auth";
const audience = "https://coworker.example.com";
let keys;
let server;
let baseUrl;

async function token(overrides = {}, header = { alg: "EdDSA", typ: "coworker+jwt" }) {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ coworker: "demo", org: "org_1", ...overrides })
    .setProtectedHeader(header)
    .setIssuer(overrides.iss ?? issuer)
    .setAudience(overrides.aud ?? audience)
    .setSubject(overrides.sub ?? "user_1")
    .setIssuedAt(now)
    .setExpirationTime(now + 300)
    .setJti(overrides.jti ?? randomUUID())
    .sign(keys.privateKey);
}

async function call(path, { body, auth, method = "POST" } = {}) {
  return fetch(`${baseUrl}${path}`, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${auth ?? (await token())}` },
    body: body ? JSON.stringify(body) : undefined,
  });
}

function textFromSse(raw) {
  const events = raw
    .split("\n")
    .filter((line) => line.startsWith("data: "))
    .map((line) => JSON.parse(line.slice(6)));
  return {
    types: events.map((e) => e.type),
    text: events.filter((e) => e.type === "response.output_text.delta").map((e) => e.delta).join(""),
  };
}

before(async () => {
  keys = await generateKeyPair("EdDSA", { crv: "Ed25519" });
  const jwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(keys.publicKey)), alg: "EdDSA" }] });
  const verify = createVerifier({ issuer, audience: `${audience}/`, coworkerSlug: "demo", jwks });
  const store = createResponsesStore(async (messages) =>
    messages.filter((m) => m.role === "user").map((m) => m.content).join(" | "),
  );
  const quiet = { info() {}, warn() {}, error() {} };
  server = createServer(createApp({ verify, store, log: quiet }));
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(() => server.close());

test("streams a reply and keeps conversation history", async () => {
  const conversation = await (await call("/conversations", { body: { metadata: { a: "b" } } })).json();
  assert.match(conversation.id, /^conv_/);

  const first = await call("/responses", {
    body: { conversation: conversation.id, stream: true, input: [{ type: "message", role: "user", content: [{ type: "input_text", text: "hi" }] }] },
  });
  assert.equal(first.headers.get("content-type"), "text/event-stream");
  const parsed = textFromSse(await first.text());
  assert.equal(parsed.types[0], "response.created");
  assert.equal(parsed.types.at(-1), "response.completed");
  assert.equal(parsed.text, "hi");

  const second = await call("/responses", { body: { conversation: conversation.id, stream: true, input: "again" } });
  assert.equal(textFromSse(await second.text()).text, "hi | again");
});

test("answers invalid_conversation for an unknown or foreign conversation", async () => {
  const unknown = await call("/responses", { body: { conversation: "conv_missing", input: "x" } });
  assert.equal(unknown.status, 404);
  assert.equal((await unknown.json()).error.code, "invalid_conversation");

  const { id } = await (await call("/conversations", { body: {} })).json();
  const foreign = await call("/responses", { body: { conversation: id, input: "x" }, auth: await token({ sub: "user_2" }) });
  assert.equal(foreign.status, 404);
});

test("returns a stored response by id to its owner only", async () => {
  const created = await (await call("/responses", { body: { input: "poll me" } })).json();
  const read = await call(`/responses/${created.id}`, { method: "GET" });
  assert.equal((await read.json()).output[0].content[0].text, "poll me");
  const foreign = await call(`/responses/${created.id}`, { method: "GET", auth: await token({ sub: "user_2" }) });
  assert.equal(foreign.status, 404);
});

test("rejects bad tokens", async () => {
  const cases = {
    missing: "",
    wrongAudience: await token({ aud: "https://other.example.com" }),
    wrongIssuer: await token({ iss: "https://evil.example.com/auth" }),
    wrongType: await token({}, { alg: "EdDSA", typ: "JWT" }),
    wrongCoworker: await token({ coworker: "other" }),
  };
  for (const [name, auth] of Object.entries(cases)) {
    const res = await call("/conversations", { body: {}, auth });
    assert.equal(res.status, 401, name);
  }
});

test("rejects a replayed token", async () => {
  const auth = await token();
  assert.equal((await call("/conversations", { body: {}, auth })).status, 200);
  assert.equal((await call("/conversations", { body: {}, auth })).status, 401);
});

test("answers 400 to an unparsable request URL instead of crashing", async () => {
  const { request } = await import("node:http");
  const status = await new Promise((resolve, reject) => {
    const req = request(`${baseUrl}/health`, { path: "//" }, (res) => {
      res.resume();
      resolve(res.statusCode);
    });
    req.on("error", reject);
    req.end();
  });
  assert.equal(status, 400);
  assert.equal((await fetch(`${baseUrl}/health`)).status, 200);
});
