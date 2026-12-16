// Writes the agent's final answer (the text of its last assistant message) to PI_ANSWER_FILE,
// so a workflow step can pick it up while stdout keeps the full JSON event stream.
// Rewritten after every run, so a retry or continuation replaces the earlier answer.
//
// The agent can decide that its answer is not worth a push: a first line `Push: no` is removed
// from the answer, and PI_PUSH_FILE (optional) gets `no` instead of `yes`. The deployment's
// delivery step decides what to do with that.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { writeFileSync } from "node:fs";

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

const PUSH_NO = /^\**push:?\**:?\s*no\.?\**\s*$/i;

export function splitPush(text: string): { push: boolean; answer: string } {
  const [first, ...rest] = text.split("\n");
  if (!PUSH_NO.test(first.trim())) return { push: true, answer: text };
  const answer = rest.join("\n").trim();
  return { push: false, answer: answer || first.trim() };
}

export default function (pi: ExtensionAPI) {
  const file = process.env.PI_ANSWER_FILE;
  const pushFile = process.env.PI_PUSH_FILE;
  if (!file) return;
  pi.on("agent_end", async (event) => {
    const text = finalText((event as { messages?: Message[] }).messages ?? []);
    if (!text) return;
    const { push, answer } = splitPush(text);
    writeFileSync(file, answer + "\n");
    // No newline: the workflow compares the value as is
    if (pushFile) writeFileSync(pushFile, push ? "yes" : "no");
  });
}
