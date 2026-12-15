import { test } from "node:test";
import assert from "node:assert/strict";
const { finalText } = await import("./write-answer.ts");

test("last assistant text wins, tool-only turns are skipped", () => {
  assert.equal(finalText([
    { role: "user", content: "q" },
    { role: "assistant", content: [{ type: "text", text: "draft" }] },
    { role: "toolResult", content: [{ type: "text", text: "data" }] },
    { role: "assistant", content: [{ type: "thinking" }, { type: "text", text: "**Verdict:** ok" }] },
    { role: "assistant", content: [{ type: "toolCall" }] },
  ]), "**Verdict:** ok");
});
test("string content and nothing to write", () => {
  assert.equal(finalText([{ role: "assistant", content: " plain " }]), "plain");
  assert.equal(finalText([{ role: "user", content: "q" }]), undefined);
});
