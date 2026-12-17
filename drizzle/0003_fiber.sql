CREATE TABLE fiber_service(
  slot INTEGER PRIMARY KEY CHECK(slot=1),
  last_seen INTEGER NOT NULL,
  genesis TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE fiber_receipts(
  ticket TEXT PRIMARY KEY,
  hash TEXT UNIQUE NOT NULL,
  payload TEXT NOT NULL,
  signature TEXT NOT NULL,
  created INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX fiber_funding_jobs ON campaigns(network,phase,created);
--> statement-breakpoint
CREATE INDEX fiber_reward_jobs ON claims(state,created);
--> statement-breakpoint
CREATE VIEW fiber_queue AS
  SELECT c.deposit_hash AS ticket,
    CASE WHEN c.wallet_state='sending' THEN 'reuse' ELSE 'fund' END AS kind,
    (c.creator+c.promoter)*c.spots AS amount, c.created AS created
  FROM campaigns c
  WHERE c.network='fiber-devnet' AND c.phase='deposit' AND c.deposit_hash LIKE 'job-%'
  UNION ALL
  SELECT p.hash, p.role,
    CASE WHEN p.role='creator' THEN c.creator ELSE c.promoter END, p.created
  FROM claims p JOIN entries e ON e.id=p.entry JOIN campaigns c ON c.id=e.campaign
  WHERE c.network='fiber-devnet' AND p.state='sending' AND p.hash LIKE 'job-%'
    AND p.destination='wallet' AND e.status='approved';

