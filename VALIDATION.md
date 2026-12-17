# FanRelay test record

**17 December 2026 · Nervos Fiber private devnet · [Code tested](https://github.com/Supercoolkayy/fanrelay-fiber/tree/9ab78981b7f81dae52ef9e21a1b7eb58a43fda6a)**

[Video and receipts](https://music.fanrelay.app/demo) · [Test harness](dev/contest-test.mjs) · [How to run the nodes](STATION.md)

## Three different checks

| Check | What we observed | Limit |
| --- | --- | --- |
| Recorded campaign | The [CSV](demo/results.csv) has one approved referral, concept B, with separate paid creator and promoter columns. [Four signed records](demo/receipts.json) cover funding, both claims and reuse. | Three browser profiles, one sample TikTok URL. The artist review is a human decision. |
| Repeated settlement | Five fresh executions of the same integration test completed. The log below contains 20 distinct Fiber payment hashes. In each run the creator claim was submitted twice. The queue delivered one creator reward and one promoter bonus. | Local operator, pre-opened channels, synthetic profiles and test CKB. These are separate runs from the video. |
| Interface and safeguards | All seven [automated tests](test/app.test.mjs) passed. The [separate-profile browser check](dev/multiplayer.mjs) also passed with viewports of 1,200, 375 and 390 pixels. It covered unlisted sharing, attribution across refresh, concurrent claims, CSV reconciliation and reuse. | The multi-profile browser check uses the practice ledger. The integration test above exercises Fiber. |

## Verify the recording in under a minute

Use Node.js 24 from the repository root. No network or private key is needed for this step.

```sh
node demo/verify.mjs
```

The [verifier](demo/verify.mjs) checks each P-256 signature against the public key included with the recording, compares the signed payload with the displayed data, checks the four amounts and distinct hashes, and checks the sample export. The key is supplied with the evidence. This checks the consistency of the operator’s records. It cannot prove identity, TikTok ownership or mainnet settlement.

The recipient received **4 test CKB** for the video. The promoter received **1 test CKB**. The creator then spent those same **4 test CKB** on a new campaign. Counting that reuse as fresh customer spend would double count the reward.

## Repeat the integration test

Start an isolated chain and three Fiber nodes using [STATION.md](STATION.md). From a separate terminal at the project root with Node.js 24, run:

```sh
node scripts/build.mjs
node scripts/validate-artifact.mjs
node --test test/app.test.mjs
node dev/contest-test.mjs
```

We ran the last command five times in sequence. Each process used a new in-memory application database, three fresh profile keys and a new queue slot. They shared a running private chain, channels and station journal. Each run requested a 5 CKB deposit, sent the same creator claim twice around the promoter claim, checked the 4 and 1 balances and signatures, and reused the 4. It also checked that an offline station blocks funding, a mismatched slot cannot take jobs, and a retired key can verify history without authorising new payments.

| Run | UTC start | Whole test process | Transfers | Assertions |
| --- | --- | ---: | ---: | --- |
| 1 | 21:17:31.673 | 2.783 s | 4 | Passed |
| 2 | 21:17:34.460 | 1.623 s | 4 | Passed |
| 3 | 21:17:36.084 | 1.333 s | 4 | Passed |
| 4 | 21:17:37.417 | 1.215 s | 4 | Passed |
| 5 | 21:17:38.633 | 1.154 s | 4 | Passed |

These durations include process startup and API assertions. The harness explicitly advances the queue. It skips the normal polling delay and excludes node startup, TikTok posting and human review. Do not interpret these times as public payment latency, throughput or an uptime commitment.

## Payment log

These are the station’s acknowledgement timestamps and payment hashes. Values are test CKB. The private network has no public block explorer for these payments. A new run will produce different hashes.

```csv
run,acknowledged_utc,kind,test_ckb,payment_hash
1,2026-12-17T21:17:33.081Z,fund,5,0x437b75780793f34d01d35380595c22b4011df91f064bcfa4187d01d02508d286
1,2026-12-17T21:17:33.440Z,creator,4,0x08be7e69bed81501da85732b5462ba4d9b9eea9fee2558ece30a8dedb00d9b26
1,2026-12-17T21:17:33.750Z,promoter,1,0xd6a247a8e89a343dc27c1664d279dfea0b989476311aadf08660cf06db42794f
1,2026-12-17T21:17:34.388Z,reuse,4,0x8d71c1a8a34d2a54831766d64d1a5e1774d291e0335d5e9e9f90d0290c79b6b5
2,2026-12-17T21:17:35.288Z,fund,5,0xd5456b5f31a6b04b648ba5c801ddafdf2c3667e734320a8311ff36cd17040985
2,2026-12-17T21:17:35.521Z,creator,4,0x8eca1e8c7cd606909a58872d1fb15fab7a348770c5f7fcf67bbdac0b11633809
2,2026-12-17T21:17:35.712Z,promoter,1,0x4c7188b59ff893f0e148115df8cf99330af8da0cb598d1a4d4ebc1434dcf6025
2,2026-12-17T21:17:36.030Z,reuse,4,0xe9bc726a46b5b33a6a918a7bbb8ef58a1694db6cefd54df928e1d7edbcbe6546
3,2026-12-17T21:17:36.656Z,fund,5,0xfe17e1f44149d5614068c4f0850cd18518e4ee1fa5b196e45debe3d7093a75dc
3,2026-12-17T21:17:36.952Z,creator,4,0x47021ab2faca75b608311402127f11067d6303d3ac0ea526e136a34dc2bb38ff
3,2026-12-17T21:17:37.136Z,promoter,1,0x8a61ef0fae3d9e702e0e9d6e9d188159779d9d74f1ad29e3f566ef772acc00a5
3,2026-12-17T21:17:37.367Z,reuse,4,0x93db1787f00f1c0cb3fc5750d56152e06138cfa70d2bd38d850b081cb04f3cd3
4,2026-12-17T21:17:37.970Z,fund,5,0x69958ee37258efd7f5815df1c3eed0c910774051767449fd5e1f8cb7127c9259
4,2026-12-17T21:17:38.187Z,creator,4,0xdacf4cffcff03e1894620ab65eae65ce6b06ceb822870dbf2947c7bf98504fdf
4,2026-12-17T21:17:38.368Z,promoter,1,0x73d0eaefc383721adfe3ced333578e3b3dff8505ab52c6742cd12c50e119edfc
4,2026-12-17T21:17:38.595Z,reuse,4,0x32250d7c9812a489c0a859e2d07b6c127f87acdcb468a7bd6e422cdb5bb4aa20
5,2026-12-17T21:17:39.099Z,fund,5,0x96c1b19a87866cfd30c2de1222491f2240a9ee2036815e1641b5d70b79f92657
5,2026-12-17T21:17:39.316Z,creator,4,0x27177d004c186a8d6cfdfa1c93d79aca1dd110b15c261956d980c72d765f3f70
5,2026-12-17T21:17:39.489Z,promoter,1,0xc9fb01f1784706bc6143aedbebf0b13503e07af959b948ddc50d95ac90356fdd
5,2026-12-17T21:17:39.725Z,reuse,4,0x0ce621626d22791700be78b10de768e1ef73f6e84ed7c0d0449ed1b0f948d721
```

## Still unproven

A successful payment cannot tell us whether a creator owns a post. Human review, anti-collusion controls, account recovery, channel liquidity in sustained use, paid customer retention and real-money settlement need separate validation.
