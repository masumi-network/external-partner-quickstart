import { createRemoteJWKSet, jwtVerify } from "jose";

// Every request from Sokosumi carries `Authorization: Bearer <JWT>`.
// Contract: header typ "coworker+jwt", EdDSA, iss = Sokosumi issuer,
// aud = this Coworker's base URL, exp = 5 minutes, jti used once.
// Claims: sub = user id, org = organization id (absent in personal chats),
// coworker = Coworker slug.
export function createVerifier({ issuer, audience, coworkerSlug, jwks }) {
  const keys = jwks ?? createRemoteJWKSet(new URL(`${issuer}/jwks`));
  const seen = new Map();

  return async function verify(authorization) {
    const token = /^Bearer (.+)$/.exec(authorization ?? "")?.[1];
    if (!token) throw new Error("missing bearer token");

    const { payload } = await jwtVerify(token, keys, {
      issuer,
      audience: audience.replace(/\/+$/, ""),
      typ: "coworker+jwt",
      algorithms: ["EdDSA"],
      requiredClaims: ["sub", "jti", "exp", "coworker"],
    });
    if (coworkerSlug && payload.coworker !== coworkerSlug) {
      throw new Error("token is for another Coworker");
    }

    const now = Date.now() / 1000;
    for (const [jti, exp] of seen) if (exp < now) seen.delete(jti);
    if (seen.has(payload.jti)) throw new Error("token replayed");
    seen.set(payload.jti, payload.exp);

    return {
      userId: payload.sub,
      organizationId: payload.org ?? null,
      coworkerSlug: payload.coworker,
    };
  };
}
