// Redacts text the agent sends out of the cluster (GitHub, web lookups) before the tool runs.
// Enforced in pi's tool_call hook: a thrown error blocks the call (pi fails closed).
// Config (env): REDACT_TOOLS regex of outbound tool names, REDACT_NAMES_FILE one name per line.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { readFileSync } from "node:fs";

const OUTBOUND = new RegExp(process.env.REDACT_TOOLS ?? "^mcp__(github|context7|deepwiki)__|^web_?(search|fetch)$", "i");

// Never sent, not even masked: the call is blocked.
const BLOCK: [string, RegExp][] = [
  ["private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
];

// Replaced in place. Order matters: specific token formats before the generic key=value rule.
const MASK: [string, RegExp, string][] = [
  ["github token", /\b(gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})\b/g, "[token]"],
  ["jwt", /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, "[token]"],
  ["aws key", /\bAKIA[0-9A-Z]{16}\b/g, "[token]"],
  ["bearer", /\b(Bearer|Basic)\s+[A-Za-z0-9._~+\/=-]{16,}/gi, "$1 [token]"],
  ["secret assignment", /\b([\w.-]*(?:password|passwd|secret|token|api[_-]?key|apikey|[_.-]key\b)[\w.-]*)(["']?\s*[:=]\s*["']?)(?!\[token\])[^\s"',}]{6,}/gi, "$1$2[token]"],
  ["url credentials", /\b([a-z][a-z0-9+.-]*:\/\/)[^\s:@\/]+:[^\s@\/]+@/gi, "$1[credentials]@"],
  ["email", /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, "[email]"],
];

function loadNames(): RegExp | undefined {
  const file = process.env.REDACT_NAMES_FILE;
  if (!file) return undefined;
  const names = readFileSync(file, "utf8").split("\n").map((n) => n.trim()).filter((n) => n.length >= 3);
  if (names.length === 0) return undefined;
  const escaped = names.sort((a, b) => b.length - a.length).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(`(?<![\\p{L}\\p{N}])(${escaped.join("|")})(?![\\p{L}\\p{N}])`, "giu");
}

// A load error must not disable the hook (pi would then run without it): keep it and block
// every outbound call instead.
let NAMES: RegExp | undefined;
let loadError: unknown;
try {
  NAMES = loadNames();
} catch (e) {
  loadError = e;
}

export function redact(text: string, found: Record<string, number> = {}): string {
  for (const [kind, re] of BLOCK) {
    if (re.test(text)) throw new Error(`outbound text contains a ${kind}; call blocked`);
  }
  let out = text;
  const rules: [string, RegExp, string][] = NAMES ? [...MASK, ["name", NAMES, "[name]"]] : MASK;
  for (const [kind, re, replacement] of rules) {
    out = out.replace(re, (...m) => {
      found[kind] = (found[kind] ?? 0) + 1;
      return m[0].replace(new RegExp(re.source, re.flags.replace("g", "")), replacement);
    });
  }
  return out;
}

// Redacts every string in a tool input, keys included, in place.
export function redactInput(input: unknown, found: Record<string, number> = {}): unknown {
  if (typeof input === "string") return redact(input, found);
  if (Array.isArray(input)) {
    input.forEach((v, i) => (input[i] = redactInput(v, found)));
    return input;
  }
  if (input && typeof input === "object") {
    const obj = input as Record<string, unknown>;
    for (const key of Object.keys(obj)) obj[key] = redactInput(obj[key], found);
    return obj;
  }
  return input;
}

export default function (pi: ExtensionAPI) {
  pi.on("tool_call", async (event) => {
    if (!OUTBOUND.test(event.toolName)) return;
    if (loadError) throw new Error(`redaction not available (${String(loadError)}); call blocked`);
    const found: Record<string, number> = {};
    redactInput(event.input, found);
    if (Object.keys(found).length > 0) {
      // Counts only, never the values.
      console.error(`[redact-outbound] ${event.toolName}: ${JSON.stringify(found)}`);
    }
  });
}
