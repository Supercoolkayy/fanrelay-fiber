ALTER TABLE claims ADD COLUMN destination TEXT NOT NULL DEFAULT 'external' CHECK (destination IN ('external','wallet'));
--> statement-breakpoint
ALTER TABLE campaigns ADD COLUMN wallet_state TEXT CHECK (wallet_state IN ('sending','paid'));
--> statement-breakpoint
CREATE TABLE withdrawals (
  hash TEXT PRIMARY KEY,
  member TEXT NOT NULL,
  network TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK(amount>0),
  state TEXT NOT NULL CHECK(state IN ('sending','paid','failed')),
  created INTEGER NOT NULL,
  settled INTEGER
);
--> statement-breakpoint
CREATE INDEX customer_withdrawals ON withdrawals(member,network,created);
--> statement-breakpoint
CREATE VIEW wallet_ledger AS
  SELECT CASE WHEN p.role='creator' THEN e.member ELSE e.referrer END AS member,c.network,
    CASE WHEN p.role='creator' THEN c.creator ELSE c.promoter END AS amount,
    p.hash,p.role AS kind,p.state,c.title,p.settled AS created
    FROM claims p JOIN entries e ON e.id=p.entry JOIN campaigns c ON c.id=e.campaign
    WHERE p.destination='wallet' AND p.state='paid'
  UNION ALL
  SELECT owner,network,-(creator+promoter)*spots,deposit_hash,'campaign',wallet_state,title,created
    FROM campaigns WHERE wallet_state IS NOT NULL
  UNION ALL
  SELECT member,network,-amount,hash,'withdrawal',state,'Fiber withdrawal',created
    FROM withdrawals WHERE state!='failed';

