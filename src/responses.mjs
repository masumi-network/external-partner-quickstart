import { randomUUID } from "node:crypto";

// The subset of the OpenAI Responses API that Sokosumi calls:
// POST /conversations, POST /responses (stream or not), GET /responses/{id}.
// State lives in memory: a restart forgets conversations, and Sokosumi then
// resends the full history (it retries when we answer `invalid_conversation`).
const MAX_ITEMS = 1000;

function remember(map, key, value) {
  map.set(key, value);
  if (map.size > MAX_ITEMS) map.delete(map.keys().next().value);
}

export class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// Responses input: a string, or items like
// { type: "message", role: "user", content: [{ type: "input_text", text }] }.
export function inputToMessages(input) {
  if (typeof input === "string") return [{ role: "user", content: input }];
  if (!Array.isArray(input)) {
    throw new HttpError(400, "invalid_input", "input must be a string or an array");
  }
  const messages = [];
  for (const item of input) {
    if (!item || (item.type && item.type !== "message")) continue;
    const role = ["system", "user", "assistant"].includes(item.role) ? item.role : "user";
    const text =
      typeof item.content === "string"
        ? item.content
        : (item.content ?? [])
            .filter((part) => typeof part?.text === "string")
            .map((part) => part.text)
            .join("\n");
    if (text.trim()) messages.push({ role, content: text });
  }
  if (!messages.length) throw new HttpError(400, "invalid_input", "input has no text");
  return messages;
}

export function createResponsesStore(answer) {
  const conversations = new Map();
  const responses = new Map();

  function owned(record, caller) {
    return record && record.userId === caller.userId && record.organizationId === caller.organizationId;
  }

  function createConversation(caller, metadata = {}) {
    const id = `conv_${randomUUID()}`;
    remember(conversations, id, { ...caller, metadata, messages: [] });
    return { id, object: "conversation", created_at: Math.floor(Date.now() / 1000), metadata };
  }

  function findConversation(caller, body) {
    const id = body.conversation ?? responses.get(body.previous_response_id)?.conversationId;
    if (!id && !body.previous_response_id) return null;
    const conversation = conversations.get(id);
    if (!owned(conversation, caller)) {
      throw new HttpError(404, "invalid_conversation", "Unknown conversation");
    }
    return { id, conversation };
  }

  async function createResponse(caller, body) {
    const input = inputToMessages(body.input);
    const found = findConversation(caller, body);
    const history = [...(found?.conversation.messages ?? []), ...input];
    const text = await answer(history, caller);
    if (found) found.conversation.messages.push(...input, { role: "assistant", content: text });

    const response = {
      id: `resp_${randomUUID()}`,
      object: "response",
      created_at: Math.floor(Date.now() / 1000),
      status: "completed",
      conversation: found ? { id: found.id } : null,
      output: [
        {
          id: `msg_${randomUUID()}`,
          type: "message",
          role: "assistant",
          status: "completed",
          content: [{ type: "output_text", text, annotations: [] }],
        },
      ],
    };
    remember(responses, response.id, { ...caller, conversationId: found?.id, response });
    return response;
  }

  function getResponse(caller, id) {
    const record = responses.get(id);
    if (!owned(record, caller)) throw new HttpError(404, "not_found", "Unknown response");
    return record.response;
  }

  return { createConversation, createResponse, getResponse };
}

// Server-sent events in Responses API order. Sokosumi reads
// `response.created`, `response.output_text.delta` and `response.completed`.
export function responseToSseEvents(response) {
  const item = response.output[0];
  const text = item.content[0].text;
  const pending = { ...response, status: "in_progress", output: [] };
  const events = [
    { type: "response.created", response: pending },
    { type: "response.output_item.added", output_index: 0, item: { ...item, status: "in_progress", content: [] } },
  ];
  for (const delta of text.match(/[\s\S]{1,200}/g) ?? []) {
    events.push({ type: "response.output_text.delta", item_id: item.id, output_index: 0, content_index: 0, delta });
  }
  events.push(
    { type: "response.output_text.done", item_id: item.id, output_index: 0, content_index: 0, text },
    { type: "response.output_item.done", output_index: 0, item },
    { type: "response.completed", response },
  );
  return events.map((event, index) => `event: ${event.type}\ndata: ${JSON.stringify({ ...event, sequence_number: index })}\n\n`);
}
