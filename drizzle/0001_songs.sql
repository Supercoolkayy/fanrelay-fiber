CREATE TABLE campaigns (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  network TEXT NOT NULL,
  title TEXT NOT NULL,
  artist TEXT NOT NULL,
  song TEXT NOT NULL,
  sound TEXT NOT NULL,
  art INTEGER NOT NULL,
  brief TEXT NOT NULL,
  prompt_a TEXT NOT NULL,
  prompt_b TEXT NOT NULL,
  sample INTEGER NOT NULL DEFAULT 0,
  creator INTEGER NOT NULL CHECK (creator>0),
  promoter INTEGER NOT NULL CHECK (promoter>=0),
  spots INTEGER NOT NULL CHECK (spots BETWEEN 1 AND 100),
  listed INTEGER NOT NULL,
  phase TEXT NOT NULL CHECK (phase IN ('draft','deposit','funded','live','paused','closed')),
  expires INTEGER NOT NULL,
  created INTEGER NOT NULL,
  invoice TEXT,
  deposit_hash TEXT UNIQUE
);
--> statement-breakpoint
CREATE INDEX campaigns_owner ON campaigns(owner,network,created);
--> statement-breakpoint
CREATE INDEX campaigns_public ON campaigns(network,listed,phase,created);
--> statement-breakpoint
CREATE TABLE referrals (
  code TEXT PRIMARY KEY,
  campaign TEXT NOT NULL REFERENCES campaigns(id),
  member TEXT NOT NULL,
  UNIQUE(campaign,member)
);
--> statement-breakpoint
CREATE INDEX referrals_member ON referrals(member);
--> statement-breakpoint
CREATE TABLE entries (
  id TEXT PRIMARY KEY,
  campaign TEXT NOT NULL REFERENCES campaigns(id),
  member TEXT NOT NULL,
  referrer TEXT,
  url TEXT NOT NULL,
  video_key TEXT NOT NULL,
  concept TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  feedback TEXT,
  created INTEGER NOT NULL,
  reviewed INTEGER,
  UNIQUE(campaign,video_key)
);
--> statement-breakpoint
CREATE UNIQUE INDEX one_active_entry ON entries(campaign,member) WHERE status!='rejected';
--> statement-breakpoint
CREATE INDEX submissions_by_member ON entries(member,created);
--> statement-breakpoint
CREATE INDEX submissions_by_promoter ON entries(referrer,created);
--> statement-breakpoint
CREATE TABLE claims (
  hash TEXT PRIMARY KEY,
  entry TEXT NOT NULL REFERENCES entries(id),
  role TEXT NOT NULL CHECK (role IN ('creator','promoter')),
  state TEXT NOT NULL CHECK (state IN ('sending','paid','failed')),
  created INTEGER NOT NULL,
  settled INTEGER,
  fee TEXT
);
--> statement-breakpoint
CREATE UNIQUE INDEX one_payout ON claims(entry,role) WHERE state!='failed';
--> statement-breakpoint
CREATE TABLE limits (
  bucket TEXT PRIMARY KEY,
  hits INTEGER NOT NULL,
  expires INTEGER NOT NULL
);

