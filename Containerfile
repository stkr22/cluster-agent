FROM node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8

# pi's grep and find tools use rg and fd (or fdfind) from PATH instead of downloading them.
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates ripgrep fd-find \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /opt/cluster-agent
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund && npm cache clean --force
COPY extensions/redact-outbound.ts extensions/write-answer.ts extensions/
COPY SYSTEM.md ./

ENV PATH=/opt/cluster-agent/node_modules/.bin:$PATH \
    PI_OFFLINE=1
USER node
WORKDIR /workspace

# The redaction extension and the system prompt are part of the entrypoint, so no runtime config
# can leave them out. Never add -ne/--no-extensions to the arguments.
ENTRYPOINT ["pi", "-e", "/opt/cluster-agent/extensions/redact-outbound.ts", "--append-system-prompt", "/opt/cluster-agent/SYSTEM.md"]
CMD ["--help"]
