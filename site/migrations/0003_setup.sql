-- Instellen met de telefoon via de website (tv's zonder eigen lokale pagina: Samsung, Windows).
-- Kortlevend: verloopt 10 minuten na het laatste gebruik; ingevulde gegevens worden gewist zodra de tv ze ophaalt.
CREATE TABLE IF NOT EXISTS setup_sessions (
  id          TEXT PRIMARY KEY,   -- in de link op de telefoon
  secret_hash TEXT NOT NULL,      -- alleen de tv kent het geheim om op te halen
  state       TEXT NOT NULL,      -- {labels, prefill, fields} voor de pagina (geen wachtwoorden)
  inbox       TEXT NOT NULL DEFAULT '[]',  -- wat de telefoon stuurde, tot de tv het ophaalt
  expires     INTEGER NOT NULL
);
