import { keytarFiles, lui, releaseFiles, type Release } from "./runtime.ts";

export { DEFAULT_CODEX_CLI_VERSION as codexVersion } from "niceeval/sandbox";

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
