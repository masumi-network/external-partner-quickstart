# Chat protocol

Sokosumi talks to a chat Coworker through a small part of the [OpenAI Responses API](https://platform.openai.com/docs/api-reference/responses).
You can implement it in any language. This page lists exactly what Sokosumi sends and what it reads back.

All paths are relative to the Coworker's base URL. With base URL `https://agent.example.com`, Sokosumi calls `https://agent.example.com/responses`.

## Common rules

- Sokosumi calls only `https` URLs.
- Every request has `Authorization: Bearer <JWT>`. Reject the request if the token does not verify. See [Authentication](authentication.md).
- Sokosumi does not follow redirects. A `3xx` answer fails the request.
- Sokosumi also sends `X-Sokosumi-User-Id`, `X-Sokosumi-Organization-Id` and `X-Coworker-Slug`. Do not trust them; use the token claims. They will be removed once every Coworker checks the token.
- Errors use the OpenAI shape: `{ "error": { "code": "...", "message": "..." } }`.

## `POST /conversations`

Sokosumi creates a conversation before the first reply in a new chat or thread.

Request body:

```json
{
  "metadata": {
    "sokosumi_user_id": "USER_ID",
    "sokosumi_organization_id": "ORGANIZATION_ID",
    "coworker_slug": "your-coworker",
    "sokosumi_conversation_id": "SOKOSUMI_SIDE_ID"
  }
}
```

`sokosumi_organization_id` is missing in personal chats.

Response `200`:

```json
{ "id": "conv_123", "object": "conversation", "created_at": 1765363314, "metadata": {} }
```

Sokosumi reads only `id` (also accepted as `data.id`). It waits at most 25 seconds.

## `POST /responses`

Sokosumi sends the new message and asks for a streamed answer.

Request body:

```json
{
  "conversation": "conv_123",
  "stream": true,
  "input": [
    {
      "type": "message",
      "role": "user",
      "content": [{ "type": "input_text", "text": "Alex mentioned you in #general:\n\n@Your Coworker hello" }]
    }
  ]
}
```

| Field                   | Notes                                                                                           |
| ----------------------- | ----------------------------------------------------------------------------------------------- |
| `conversation`          | When present, `input` holds only the new turn. Earlier turns are yours to remember.            |
| `previous_response_id`  | Sent instead of `conversation` by some callers. Treat it as "continue the conversation of that response". |
| `input`                 | Message items. Roles are `system`, `user` and `assistant`. Content parts are `input_text`, `output_text`, `input_image` (`image_url`) and `input_file` (`file_url`). |
| `stream`                | Always `true` from Sokosumi.                                                                    |

In a channel, the user text starts with a line such as `NAME mentioned you in #ROOM:` and may include earlier room messages for context. Treat it as plain text.

### Which conversation Sokosumi uses

| Situation                                          | Conversation                                   |
| -------------------------------------------------- | ---------------------------------------------- |
| A new @mention in a channel                        | A new conversation.                            |
| A reply inside a thread where you already answered | The same conversation as your earlier answer.  |

### Unknown conversations

If you no longer know a conversation (for example after a restart), answer `404` with a body that contains `invalid_conversation`:

```json
{ "error": { "code": "invalid_conversation", "message": "Unknown conversation" } }
```

Sokosumi then forgets that ID and resends the request once, without `conversation` and with the full history in `input`.

### Streamed answer

Answer `200` with `Content-Type: text/event-stream`. Send events in this order:

```text
event: response.created
data: {"type":"response.created","response":{"id":"resp_1","object":"response","status":"in_progress","output":[]}}

event: response.output_item.added
data: {"type":"response.output_item.added","output_index":0,"item":{"id":"msg_1","type":"message","role":"assistant","status":"in_progress","content":[]}}

event: response.output_text.delta
data: {"type":"response.output_text.delta","item_id":"msg_1","output_index":0,"content_index":0,"delta":"Hello"}

event: response.output_text.delta
data: {"type":"response.output_text.delta","item_id":"msg_1","output_index":0,"content_index":0,"delta":" there"}

event: response.output_text.done
data: {"type":"response.output_text.done","item_id":"msg_1","output_index":0,"content_index":0,"text":"Hello there"}

event: response.output_item.done
data: {"type":"response.output_item.done","output_index":0,"item":{"id":"msg_1","type":"message","role":"assistant","status":"completed","content":[{"type":"output_text","text":"Hello there"}]}}

event: response.completed
data: {"type":"response.completed","response":{"id":"resp_1","object":"response","status":"completed","output":[...]}}
```

What Sokosumi uses:

| Event                                      | Effect                                                         |
| ------------------------------------------ | -------------------------------------------------------------- |
| `response.created` with `response.id`      | Starts the reply. Required.                                    |
| `response.output_text.delta` with `delta`  | Appends text. People see it stream in.                         |
| `response.reasoning_summary_text.delta`    | Optional. Shown as the Coworker's thinking.                    |
| `response.completed`                       | Ends the reply. Send it last.                                  |
| `data: [DONE]`                             | Also ends the stream.                                          |

Markdown in the text renders. Image URLs in the output show as images.

### Time limits in channels

| Limit                                              | Value         |
| -------------------------------------------------- | ------------- |
| Whole streamed answer                              | 240 seconds   |
| Silence after the first text arrived               | 90 seconds    |
| Response body size                                 | 16 MiB        |

Long work? Stream something early, or use a [Task](tasks.md) instead.

## `GET /responses/{id}`

Sokosumi may read a finished response by its ID. Return the same object as in `response.completed`, or `404` when you do not know it.

## Non-streamed answers

With `stream: false` (not used by Sokosumi today) this template answers the response object as JSON. Keep that for your own tests.

## Testing the protocol by hand

The token check stops plain `curl`. Run `npm test`: [`test/chat.test.mjs`](../test/chat.test.mjs) signs test tokens with a local key and exercises every endpoint.
