import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
const NAMES_FILE = `${process.env.RUNNER_TEMP ?? "/tmp"}/redact-names.txt`;
writeFileSync(NAMES_FILE, "Jane Doe\nMüller\nJo\n");
process.env.REDACT_NAMES_FILE = NAMES_FILE;
const { redact, redactInput } = await import("./redact-outbound.ts");

test("tokens", () => {
  assert.equal(redact("auth ghp_" + "a".repeat(36) + " ok"), "auth [token] ok");
  assert.equal(redact("github_pat_" + "B".repeat(60)), "[token]");
  assert.equal(redact("Authorization: Bearer abcdefghijklmnop1234"), "Authorization: Bearer [token]");
  assert.equal(redact("key AKIAABCDEFGHIJKLMNOP"), "key [token]");
  assert.equal(redact("t=eyJhbGciOiJI.eyJzdWIiOiIx.c2lnbmF0dXJl"), "t=[token]");
});
test("secret assignments keep the key", () => {
  assert.equal(redact("API_SERVER_KEY=s3cr3tvalue"), "API_SERVER_KEY=[token]");
  assert.equal(redact('"password": "hunter2hunter"'), '"password": "[token]"');
  assert.equal(redact("token: short"), "token: short");
  assert.equal(redact("monkey=bananas1 keyboard=qwertyuiop"), "monkey=bananas1 keyboard=qwertyuiop");
});
test("url credentials and email", () => {
  assert.equal(redact("postgres://app:pw123456@db:5432/x"), "postgres://[credentials]@db:5432/x");
  assert.equal(redact("mail jane.doe@example.com now"), "mail [email] now");
});
test("names from file, whole words, case-insensitive", () => {
  assert.equal(redact("ping jane doe and MÜLLER"), "ping [name] and [name]");
  assert.equal(redact("Müllerei stays"), "Müllerei stays");
  assert.equal(redact("Jo stays (too short to list)"), "Jo stays (too short to list)");
});
test("leaves normal ops text alone", () => {
  const t = "image v1.2.3@sha256:" + "0123456789abcdef".repeat(4) + " on node worker-1, see #42";
  assert.equal(redact(t), t);
});
test("private key blocks", () => {
  assert.throws(() => redact("-----BEGIN RSA PRIVATE KEY-----\nMII..."), /blocked/);
});
test("nested input mutated in place, counts kept", () => {
  const input = { title: "x", body: "from jane.doe@example.com", labels: ["Jane Doe"] };
  const found: Record<string, number> = {};
  redactInput(input, found);
  assert.deepEqual(input, { title: "x", body: "from [email]", labels: ["[name]"] });
  assert.deepEqual(found, { email: 1, name: 1 });
});
