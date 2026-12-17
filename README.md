# FanRelay

**Run a song challenge. Pay the creator and the person who brought them in.**

Views tell an artist how many times a post played. FanRelay shows how many creators used the sound, which promoter brought them in, and what each approved video cost.

[Open FanRelay](https://music.fanrelay.app/) · [Watch the 3:29 demo](demo/FanRelay.mp4) · [Check payment receipts](https://music.fanrelay.app/demo) · [Judge guide](SUBMISSION.md) · [Set up Fiber](STATION.md)

**Dapps Over Apps** · Abdulkareem Oyeneye, Steven Hert and Tochuku Samuel  
[Market research and pilot economics](MARKET.md) · [Validation log](VALIDATION.md) · [Team and project history](SUBMISSION.md#team-and-project-history)

## One campaign, two payouts

A label wants to try a dance and a duet for the same hook. It funds one spot with **5 test CKB** on Nervos Fiber.

| Person | What they do | Outcome |
| --- | --- | --- |
| Artist | Sets the brief and reviews submissions in Studio | Compares both ideas and exports the results |
| Promoter | Shares a personal link or QR code | Earns 1 CKB when a referred video is approved |
| Creator | Follows the link and submits a public TikTok post | Earns the full 4 CKB on approval |

The artist can set the bonus to zero. A direct entry never earns a referral bonus. Each recipient claims separately and can use their balance to fund another campaign.

## Follow the recording

The [screen walkthrough](demo/FanRelay.mp4) uses three isolated profiles and a sample TikTok link. All four payments settled on a private Fiber devnet. The QR code in the recording points to that local session. To join online, use the [public sample brief](https://music.fanrelay.app/c/sample-4).

| Time | What to watch |
| --- | --- |
| 00:16 | Find a sound, choose two ideas and set the budget |
| 01:00 | Fund the campaign and verify the deposit |
| 01:28 | Create a promoter link and follow it as a creator |
| 02:01 | Review and approve the sample submission |
| 02:16 | Claim both rewards and inspect their separate receipts |
| 02:44 | Export the results and use the creator’s balance for a second release |

[Transcript](demo/transcript.txt) · [Captions](demo/FanRelay.srt) · [Campaign export](demo/results.csv) · [Signed records](demo/receipts.json)

Run `node demo/verify.mjs` to check all four signatures and amounts offline. The verification uses the public key in the records. It checks consistency within this recording. The hosted video page lists these same four receipts. See the [additional tests](VALIDATION.md) for five separate runs.

## Try all three roles

1. On the [home page](https://music.fanrelay.app/), choose **Try all three roles**. The guided run uses temporary profiles and a sample video entry.
2. Select **Get my promoter link**, **Join through my link**, then **Send sample entry**.
3. Choose **Review as artist**. Approve the sample and confirm the decision.
4. Collect the creator fee and the promoter bonus. Open **Wallet**, expand a payment and select **Verify receipt**.
5. Switch to **Artist** to check the two payment statuses. Select **Export results** for the CSV.

If the payment station is offline, [inspect a completed run](https://music.fanrelay.app/demo). Existing signed receipts remain available. New transfers require a live station.

For your own campaign, use **Launch campaign**. Choose a song or paste a TikTok sound or reference video. A creator submits the full video permalink. The artist checks the sound, ownership and disclosure manually. Anyone with a campaign link can view the brief. Only the owner can review entries.

## Run locally

Use **Node.js 24**. The server uses built-in SQLite and has no runtime package dependencies.

```sh
npm run check
npm start
```

Open [127.0.0.1:4190](http://127.0.0.1:4190). This starts a **practice ledger** in `data/campaigns.db`. No Fiber node is required. Music and TikTok links still need an internet connection. Use `PORT` to change the port or `RELAY_DB` for a different database file. Restart after editing the app to rebuild the worker.

To test Chrome on desktop and mobile layouts, install the optional browser test package in a clean checkout with Chrome installed.

```sh
npm install --no-save --package-lock=false @playwright/test@1.65.0
npm run test:browser
```

To run actual Fiber payments on a local private chain, follow the [three-node setup](STATION.md). The hosted build also uses a private devnet. It never asks for real funds or a seed phrase.

## How payment works

The station moves test CKB through open channels. It checks the sender’s payment and the recipient’s invoice before signing a receipt. FanRelay verifies the signature and matches the amount, job and payment hash before crediting a wallet. An uncertain transfer stays pending so a retry cannot issue a second payment.

The embedded wallet is custodial. Balances are tracked per profile on a shared receiving node. Keep your browser’s profile access key private. The hosted build disables external withdrawals and holds unused test CKB in the pool. Each signed receipt reports what the operator observed on the private network.

## Code map

| Path | Responsibility |
| --- | --- |
| [web](web/) | Pages, campaign forms, links, QR downloads and wallet activity |
| [worker/api.js](worker/api.js) | Campaigns, entries, reviews, attribution and claims |
| [worker/contest.js](worker/contest.js) | Signed station requests, settlement queue and receipt checks |
| [worker/wallet.js](worker/wallet.js) | Balances, reservations and reuse of earned funds |
| [dev/settler.mjs](dev/settler.mjs) | Fiber invoices, payments and durable journal |
| [drizzle](drizzle/) | Database schema and ledger views |
| [test](test/) | Automated checks for the API, ledger and video playback |

See [artwork and music credits](ARTWORK.md). FanRelay is an independent hackathon project. The example artists have no affiliation with the project.
