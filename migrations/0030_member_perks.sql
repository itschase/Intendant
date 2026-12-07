CREATE TABLE member_perks (
  guild_id TEXT NOT NULL REFERENCES guilds(id),
  id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  required_role_id TEXT,
  reward_url TEXT NOT NULL,
  claim_cap INTEGER NOT NULL CHECK (claim_cap BETWEEN 1 AND 10000),
  claim_count INTEGER NOT NULL DEFAULT 0 CHECK (claim_count >= 0 AND claim_count <= claim_cap),
  created_at INTEGER NOT NULL,
  closed_at INTEGER,
  PRIMARY KEY (guild_id,id)
);

CREATE INDEX member_perks_by_guild_created ON member_perks (guild_id,(closed_at IS NOT NULL),created_at DESC,id DESC);
CREATE INDEX member_perks_active ON member_perks (guild_id) WHERE closed_at IS NULL;

CREATE TABLE member_perk_claims (
  guild_id TEXT NOT NULL,
  perk_id TEXT NOT NULL,
  member_id TEXT NOT NULL,
  receipt TEXT NOT NULL,
  claimed_at INTEGER NOT NULL,
  PRIMARY KEY (guild_id,perk_id,member_id),
  FOREIGN KEY (guild_id,perk_id) REFERENCES member_perks(guild_id,id) ON DELETE CASCADE
);
