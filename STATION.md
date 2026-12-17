# Run a private Fiber payment station

## Quick start on Windows

Use an isolated Windows test host. This harness uses only public test fixtures. Never give these keys real assets. Use the official [Fiber 0.10.1 release and tagged source](https://github.com/nervosnetwork/fiber/releases/tag/v0.10.1) and [CKB 0.210.0](https://github.com/nervosnetwork/ckb/releases/tag/v0.210.0). Verify release checksums before running. Extract into `data/official` or set `RELAY_BINARIES` to an equivalent directory containing these paths.

- `fnn.exe`
- `fiber-0.10.1/tests/nodes` and `fiber-0.10.1/tests/deploy/contracts` from the tagged source
- `ckb_v0.210.0_x86_64-pc-windows-msvc/ckb.exe`

Use PowerShell 7 from the project root. Start a two-hour local session in the first terminal. Leave it open until you finish.

```powershell
./dev/contest.ps1
```

Once the channels are ready, run the following in a second terminal. The test uses an isolated application database and exercises real private-chain transfers. The preview uses a separate database in `data/contest`.

```powershell
npm run build
node dev/contest-test.mjs
npm run devnet
```

Open [127.0.0.1:4191](http://127.0.0.1:4191) and choose **Try all three roles**. Stop the preview with Ctrl+C. The node harness ends at the session deadline. You can set an explicit future UTC deadline with `-EndUtc`. Keep ports 19314, 19427, 19437 and 19467 on loopback. Keep `data/contest` private.

Run one harness per chain. The hosted bridge is opt-in. Leave the `online` marker absent for local work. The preview pulls jobs only from its own loopback server. A new local identity cannot settle hosted jobs.

## What this deployment actually transfers

The public interface uses native Fibd invoices on an isolated CKB dev chain. The operator runs three nodes. One funds campaigns from a shared test allocation, one holds campaign budgets, and one receives rewards into separate managed wallet accounts. An artist can also use their earned test CKB from that third node to fund the second. A transfer never goes to an arbitrary address. This is neither the shared CKB testnet nor mainnet. External funding and withdrawals are disabled on this deployment.

The hosted app never receives the node keys, profile keys from other services or invoice preimages. Each app profile is local to its browser origin. Save the private profile key before moving to a different domain. The original practice ledger remains separate. No old demonstration credit is converted.

## Who verifies a receipt

The API reserves a transfer once in SQLite or D1. The operator's outbound station sees an opaque job identifier, kind and shannon amount. Its destinations are fixed in code. It checks the private chain genesis, connected channel outpoints and peers. It creates the invoice on the receiving node, checks it on the sender, records the invoice in a local journal, marks the send before calling Fiber, then checks Success on the sender and Paid on the receiving invoice.

The station signs a receipt with a dedicated P-256 key. The hosted service checks the signature, freshness, chain identity, job, kind, hash uniqueness and exact amount before finalizing the payment. The wallet only credits settled payments. If acknowledgement is lost, the same payment hash can be reconciled. A send with an uncertain outcome stays reserved. Never clear the journal or reissue an ambiguous payment manually. A job held in the journal with sent=1 needs an operator to compare get_payment and get_invoice at the stored hash.

The browser verifies a FanRelay attestation. This is evidence from the operator of the two nodes. It is not an independently verifiable proof of economic value or an on-chain transaction. Payment receipts contain no email, TikTok link, bearer key or preimage. Aggregate activity separates guided runs from ordinary campaigns. It measures transfers, not unique people. The reference video was recorded on a different devnet.

## Browser tests with Fiber

Install the optional browser test dependency described in the [README](README.md). With the station running, try the guided campaign in a fresh in-memory database.

```powershell
$env:PILOT='1'
node dev/browser.mjs
Remove-Item Env:PILOT
```

## Optional five-node integration tests

Use a separate working copy for this earlier integration harness. The signed three-node demo follows the procedure above.

Use PowerShell 7. Leave the terminal open. The script creates a unique test folder, allocates genesis CKB for five test nodes and starts loopback RPCs. CKB uses 18314 and the pool, artist, creator, promoter and wallet use 18427, 18437, 18447, 18457 and 18467. Do not expose these ports.

```powershell
./dev/start.ps1
Start-Sleep -Seconds 12
node dev/channels.mjs
node dev/record.mjs
node dev/verify.mjs
node dev/wallet-test.mjs
```

Run this in a copy. Recording produces a new `assets/proof.json` and `outputs/walkthrough.webm`. Re-encode the new recording before rebuilding, keeping the proof and video from the same run.

```sh
ffmpeg -i outputs/walkthrough.webm -vf fps=15 -c:v libx264 -pix_fmt yuv420p -crf 23 -preset medium -movflags +faststart assets/walkthrough.mp4
node scripts/build.mjs
```

The verifier checks genesis, peer public keys, channel outpoints, unique hashes, amounts and both node states. A fresh chain cannot independently query an old local payment. Run the recorder first to create your own matching evidence. No preimages, node secrets or data directories are included in the release. Stop only the processes started by the harness after checking their IDs against the matching test folder's processes.json.

To interact manually after channel setup, launch a separate local instance in PowerShell.

```powershell
$env:FIBER_NETWORK = 'fibd'
$env:FIBER_RPC_URL = 'http://127.0.0.1:18427'
$env:WALLET_RPC_URL = 'http://127.0.0.1:18467'
$env:RELAY_DB = 'data/devnet.db'
node server.mjs
```

Pay the exact funding invoice with the artist node. When WALLET_RPC_URL is configured, an approved participant can tap Add to wallet. The managed node creates the exact receiving invoice and the pool pays it. Without the wallet node the legacy direct invoice option is available. To transfer out of the managed wallet, create a receiving invoice with native Fibd currency for the chosen withdrawal amount. One CKB equals 100,000,000 shannons. For a private remote test node use authenticated HTTPS with server-only `FIBER_AUTH` and `WALLET_AUTH` on separate restricted RPC paths behind a restricted gateway. Never put a raw node RPC on the internet.

## Optional hosting and station handoff

The hosted UI lives at [music.fanrelay.app](https://music.fanrelay.app). It shares a deployment and payment database with the original Sites address used by the station. Check [health](https://music.fanrelay.app/api/health) for a recent heartbeat. The receipt page works independently of the station. A managed profile key is local to a browser origin.

To prepare a clean test station, run `node dev/lightsail.mjs`. Review `dev/provision.sh` and the generated `outputs/fanrelay-fiber-lightsail.json` before using CloudFormation in Frankfurt. The template creates a billable Linux micro instance. Check pricing and account eligibility. Only the Lightsail console SSH range is requested. The test network uses loopback ports. The server downloads checksum-pinned binaries and fixtures, creates fresh identities and stores them on the instance disk. Its systemd unit restarts on boot. It has no application database credentials and no permissions on the existing FanRelay infrastructure.

1. Wait for the CloudFormation stack to succeed. Read the base64 JSON in StationPublicIdentity. Verify the x and y coordinates, devnet genesis and slot against `/var/lib/fanrelay/data/contest/station.json` if needed. Never upload a private key or copy an active node database onto a second server.
2. Deploy the station-aware worker first. Set `draining: true` on the old FIBER_STATION configuration. Check that health shows offline with zero unsettled transfers and the previous journal has no unknown outcomes. Keep the old process alive until all old jobs have settled. If any payment is uncertain, reconcile it on its original node. Do not transfer it to the new queue.
3. Publish the new public identity as FIBER_STATION with a `previous` list of the retired public keys and their genesis values. Only the active key can send payment confirmations. The old keys verify historical receipts. Each new station gets a unique queue prefix. Do not reuse a slot with a fresh journal. The private devnet is replenished from test fixtures. Only managed test credits carry forward.
4. Confirm a fresh heartbeat and a new guided deposit, creator fee and promoter bonus at the public URL. Check pre-existing receipts. Stop the original local session after handoff. Check the systemd service and its journal after a reboot. If a handoff must be reversed, drain and reconcile the active station first.

This deployment is a single host. Reboots preserve the disk. Deleting the instance would destroy its local state. Secure a consistent offline backup before replacing it. Stopping a Lightsail instance does not end billing. Never use this station for assets with monetary value.
