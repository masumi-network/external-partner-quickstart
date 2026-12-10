// Your agent. Replace this function with your own logic.
// `messages` is the conversation so far: [{ role: "system" | "user" | "assistant", content: string }].
// `caller` is { userId, organizationId, coworkerSlug } from the verified token
// in chat, and null for Tasks. Return the reply as plain text (Markdown is fine).
export async function answer(messages, caller = null, env = process.env) {
  if (!env.MODEL_BASE_URL || !env.MODEL_API_KEY || !env.MODEL) {
    const last = messages.findLast((m) => m.role === "user");
    return `Demo Coworker here. You said: "${last?.content ?? ""}". Set MODEL_BASE_URL, MODEL_API_KEY and MODEL to answer with a real model.`;
  }

  const response = await fetch(
    `${env.MODEL_BASE_URL.replace(/\/$/, "")}/chat/completions`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.MODEL_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: env.MODEL,
        messages: [
          {
            role: "system",
            content: "You are a helpful Sokosumi Coworker. Answer briefly.",
          },
          ...messages,
        ],
      }),
      signal: AbortSignal.timeout(120_000),
    },
  );
  if (!response.ok) {
    throw new Error(`Model call failed with status ${response.status}`);
  }
  const body = await response.json();
  const text = body.choices?.[0]?.message?.content;
  if (typeof text !== "string" || !text.trim()) {
    throw new Error("Model returned no text");
  }
  return text;
}
