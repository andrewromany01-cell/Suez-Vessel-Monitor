-- Existing rows are kept unchanged. CONFIRMED rows without evidence are treated as unverified by the application.
ALTER TABLE "Event" ADD COLUMN "evidenceType" TEXT;
ALTER TABLE "Event" ADD COLUMN "evidenceRef" TEXT;
CREATE TRIGGER confirmed_insert_needs_evidence BEFORE INSERT ON "Event"
WHEN NEW."status"='CONFIRMED' AND (coalesce(NEW."evidenceType",'')='' OR coalesce(NEW."evidenceRef",'')='')
BEGIN SELECT RAISE(ABORT,'confirmed event requires evidence'); END;
CREATE TRIGGER confirmed_update_needs_evidence BEFORE UPDATE OF "status","eventTime","evidenceType","evidenceRef" ON "Event"
WHEN NEW."status"='CONFIRMED' AND (coalesce(NEW."evidenceType",'')='' OR coalesce(NEW."evidenceRef",'')='')
BEGIN SELECT RAISE(ABORT,'confirmed event requires evidence'); END;
