import { keytarFiles, lui, releaseFiles, type Release } from "./runtime.ts";

export const codexVersion = "0.178.0";
const nodeVersion = "26.15.1";

// npm dist.integrity for the pinned Linux x64 tarballs, in sha512sum format.
const nodeDigest = "f367f060ddc2aad5737a425537d5f8da7bd4735e6ac11ee47e04f4fa78e6c47fde7546f0caa89c384fbca59d0233116a6f5959462ea4523a6837b250e5f9262d";
const codexDigest = "07ffab9d71aa0bae5324edbd3c4dfc4765bfabe7dd51ede5ffe10cb52b4c2f9976fb444758efbef14da7398333dba09821e5cee1bfe6e9e425b866e2f54a5bfa";

export const installTools = `set -eu
test "$(uname -m)" = x86_64
apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends libsecret-1-0 ripgrep jq python3 && rm -rf /var/lib/apt/lists/* && ln -sf /usr/bin/python3 /usr/local/bin/python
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
test "$(codex --version)" = "codex-cli ${codexVersion}"
rg --version
jq --version
python --version`;

export function installLogseq(release: Release) {
  const { runtime } = releaseFiles(release);
  return `set -eu
echo "${runtime.cli}  /tmp/logseq-cli.js" | sha256sum -c -
echo "${runtime.skillDigest}  /tmp/logseq-skill.md" | sha256sum -c -
echo "${runtime.worker}  /tmp/db-worker-node.js" | sha256sum -c -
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
}

export const installNative = `set -eu
echo "${lui.tarDigest}  /tmp/lui.tar.gz" | sha256sum -c -
mkdir -p /opt
tar xzf /tmp/lui.tar.gz --no-same-owner -C /opt
rm /tmp/lui.tar.gz
cd /opt/logseq-native
echo "${lui.worker}  Resources/logseq-db-worker" | sha256sum -c -
node -e "if(require('./Resources/native-build.json').logseq_revision !== '${lui.commit}') process.exit(1)"
apt-get update -qq
DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends xvfb xauth libgl1 libpangocairo-1.0-0 libpangoft2-1.0-0 libgtk-3-0t64 libgl1-mesa-dri fonts-dejavu-core && rm -rf /var/lib/apt/lists/*
bin/LogseqNative --help
Resources/logseq-db-worker --version`;

export const installNativeCli = `set -eu
echo "${lui.cli}  /tmp/logseq-cli.js" | sha256sum -c -
echo "${lui.skillDigest}  /tmp/logseq-skill.md" | sha256sum -c -
${Object.entries(keytarFiles).map(([path, digest]) => `echo "${digest}  /tmp/logseq-keytar/${path}" | sha256sum -c -
install -D -m 644 /tmp/logseq-keytar/${path} /opt/logseq/node_modules/keytar/${path}`).join("\n")}
node -e "require('/opt/logseq/node_modules/keytar')"
install -D -m 644 /tmp/logseq-skill.md /opt/logseq/.agents/skills/logseq-cli/SKILL.md
install -m 644 /tmp/logseq-cli.js /opt/logseq/
rm /tmp/logseq-cli.js /tmp/logseq-skill.md
cat <<'WRAP' > /usr/local/bin/logseq
#!/bin/sh
if [ -z "\${LOGSEQ_CLI_BASE_URL:-}" ] && [ -r /tmp/logseq-bench/server-list ]; then
  _p=$(awk 'NF==2{p=$2} END{print p}' /tmp/logseq-bench/server-list)
  [ -n "$_p" ] && export LOGSEQ_CLI_BASE_URL="http://127.0.0.1:$_p"
fi
exec /usr/local/bin/node /opt/logseq/logseq-cli.js "$@"
WRAP
chmod 755 /usr/local/bin/logseq
logseq --version
logseq skill show > /dev/null`;
