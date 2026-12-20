-- Sätze einzeln: pro Satz eigene Wiederholungen und eigenes Gewicht, z. B. 12/10/8 Wdh. bei 60/65/70 kg.
-- JSON-Liste [[wdh, kg], …]. NULL heißt: alle Sätze gleich, dann gelten sets × reps × weight_kg wie bisher.
-- sets, reps und weight_kg bleiben auch mit Liste gefüllt (Anzahl und schwerster Satz).
ALTER TABLE template_exercises ADD COLUMN set_detail TEXT;
ALTER TABLE exercises ADD COLUMN set_detail TEXT;
