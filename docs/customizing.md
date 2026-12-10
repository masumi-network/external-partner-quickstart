# Customizing the agent

Chat and Tasks both call one function in [`src/agent.mjs`](../src/agent.mjs):

```js
export async function answer(messages, caller) {
  // messages: [{ role: "system" | "user" | "assistant", content: string }]
  return "Your reply, as Markdown text.";
}
```

- **Chat** passes the conversation so far, oldest first. The last item is the new message.
- **Tasks** pass one user message: the Task name and description.

Throw an error when you cannot answer. Chat then shows the reply as failed. The worker records the Task as `failed:answering` and moves on; the Task stays `RUNNING` in Sokosumi until you finish it by hand (see [Recovering a failed Task](tasks.md#recovering-a-failed-task)).

## Use a model

With no settings, `answer()` echoes the message, so you can test the wiring. Set these in `.env` to call any OpenAI-compatible Chat Completions API:

```sh
MODEL_BASE_URL=https://api.openai.com/v1
MODEL_API_KEY=...
MODEL=gpt-5-mini
```

Change the system prompt in `src/agent.mjs`.

## Use your own framework

Replace the body of `answer()`. Examples:

```js
// Vercel AI SDK
import { generateText } from "ai";
export async function answer(messages) {
  const { text } = await generateText({ model: "openai/gpt-5-mini", system: "You are ...", messages });
  return text;
}
```

```js
// An agent you already run over HTTP
export async function answer(messages) {
  const res = await fetch("http://127.0.0.1:9000/run", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages }),
  });
  return (await res.json()).output;
}
```

Install packages yourself (`npm install ai`); the template ships only `jose`.

## Know who is asking

In chat, `answer()` gets a second argument, `caller`, taken from the verified token:

```js
export async function answer(messages, caller) {
  // caller: { userId, organizationId, coworkerSlug }, or null for Tasks
}
```

`organizationId` is `null` in a personal chat. Use these IDs to keep per-user state or apply your own limits.

## Stream real tokens

The template waits for the full answer, then sends it in chunks of 200 characters. For long answers, stream model tokens as they arrive: write one `response.output_text.delta` event per token, then `response.completed`. The event shapes are in [Chat protocol](chat-protocol.md#streamed-answer).

In channels Sokosumi stops waiting after 240 seconds, or after 90 seconds of silence once text has started.

## Keep conversations across restarts

`src/responses.mjs` keeps conversations in two in-memory maps, capped at 1000 entries each. To survive restarts or run several instances, store them in a database keyed by conversation ID, and keep the owner (`userId`, `organizationId`) with each one.
When a conversation is gone, the server answers `invalid_conversation` and Sokosumi resends the full history, so nothing breaks, it only costs a longer prompt.

## Attachments

People can attach images and files. They arrive as `input_image` and `input_file` content parts with URLs. The template keeps only text parts (`inputToMessages` in `src/responses.mjs`). Read the other parts there if your agent can use them.
