import { keytarFiles, runtime } from "./runtime.ts";

export const codexVersion = "0.178.0";
const nodeVersion = "26.15.1";

// npm dist.integrity for the pinned Linux x64 tarballs, in sha512sum format.
const nodeDigest = "f367f060ddc2aad5737a425537d5f8da7bd4735e6ac11ee47e04f4fa78e6c47fde7546f0caa89c384fbca59d0233116a6f5959462ea4523a6837b250e5f9262d";
const codexDigest = "07ffab9d71aa0bae5324edbd3c4dfc4765bfabe7dd51ede5ffe10cb52b4c2f9976fb444758efbef14da7398333dba09821e5cee1bfe6e9e425b866e2f54a5bfa";

export const installTools = `set -eu
test "$(uname -m)" = x86_64
d=$(mktemp -d)
cd "$d"
curl -fsSL --retry 3 https://registry.npmjs.org/node-linux-x64/-/node-linux-x64-${nodeVersion}.tgz -o node.tgz
echo "${nodeDigest}  node.tgz" | sha512sum -c -
tar xOzf node.tgz package/bin/node > node
install -m 755 node /usr/local/bin/node
curl -fsSL --retry 3 https://registry.npmjs.org/@openai/codex/-/codex-${codexVersion}-linux-x64.tgz -o codex.tgz
echo "${codexDigest}  codex.tgz" | sha512sum -c -
tar xOzf codex.tgz package/vendor/x86_64-unknown-linux-musl/bin/codex > codex
install -m 755 codex /usr/local/bin/codex
ln -sfn /usr/local/bin/codex /usr/local/bin/apply_patch
rm node.tgz codex.tgz node codex
cd /
rmdir "$d"
test "$(node -v)" = v${nodeVersion}
test "$(codex --version)" = "codex-cli ${codexVersion}"`;

export const installLogseq = `set -eu
echo "${runtime.cli}  /tmp/logseq-cli.js" | sha256sum -c -
echo "${runtime.worker}  /tmp/db-worker-node.js" | sha256sum -c -
echo "${runtime.skillDigest}  /tmp/logseq-skill.md" | sha256sum -c -
if ! /sbin/ldconfig -p | grep -q libsecret-1.so.0; then
  apt-get update -qq
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends libsecret-1-0
fi
${Object.entries(keytarFiles).map(([path, digest]) => `echo "${digest}  /tmp/logseq-keytar/${path}" | sha256sum -c -
install -D -m 644 /tmp/logseq-keytar/${path} /opt/logseq/node_modules/keytar/${path}`).join("\n")}
node -e "require('/opt/logseq/node_modules/keytar')"
install -D -m 644 /tmp/logseq-skill.md /opt/logseq/.agents/skills/logseq-cli/SKILL.md
install -m 644 /tmp/logseq-cli.js /tmp/db-worker-node.js /opt/logseq/
rm /tmp/logseq-cli.js /tmp/db-worker-node.js /tmp/logseq-skill.md
printf '%s\\n' '#!/bin/sh' 'exec /usr/local/bin/node /opt/logseq/logseq-cli.js "$@"' > /usr/local/bin/logseq
chmod 755 /usr/local/bin/logseq
logseq --version
logseq skill show > /dev/null`;
