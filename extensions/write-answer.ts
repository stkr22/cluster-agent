// Gives the agent a `submit_answer` tool for its final answer: a short message and a priority.
// The tool writes them to PI_ANSWER_FILE and PI_PRIORITY_FILE, so a workflow step can deliver
// the message while stdout keeps the full JSON event stream, and the run ends on the call.
// Not registered unless PI_ANSWER_FILE is set. Add `submit_answer` to an explicit --tools list.
//
// The tool rejects an invalid priority or a message over the limits, and the model retries.
// If the run ends without an accepted call, the last attempted call or else the last assistant
// text is written at priority `default`, marked as such, so a misbehaving run still reaches
// the owner. A later accepted call replaces an earlier one.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { writeFileSync } from "node:fs";

// ntfy's priority names; `none` means: do not deliver
export const PRIORITIES = ["none", "low", "default", "high", "urgent"] as const;
export type Priority = (typeof PRIORITIES)[number];
export const MAX_LINES = 8;
export const MAX_CHARS = 1200;

type Part = { type: string; text?: string };
type Message = { role?: string; content?: string | Part[] };

export function finalText(messages: Message[]): string | undefined {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role !== "assistant") continue;
    const text = typeof m.content === "string"
      ? m.content
      : (m.content ?? []).filter((p) => p.type === "text" && p.text).map((p) => p.text).join("\n");
    if (text.trim()) return text.trim();
  }
  return undefined;
}

// The reason the answer is refused, or undefined when it is fine
export function checkAnswer(priority: unknown, message: unknown): string | undefined {
  if (!PRIORITIES.includes(priority as Priority)) {
    return `priority must be one of ${PRIORITIES.join(", ")}`;
  }
  if (typeof message !== "string" || !message.trim()) return "message is empty";
  const lines = message.trim().split("\n").filter((l) => l.trim()).length;
  if (lines > MAX_LINES) {
    return `message has ${lines} lines, at most ${MAX_LINES} are allowed: shorten it, the details belong in the report`;
  }
  if (message.trim().length > MAX_CHARS) {
    return `message has ${message.trim().length} characters, at most ${MAX_CHARS} are allowed: shorten it`;
  }
  return undefined;
}

export const FALLBACK_NOTE = "(The agent did not submit an answer; this is its last text.)";

export function fallback(attempt: { message?: unknown } | undefined, messages: Message[]): string | undefined {
  const text = typeof attempt?.message === "string" && attempt.message.trim()
    ? attempt.message.trim()
    : finalText(messages);
  return text ? `${FALLBACK_NOTE}\n${text}` : undefined;
}

export default function (pi: ExtensionAPI) {
  const answerFile = process.env.PI_ANSWER_FILE;
  const priorityFile = process.env.PI_PRIORITY_FILE;
  if (!answerFile) return;

  let submitted = false;
  let attempt: { priority?: unknown; message?: unknown } | undefined;

  const write = (message: string, priority: Priority) => {
    writeFileSync(answerFile, message + "\n");
    // No newline: the workflow compares the value as is
    if (priorityFile) writeFileSync(priorityFile, priority);
  };

  pi.registerTool({
    name: "submit_answer",
    label: "Submit answer",
    description:
      `Deliver the final answer to the owner and end the run. message: plain Markdown, at most ${MAX_LINES} ` +
      `non-empty lines and ${MAX_CHARS} characters, only the answer itself (no preamble such as "Final answer:"). ` +
      "priority: how urgently the owner should read it; none means it is not delivered.",
    promptSnippet: "Deliver the final answer with its priority; ends the run",
    promptGuidelines: [
      "End every run with exactly one submit_answer call; text after it is not delivered.",
    ],
    parameters: {
      type: "object",
      properties: {
        priority: { type: "string", enum: [...PRIORITIES], description: "none, low, default, high or urgent" },
        message: { type: "string", description: `The answer, at most ${MAX_LINES} lines` },
      },
      required: ["priority", "message"],
      additionalProperties: false,
    } as never,
    async execute(_id: string, params: { priority: Priority; message: string }) {
      attempt = params;
      const error = checkAnswer(params.priority, params.message);
      if (error) throw new Error(`Answer not delivered: ${error}. Call submit_answer again.`);
      write(params.message.trim(), params.priority);
      submitted = true;
      return { content: [{ type: "text", text: "Answer submitted." }], details: {}, terminate: true };
    },
  });

  pi.on("agent_end", async (event) => {
    if (submitted) return;
    const text = fallback(attempt, (event as { messages?: Message[] }).messages ?? []);
    if (text) write(text, "default");
  });
}
