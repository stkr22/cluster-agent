import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const mod = await import("./write-answer.ts");
const { finalText, checkAnswer, fallback, FALLBACK_NOTE, MAX_LINES } = mod;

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

test("valid answers pass", () => {
  for (const p of ["none", "low", "default", "high", "urgent"]) assert.equal(checkAnswer(p, "**Verdict:** real"), undefined);
  assert.equal(checkAnswer("high", Array(MAX_LINES).fill("x").join("\n\n")), undefined);
});
test("bad priority, empty, too many lines or characters are refused", () => {
  assert.match(checkAnswer("critical", "x")!, /priority must be one of/);
  assert.match(checkAnswer(undefined, "x")!, /priority/);
  assert.match(checkAnswer("low", "  ")!, /empty/);
  assert.match(checkAnswer("low", Array(MAX_LINES + 1).fill("x").join("\n"))!, /9 lines/);
  assert.match(checkAnswer("low", "x".repeat(1201))!, /characters/);
});

test("fallback prefers the last attempted message, then the last text", () => {
  const msgs = [{ role: "assistant", content: "last text" }];
  assert.equal(fallback({ message: "attempt" }, msgs), `${FALLBACK_NOTE}\nattempt`);
  assert.equal(fallback(undefined, msgs), `${FALLBACK_NOTE}\nlast text`);
  assert.equal(fallback({ message: "" }, msgs), `${FALLBACK_NOTE}\nlast text`);
  assert.equal(fallback(undefined, []), undefined);
});

// The extension against a minimal stand-in for pi's API
function load(env: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), "wa-"));
  const answer = join(dir, "answer.md"), priority = join(dir, "priority");
  process.env.PI_ANSWER_FILE = env.answer === "unset" ? "" : answer;
  process.env.PI_PRIORITY_FILE = priority;
  const tools: Record<string, any> = {};
  const handlers: Record<string, Function> = {};
  mod.default({ registerTool: (t: any) => { tools[t.name] = t; }, on: (e: string, h: Function) => { handlers[e] = h; } } as any);
  return { tools, handlers, answer, priority };
}

test("an accepted call writes both files, terminates, and wins over agent_end", async () => {
  const x = load({});
  const r = await x.tools.submit_answer.execute("id", { priority: "high", message: " **Verdict:** real \n" });
  assert.equal(r.terminate, true);
  await x.handlers.agent_end({ messages: [{ role: "assistant", content: "other" }] });
  assert.equal(readFileSync(x.answer, "utf8"), "**Verdict:** real\n");
  assert.equal(readFileSync(x.priority, "utf8"), "high");
});
test("a refused call throws, and agent_end falls back at default", async () => {
  const x = load({});
  await assert.rejects(x.tools.submit_answer.execute("id", { priority: "low", message: Array(20).fill("y").join("\n") }), /not delivered/);
  assert.equal(existsSync(x.answer), false);
  await x.handlers.agent_end({ messages: [] });
  assert.match(readFileSync(x.answer, "utf8"), /^\(The agent did not submit/);
  assert.equal(readFileSync(x.priority, "utf8"), "default");
});
test("no answer file: no tool, no handler", () => {
  const x = load({ answer: "unset" });
  assert.deepEqual(Object.keys(x.tools), []);
  assert.deepEqual(Object.keys(x.handlers), []);
});
