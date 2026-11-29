CREATE TABLE IF NOT EXISTS projector_activations (
  fingerprint TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  model TEXT NOT NULL,
  created INTEGER NOT NULL,
  approved INTEGER,
  expires INTEGER,
  license TEXT
);
CREATE INDEX IF NOT EXISTS projector_activations_created ON projector_activations(created DESC);
