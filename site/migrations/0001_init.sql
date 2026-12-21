-- Toestellen: één rij per tv. De echte toestel-ID wordt nooit bewaard, alleen een hash met geheime peper.
CREATE TABLE IF NOT EXISTS devices (
  id_hash      TEXT PRIMARY KEY,
  code         TEXT NOT NULL UNIQUE,          -- activatiecode die de tv toont (bv. K7Q2-M9XD)
  platform     TEXT,                          -- webos | tizen | web
  model        TEXT,
  app_version  TEXT,
  created_at   INTEGER NOT NULL,              -- ms
  trial_ends   INTEGER NOT NULL,              -- ms
  activated_at INTEGER,                       -- ms, null = niet betaald
  activated_by TEXT,                          -- paypal | bunq | test | admin
  last_seen    INTEGER,
  note         TEXT
);
CREATE INDEX IF NOT EXISTS devices_created ON devices(created_at);

-- Betalingen (ook mislukte/lopende), voor controle en terugzoeken.
CREATE TABLE IF NOT EXISTS payments (
  id          TEXT PRIMARY KEY,               -- eigen id of PayPal order id
  code        TEXT NOT NULL,
  provider    TEXT NOT NULL,                  -- paypal | bunq | test
  amount      TEXT NOT NULL,
  currency    TEXT NOT NULL DEFAULT 'EUR',
  status      TEXT NOT NULL,                  -- created | pending | paid | failed
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  detail      TEXT
);
CREATE INDEX IF NOT EXISTS payments_code ON payments(code);

-- Automatische vertalingen (talen buiten NL/EN/DE/FR/ES), één keer gemaakt en bewaard.
CREATE TABLE IF NOT EXISTS translations (
  lang        TEXT NOT NULL,
  src_hash    TEXT NOT NULL,                  -- hash van de Engelse teksten (nieuwe tekst = nieuwe vertaling)
  json        TEXT NOT NULL,
  created_at  INTEGER NOT NULL,
  PRIMARY KEY (lang, src_hash)
);
