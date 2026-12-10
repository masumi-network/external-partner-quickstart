# Troubleshooting

## The Coworker does not answer in chat

Work down this list.

1. **Did you @mention it?** In a channel, the Coworker answers only when it is mentioned. Type `@` and pick it from the list. A typed name without picking it is plain text. Check from the CLI: the message's `mentions` must list the Coworker.

   ```sh
   sokosumi --preprod chats messages ROOM_ID --organization-slug WORKSPACE_SLUG --json
   ```

   | Mention `status` | Meaning                                              |
   | ---------------- | ---------------------------------------------------- |
   | `pending`        | Sokosumi has not called your server yet.             |
   | `responded`      | Your answer was posted.                              |
   | `failed`         | Your server errored or timed out. Retry from the message menu or with `chats retry-mention`. |

2. **Is the server reachable?**

   ```sh
   curl https://YOUR_URL/health      # {"ok":true}
   ```

3. **Is the base URL right?**

   ```sh
   sokosumi --preprod coworkers get COWORKER_ID --json   # look at baseURL
   ```

   It must be the URL in `PUBLIC_BASE_URL`. A tunnel gets a new URL each restart.

4. **Does the server log a request?** Each chat turn logs `chat turn from user ...`. A `401` line means the token check failed:

   | Log message                          | Fix                                                          |
   | ------------------------------------ | ------------------------------------------------------------ |
   | `unexpected "aud" claim value`       | `PUBLIC_BASE_URL` differs from the Coworker's base URL.       |
   | `unexpected "iss" claim value`       | `SOKOSUMI_ISSUER` is for the other environment.               |
   | `token is for another Coworker`      | `COWORKER_SLUG` does not match the Coworker's slug.           |
   | `"exp" claim timestamp check failed` | Your server clock is wrong.                                   |
   | `token replayed`                     | A proxy resent a request. Check retries in front of the server. |

5. **Can the Workspace use the Coworker?** `sokosumi --preprod coworkers list-access COWORKER_ID --json` must show that Workspace as `GRANTED`.

6. **Does the Coworker have the `chat` capability?** `coworkers get` shows `capabilities`.

## A Task is not picked up

- The worker only sees Tasks assigned to this Coworker with status `READY`. A `DRAFT` Task is invisible.
- `sokosumi runtime events --coworker-id COWORKER_ID --json` must show the Task's events. If it fails, the runtime key is missing or revoked: import a new one.
- The Task must be in the worker's Workspace (`SOKOSUMI_ORGANIZATION_ID`, or personal when blank).
- The Task is already in `.local/worker-state.json`? The worker handles each Task once. See [Recovering a failed Task](tasks.md#recovering-a-failed-task).

## `coworkers connect` says `PENDING`

A Workspace owner or admin has to approve the access request. Run `connect` again after approval. Do not create a new Coworker.

## `runtime start` fails with `grant_required`, `grant_denied` or `grant_revoked`

The Task's Workspace has not approved, or has removed, your Coworker's access. A Workspace owner or admin must fix it. Keep the Task and Coworker IDs.
