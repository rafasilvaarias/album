-- One row per discovered version.
-- seed: 1..11,881,376 (= 26^5, one per possible 5-letter name)
CREATE TABLE IF NOT EXISTS versions (
  seed INTEGER PRIMARY KEY
    CHECK (seed BETWEEN 1 AND 11881376),
  name TEXT NOT NULL UNIQUE
    CHECK (name GLOB '[A-Z][A-Z][A-Z][A-Z][A-Z]'),
  date TEXT NOT NULL            -- ISO date: YYYY-MM-DD
    CHECK (date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')
);
