# FanRelay · Dapps Over Apps

**One song, two people to pay.** A creator makes the video. A promoter finds the creator. FanRelay lets an artist approve the work once and see both payments independently.

[Open the app](https://music.fanrelay.app/) · [Watch the 3:29 walkthrough](https://music.fanrelay.app/demo) · [Market and business case](MARKET.md) · [Test record](VALIDATION.md)

## Review in three and a half minutes

| Time | What to inspect |
| --- | --- |
| 00:16 | Choose a song and set two ways for creators to use it. The example artist is unaffiliated. |
| 01:00 | Fund one spot for 5 test CKB. Publishing waits for the pool to receive the deposit. |
| 01:28 | Share the promoter’s personal link and open it as the creator. |
| 02:01 | Review the sample link in Studio. A click alone earns no referral bonus. |
| 02:16 | Claim 4 test CKB as the creator and 1 as the promoter. Compare the payment hashes. |
| 02:44 | Export the campaign and reuse the creator’s 4 test CKB for another brief. |

For a live test, [check the station](https://music.fanrelay.app/api/health) and choose **Try all three roles** on the [home page](https://music.fanrelay.app/) while online. The test fund is shared. The guided run uses temporary profiles and a sample entry. To test a real submission, use three browser profiles and an authorised sound and video. Use the [public sample brief](https://music.fanrelay.app/c/sample-4) instead of the local QR code in the recording.

**If the station is offline**, the hosted interface, [recording](https://music.fanrelay.app/demo), [export](demo/results.csv) and [signed records](demo/receipts.json) remain available. Fresh payments depend on the operator's local machine. Judges can run `node demo/verify.mjs` without it. The default local preview uses a separate practice ledger.

## How an approval becomes two payments

```text
Artist, promoter and creator profiles
                  |
        Web app and hosted API
                  |
    D1 campaign, attribution and claim records
                  |
        Reserved settlement jobs      <--- signed station receipts
                  |                                   ^
        Outbound station poll                         |
                  |                                   |
           Local SQLite journal + Fiber RPC checks ---+
                  |
   [Test fund] ---> [Campaign pool] ---> [Managed wallet]
                        ^                      |
                        +--- reuse earnings ---+
```

1. The [campaign API](worker/api.js) stores the brief, spots, amounts and referral. It checks the campaign owner’s right to review a post. The creator and referrer must be different profiles. A direct entry has no promoter claim.
2. The [queue](worker/contest.js) reserves each transfer. The [wallet ledger](worker/wallet.js) distinguishes rewards due from settled amounts and reserves earnings used for a new budget. The hosted app holds no Fiber spending keys.
3. The [station](dev/settler.mjs) checks the chain genesis, known peers and open channels. For each job it gets a native Fibd invoice from the destination, parses it on the paying node, journals the hash and records the send attempt before calling `send_payment`. If the outcome is unclear, it reconciles the original hash. An unresolved send can require manual intervention.
4. The station checks `get_payment` for Success and `get_invoice` for Paid, then signs a receipt. The API checks the key, freshness, network, job, kind, amount and unique hash before recording settlement. Each role has a distinct transfer. The two claims can complete at different times.
5. A creator can fund another brief from the managed wallet over the reverse channel. This creates a new transfer. It does not issue another reward.

**Why Fiber?** A label funds once and may owe dozens of small payments to different people. Open payment channels let the station pay each claim without a separate CKB base-layer transaction per post. Reuse sends value back towards the pool. Channel funding, capacity and rebalancing remain operational costs.

## Trust and scope

The build uses Node.js 24, JavaScript, a Workers-style API with D1-compatible SQL, local SQLite, CKB 0.210.0 and three Fiber 0.10.1 nodes on a private devnet. See [setup](STATION.md) and [schema](drizzle/). The operator controls all three nodes. Each recipient sees a profile balance within one shared wallet. A signed receipt attests to what the operator observed on the private network.

The recording uses a placeholder TikTok permalink. Ownership, sound and disclosure are manually reviewed. There is no automatic TikTok verification, commercial fee, cash redemption, external withdrawal or automatic refund of unused capacity. The hosted test caps a campaign at 50 test CKB.

## Team and project history

**Dapps Over Apps** · Abdulkareem Oyeneye, lead project manager and developer · Steven Hert, developer · Tochuku Samuel, developer.

FanRelay’s name and music promotion concept predate this event. For the Nervos submission we built a separate application with its own profiles, database, campaign flow, three-node Fiber settlement, claim journal, signed receipts and balance reuse. It does not share accounts, balances or payment services with the earlier product. The [code tested](https://github.com/Supercoolkayy/fanrelay-fiber/tree/9ab78981b7f81dae52ef9e21a1b7eb58a43fda6a) is available for review.

## Next release

First, test three independent Lagos release teams against their previous campaign records. Add creator ownership checks, review deadlines, appeals, unused-budget returns and account recovery. Then test station restarts, monitoring and liquidity under a sustained workload. Decide on self-custody or a regulated provider and complete security, rights and Nigerian regulatory review before handling anything redeemable. [Pilot, economics and go-to-market](MARKET.md)
