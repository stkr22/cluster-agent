// Writes the agent's final answer (the text of its last assistant message) to PI_ANSWER_FILE,
// so a workflow step can pick it up while stdout keeps the full JSON event stream.
// Rewritten after every run, so a retry or continuation replaces the earlier answer.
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

export default function (pi: ExtensionAPI) {
  const file = process.env.PI_ANSWER_FILE;
  if (!file) return;
  pi.on("agent_end", async (event) => {
    const text = finalText((event as { messages?: Message[] }).messages ?? []);
    if (text) writeFileSync(file, text + "\n");
  });
}
