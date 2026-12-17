# FanRelay for the Nervos Fiber hackathon

[Open the app](https://music.fanrelay.app/) · [Payment evidence](https://music.fanrelay.app/demo) · [Station health](https://music.fanrelay.app/api/health)

Built by Abdulkareem Oyeneye. This is a separate implementation of FanRelay for Nervos Fiber. It uses its own profiles, database, payment code and test network.

## The customer

Start with independent Afrobeats labels in Lagos. A release manager who pays for reach still has to recruit creators, match submissions to promoters and reconcile dozens of small payments. A link on a poster or in a group chat turns that process into a campaign with a measurable outcome.

A label funds a fixed number of video spots, sets the creator fee and decides whether to reward referrals. Studio measures the cost per approved video for each idea. That number includes earned referral bonuses. It says nothing about future reach, streams or virality.

## What to check

| Action | Evidence |
| --- | --- |
| Fund one spot for 5 test CKB | Publishing unlocks after the pool receives the payment. |
| Submit through a personal link | The entry is attributed to the promoter. The artist can approve or decline it. |
| Claim as two recipients | The creator and promoter see distinct payment hashes for 4 CKB and 1 CKB. |
| Check the ledger | Studio shows both payments. The CSV records the idea, referral and payment states. |
| Fund again from the creator wallet | A separate 4 CKB payment funds another campaign and reduces the available balance. |

For the fastest review, use the [guided workflow](README.md#try-all-three-roles). For a separate-profile test, use three browser profiles or devices. Open the artist’s published URL as the promoter, then open the promoter’s link as the creator. Use a song and video you have permission to promote.

## What runs live

The hosted app uses SQLite-compatible D1 storage and a private Fiber devnet with an artist fund, campaign pool and managed receiving wallet. The station checks both nodes before signing a receipt. It must be online for new payments. You can inspect completed receipts while it is offline.

The guided tour uses a sample entry. The recorded walkthrough uses a placeholder TikTok permalink. Artist approval is manual. No TikTok ownership, engagement or algorithmic ranking is inferred. The default local preview uses an isolated practice ledger. Test CKB has no cash redemption. No commercial fee is collected.

## Pilot and business model

Invite three independent labels to run one release each. Compare cost per approved post, time to payment, and whether the label wants to repeat the campaign. Record the number of submissions, approvals and paid referrals alongside the cost.

A proposed 5% fee on approved rewards would generate $120,000 in annual gross fees if 100 labels each spent $2,000 on approved rewards every month. This scenario assumes $2.4 million in yearly reward volume. It is a pricing hypothesis. No customer or revenue figures are claimed.

Before a commercial launch, the project needs creator verification, disputes, refunds of unused budgets, secure account recovery, operational monitoring and a review of real-money custody.
