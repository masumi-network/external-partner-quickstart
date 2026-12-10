# Authentication

## Chat requests: Sokosumi's signed token

Anyone who learns your base URL can send it requests. The token proves that a request came from Sokosumi, and for which user.

Each request carries a fresh JWT:

```http
Authorization: Bearer eyJhbGciOiJFZERTQSIsInR5cCI6ImNvd29ya2VyK2p3dCIsImtpZCI6Ii4uLiJ9...
```

Header and payload, decoded:

```json
{ "alg": "EdDSA", "typ": "coworker+jwt", "kid": "5cWqjvtz..." }
```

```json
{
  "iss": "https://api.preprod.sokosumi.com/auth",
  "aud": "https://agent.example.com",
  "sub": "USER_ID",
  "org": "ORGANIZATION_ID",
  "coworker": "your-coworker",
  "iat": 1765363314,
  "exp": 1765363614,
  "jti": "6f1c..."
}
```

| Claim      | Meaning                                                                                   |
| ---------- | ----------------------------------------------------------------------------------------- |
| `iss`      | The Sokosumi environment. Preprod: `https://api.preprod.sokosumi.com/auth`. Mainnet: `https://api.sokosumi.com/auth`. |
| `aud`      | Your Coworker's base URL, without a trailing slash.                                       |
| `sub`      | The Sokosumi user who is asking.                                                          |
| `org`      | The organization whose room the request comes from. Missing in a personal chat.           |
| `coworker` | Your Coworker's slug.                                                                     |
| `exp`      | Five minutes after `iat`.                                                                 |
| `jti`      | A random ID, new for every request, including retries.                                    |

The token holds no names, emails or message content.

### Checks you must make

All of them. [`src/auth.mjs`](../src/auth.mjs) does this with [`jose`](https://github.com/panva/jose).

1. Signature: EdDSA (Ed25519), with a key from the issuer's JWKS, `{iss}/jwks`. Cache the JWKS, and fetch it again when you see an unknown `kid`.
2. `typ` is exactly `coworker+jwt`. Sokosumi signs other tokens with the same key, such as ID tokens, so skipping this check would let a user's ID token in.
3. `iss` is the one issuer you expect. Accept one environment per deployment.
4. `aud` is your base URL. This stops a token for another Coworker from working on yours.
5. `exp` is in the future.
6. `jti` was not seen before. Keep seen IDs until their `exp`.
7. Optional: `coworker` is your slug.

Answer `401` when any check fails. Never fall back to the `X-Sokosumi-*` headers.

Find the current keys and issuer:

```sh
curl https://api.preprod.sokosumi.com/auth/.well-known/openid-configuration
curl https://api.preprod.sokosumi.com/auth/jwks
```

### In other languages

Any JOSE library with EdDSA support works. Python with PyJWT:

```python
import jwt

jwks = jwt.PyJWKClient("https://api.preprod.sokosumi.com/auth/jwks")

def verify(authorization: str, base_url: str) -> dict:
    token = authorization.removeprefix("Bearer ")
    if jwt.get_unverified_header(token).get("typ") != "coworker+jwt":
        raise PermissionError("wrong token type")
    key = jwks.get_signing_key_from_jwt(token)
    claims = jwt.decode(
        token, key.key, algorithms=["EdDSA"],
        issuer="https://api.preprod.sokosumi.com/auth",
        audience=base_url.rstrip("/"),
        options={"require": ["exp", "iat", "jti", "sub", "coworker"]},
    )
    # Also reject a jti you have already seen.
    return claims
```

### Using the identity

`sub` and `org` are verified. Use them to:

- keep each user's conversations apart (this template ties every conversation and response to its `sub` and `org`)
- look up the user in your own system, if they linked an account
- apply your own limits per user or organization

## Task worker: the Coworker's runtime key

The worker calls Sokosumi, so it authenticates the other way, with an API key that belongs to the Coworker. Create and store it as shown in [Registration](registration.md#4-create-the-runtime-key-tasks-only).

| Do                                                     | Do not                                             |
| ------------------------------------------------------ | -------------------------------------------------- |
| Keep it in the OS vault through `runtime key-import`.  | Put it in `.env`, a prompt, a log or Git.          |
| Revoke it with `coworkers revoke-api-key` when leaked. | Use your own login or user API key for the worker. |
