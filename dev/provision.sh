#!/bin/bash
set -euo pipefail
umask 077
report='__STACK_SIGNAL__'
stage=platform
signal_stack() {
  local message
  message=$(printf '{"Status":"%s","Reason":"%s","UniqueId":"station","Data":"%s"}' "$1" "$stage" "$2")
  curl -fsS --max-time 25 --retry 4 -X PUT -H 'Content-Type:' --data-binary "$message" "$report" >/dev/null
}
trap 'signal_stack FAILURE "station-unavailable" || true' ERR
test "$(uname -m)" = x86_64
test ! -e /var/lib/fanrelay/data/contest
useradd --system --create-home --home-dir /var/lib/fanrelay --shell /usr/sbin/nologin fanrelay
install -m 755 -d /opt/fanrelay
cd /opt/fanrelay
fetch() {
  curl -fsSL --proto '=https' --proto-redir '=https' --max-time 140 --retry 3 "$2" -o "$1"
  echo "$3  $1" | sha256sum --check -
}
stage=node
fetch node.txz https://nodejs.org/dist/v24.24.0/node-v24.24.0-linux-x64.tar.xz e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17
tar -xJf node.txz --strip-components=2 node-v24.24.0-linux-x64/bin/node
stage=fiber
fetch fnn.tgz https://github.com/nervosnetwork/fiber/releases/download/v0.10.1/fnn_v0.10.1-x86_64-linux-portable.tar.gz a60206ba5f7056ba939cb889c9468f9892f9279c4e735ff3cdd555a692586bd7
tar -xzf fnn.tgz fnn
stage=ckb
fetch chain.tgz https://github.com/nervosnetwork/ckb/releases/download/v0.210.0/ckb_v0.210.0_x86_64-unknown-linux-gnu-portable.tar.gz f7ea14476229883153eaef2f96aa3ae9e67c6f7254fe642aa06014cc6333d017
tar -xzf chain.tgz --strip-components=1 ckb_v0.210.0_x86_64-unknown-linux-gnu-portable/ckb
stage=fixtures
fetch fixture.tgz https://codeload.github.com/nervosnetwork/fiber/tar.gz/refs/tags/v0.10.1 47cfe7eb7afa57244608c92bc585a4e9411495f8d8ad102163ce79ce952d2e27
tar -xzf fixture.tgz --strip-components=1 fiber-0.10.1/tests/nodes/deployer/dev.toml fiber-0.10.1/tests/deploy/contracts fiber-0.10.1/tests/nodes/{1,2,3}/ckb/wallet fiber-0.10.1/tests/nodes/3/ckb/plain_key
stage=supervisor
chmod 755 node ckb fnn
./node -e 'const fs=require("node:fs");for(const [k,v] of Object.entries(JSON.parse(require("node:zlib").gunzipSync(Buffer.from(process.argv[1],"base64")))))fs.writeFileSync(k,v,{flag:"wx"})' '__PAYLOAD__'
chown -R root:fanrelay /opt/fanrelay
chmod -R g+rX /opt/fanrelay/tests
chmod 640 /opt/fanrelay/*.mjs
cd /var/lib/fanrelay
stage=initialize
runuser -u fanrelay -- /opt/fanrelay/node /opt/fanrelay/cloud.mjs init
stage=boot
cat >/etc/systemd/system/fanrelay-devnet.service <<'UNIT'
[Unit]
Description=FanRelay isolated Fiber test payments
After=network-online.target
Wants=network-online.target
StartLimitIntervalSec=0

[Service]
User=fanrelay
Group=fanrelay
WorkingDirectory=/var/lib/fanrelay
ExecStart=/opt/fanrelay/node /opt/fanrelay/cloud.mjs service
UMask=0077
Restart=always
RestartSec=15
TimeoutStopSec=40
KillMode=mixed
ProtectSystem=strict
ReadWritePaths=/var/lib/fanrelay
ProtectHome=yes
NoNewPrivileges=yes
PrivateTmp=yes
PrivateDevices=yes
RestrictSUIDSGID=yes
CapabilityBoundingSet=
LimitNOFILE=65536
Environment=RUST_LOG=warn
Environment=RAYON_NUM_THREADS=2
Environment=MALLOC_ARENA_MAX=2

[Install]
WantedBy=multi-user.target
UNIT
chmod 644 /etc/systemd/system/fanrelay-devnet.service
systemctl daemon-reload
systemctl enable --now fanrelay-devnet
stage=channels
for i in $(seq 1 105); do
  if test -s data/contest/station.json; then break; fi
  sleep 3
done
test -s data/contest/station.json
systemctl is-active --quiet fanrelay-devnet
stage=ready
# The stack only receives the public identity. No private node or app credentials.
public=$(base64 -w0 data/contest/station.json)
signal_stack SUCCESS "$public"
trap - ERR

