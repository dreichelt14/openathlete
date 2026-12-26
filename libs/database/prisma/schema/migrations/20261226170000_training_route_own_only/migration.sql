-- Undoes 20261226160000_training_route_shared: a route comes from the
-- athlete's own runs only. Those a coach took from someone else are deleted:
-- they are the location data of another person.
DELETE FROM "training_route" WHERE "source_athlete_id" IS NOT NULL OR "name" IS NULL OR "recorded_at" IS NULL;

-- DropForeignKey
ALTER TABLE "training_route" DROP CONSTRAINT "training_route_source_athlete_id_fkey";

-- DropIndex
DROP INDEX "training_route_source_athlete_id_idx";

-- AlterTable
ALTER TABLE "training_route" DROP COLUMN "source_athlete_id",
ALTER COLUMN "name" SET NOT NULL,
ALTER COLUMN "recorded_at" SET NOT NULL;
