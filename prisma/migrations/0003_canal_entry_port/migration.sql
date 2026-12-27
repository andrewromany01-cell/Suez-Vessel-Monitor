ALTER TABLE "Voyage" ADD COLUMN "canalEntryPort" TEXT NOT NULL DEFAULT '';
UPDATE "Voyage" SET "canalEntryPort" = CASE "direction" WHEN 'Northbound' THEN 'Suez' ELSE 'Port Said' END;
