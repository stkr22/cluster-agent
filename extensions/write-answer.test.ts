import { test } from "node:test";
import assert from "node:assert/strict";
const { finalText, splitPush } = await import("./write-answer.ts");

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
test("a first line Push: no suppresses the push and is removed", () => {
  assert.deepEqual(splitPush("Push: no\n**Verdict:** same incident"), { push: false, answer: "**Verdict:** same incident" });
  assert.deepEqual(splitPush("**Push:** no\nx"), { push: false, answer: "x" });
  assert.deepEqual(splitPush("push: NO.\n\nx"), { push: false, answer: "x" });
  assert.deepEqual(splitPush("Push: no"), { push: false, answer: "Push: no" });
});
test("anything else pushes unchanged", () => {
  assert.deepEqual(splitPush("**Verdict:** real\nPush: no"), { push: true, answer: "**Verdict:** real\nPush: no" });
  assert.deepEqual(splitPush("Push: yes\nx"), { push: true, answer: "Push: yes\nx" });
  assert.deepEqual(splitPush("Push: not sure\nx"), { push: true, answer: "Push: not sure\nx" });
});
