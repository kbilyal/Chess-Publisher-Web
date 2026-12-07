CREATE TABLE IF NOT EXISTS cloud_web_mutation_receipts (
  cloud_tournament_id TEXT NOT NULL,
  mutation_id TEXT NOT NULL,
  body_hash TEXT NOT NULL,
  revision INTEGER NOT NULL,
  PRIMARY KEY (cloud_tournament_id, mutation_id),
  FOREIGN KEY (cloud_tournament_id, revision)
    REFERENCES cloud_revisions (cloud_tournament_id, revision) ON DELETE CASCADE
);
