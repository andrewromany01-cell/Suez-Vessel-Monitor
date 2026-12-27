ALTER TABLE "Observation" ADD COLUMN "sog" REAL;
ALTER TABLE "Observation" ADD COLUMN "cog" REAL;
ALTER TABLE "Anchorage" ADD COLUMN "retired" BOOLEAN NOT NULL DEFAULT 0;
CREATE TABLE "Source"("name" TEXT PRIMARY KEY,"url" TEXT NOT NULL);
INSERT INTO "Source" VALUES ('VesselFinder','https://www.vesselfinder.com/vessels/details/{imo}'),('MarineTraffic','https://www.marinetraffic.com/en/ais/details/ships/imo:{imo}'),('FindShip','https://apps.apple.com/app/768240068');
