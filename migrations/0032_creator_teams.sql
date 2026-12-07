-- Creator review queues do not grant Discord permissions or publish messages.
CREATE TABLE creator_teams (
  guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (guild_id,id)
);
CREATE TABLE creator_team_contributors (
  guild_id TEXT NOT NULL,
  team_id TEXT NOT NULL,
  member_id TEXT NOT NULL,
  PRIMARY KEY (guild_id,team_id,member_id),
  FOREIGN KEY (guild_id,team_id) REFERENCES creator_teams(guild_id,id) ON DELETE CASCADE
);
CREATE TABLE creator_team_drafts (
  guild_id TEXT NOT NULL,
  team_id TEXT NOT NULL,
  id TEXT NOT NULL,
  member_id TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  url TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','returned')),
  note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  PRIMARY KEY (guild_id,team_id,id),
  FOREIGN KEY (guild_id,team_id) REFERENCES creator_teams(guild_id,id) ON DELETE CASCADE
);
CREATE INDEX creator_team_drafts_recent ON creator_team_drafts(guild_id,team_id,(status='pending') DESC,created_at DESC,id);
CREATE INDEX creator_team_author_recent ON creator_team_drafts(guild_id,team_id,member_id,created_at DESC,id);
CREATE INDEX creator_team_pending ON creator_team_drafts(guild_id,team_id) WHERE status='pending';
