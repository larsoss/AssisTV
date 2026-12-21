-- Abonnementen: 6 maanden, 1 jaar, levenslang. paid_until NULL + activated_at gezet = levenslang.
ALTER TABLE devices ADD COLUMN plan TEXT;          -- 6m | 1y | life
ALTER TABLE devices ADD COLUMN paid_until INTEGER; -- ms; NULL bij levenslang
ALTER TABLE payments ADD COLUMN plan TEXT;
UPDATE devices SET plan = 'life' WHERE activated_at IS NOT NULL;
