-- Gemeinsamer Kalender: aus den Trainingsterminen (meetups) werden allgemeine Termine.
-- Bestehende Termine bleiben, was sie waren: für alle Freunde sichtbar und offen zum Mitmachen.
ALTER TABLE meetups ADD COLUMN end_time TEXT;                                -- HH:MM, Ortszeit
ALTER TABLE meetups ADD COLUMN visibility TEXT NOT NULL DEFAULT 'friends';  -- friends | busy | private
CREATE INDEX meetups_creator_date ON meetups (creator_id, date);

-- Teilnehmer bekommen einen Status: eingeladen, dabei oder abgesagt
ALTER TABLE meetup_participants ADD COLUMN status TEXT NOT NULL DEFAULT 'yes'; -- invited | yes | no
CREATE INDEX meetup_participants_user ON meetup_participants (user_id);
