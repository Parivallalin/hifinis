-- hifinis.com waiting list (Cloudflare D1 "hifinis-site"). About 100 bytes a row:
-- 10,000 sign-ups is ~1 MB. Apply: npx wrangler d1 execute hifinis-site --remote --file schema.sql
CREATE TABLE IF NOT EXISTS waitlist (
  email    TEXT PRIMARY KEY,           -- lower-cased
  platform TEXT NOT NULL,              -- 'windows'
  created  INTEGER NOT NULL,           -- unix seconds
  token    TEXT NOT NULL UNIQUE        -- for the "remove me" link in the one email we send
) WITHOUT ROWID;
