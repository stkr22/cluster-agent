# cluster-agent

The [pi coding agent](https://github.com/earendil-works/pi) packaged as a read-only on-call
analyst for a Kubernetes cluster run with GitOps. It gets an alert, reads logs, metrics and the
GitOps repo, and writes a short verdict: real, transient or false alarm, the impact, the cause
with evidence, and the next step.

It runs one job per container: the job's prompt goes in, a JSON event stream comes out. Queueing,
scheduling and delivery of the result are up to the deployment (we use Argo Workflows).

## What the image contains

| Path | What |
|---|---|
| `pi` (from `@earendil-works/pi-coding-agent`, pinned in `package-lock.json`) | The agent harness |
| `rg`, `fdfind` | Used by pi's `grep` and `find` tools, so pi never downloads them |
| `/opt/cluster-agent/extensions/redact-outbound.ts` | Redaction of outbound tool input, see below |
| `/opt/cluster-agent/extensions/write-answer.ts` | Optional (load with `-e`, add `submit_answer` to `--tools`): the `submit_answer` tool, the agent's final answer with a priority (`none`, `low`, `default`, `high`, `urgent`; ntfy's names, `none` meaning do not deliver). It writes the message to `PI_ANSWER_FILE` and the priority to `PI_PRIORITY_FILE` and ends the run, so a workflow step can deliver the answer while stdout keeps the JSON event stream. It refuses messages over 8 lines or 1200 characters, and the model retries. A run that ends without an accepted call writes its last attempt or last text at `default`, marked as not submitted |
| `/opt/cluster-agent/SYSTEM.md` | The analyst's instructions, appended to pi's system prompt |

The entrypoint loads the redaction extension and the prompt itself, so no deployment config can leave them
out. Do not pass `-ne`/`--no-extensions`.

## What the deployment provides

Nothing about a particular cluster lives here.

- **The GitOps repo** checked out as the working directory (`/workspace`). Its `AGENTS.md` holds
  the cluster facts and points to docs, skills and alert rules; `SYSTEM.md` tells the agent to
  start there.
- **pi config** in `$PI_CODING_AGENT_DIR` (`models.json`, `settings.json`, `mcp.json`): the model
  endpoint and the MCP servers for logs, metrics and GitHub.
- **`REDACT_NAMES_FILE`**: path to a file with one personal name per line, mounted from a Secret.
  Never commit it.
- Arguments, for example:
  `--no-session --mode json --tools 'read,ls,find,grep,mcp__*,submit_answer' -p "<prompt>"`.
  `--tools` needs an `mcp__` entry, or pi drops all MCP tools.

## Redaction

Everything the agent sends out of the cluster passes a `tool_call` hook before the tool runs.
That covers GitHub, Context7, DeepWiki and web search/fetch tools; override with `REDACT_TOOLS`,
a regex of tool names.

- **Masked:**
  - GitHub tokens, JWTs, AWS keys and Bearer/Basic credentials;
  - values of `*password*`, `*secret*`, `*token*`, `*api_key*` and `*_KEY` assignments;
  - credentials in URLs;
  - email addresses;
  - listed names, matched as whole words and case-insensitive.
- **Blocked:** any input containing a private key.
- **Fail-closed:** if the names file is configured but cannot be read, every outbound call is
  blocked. pi also blocks a call when a `tool_call` hook throws.
- **Logged:** counts per kind go to stderr, never the values.

This is a safety net, not a guarantee. A determined input can be written to slip past regexes, so
keep the agent's write access small: it has none to the cluster, and only opens issues or PRs
that a human merges.

pi records tool input before the hook runs. Session files and the JSON stream therefore hold the
unredacted text: keep them inside the cluster.

## Development

```bash
npm test                                  # extension tests (Node 24, no install needed)
docker build -f Containerfile -t cluster-agent .
docker run --rm cluster-agent --version
```

release-please opens a release PR from the conventional commits on `main`. Merging it creates the GitHub release, which
publishes `ghcr.io/stkr22/cluster-agent:<version>` for amd64 and arm64. A pushed tag alone publishes nothing. The
repository needs the secrets `APP_ID` and `APP_PRIVATE_KEY`.

## License

GPL-3.0, see [LICENSE](LICENSE).
