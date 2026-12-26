-- A coach can plan the route of another athlete's run, or of their own: the
-- route then keeps neither its name nor its day, and goes with the account of
-- whoever ran it. Routes already planned are the athlete's own and stay as is.
-- AlterTable
ALTER TABLE "training_route" ADD COLUMN     "source_athlete_id" INTEGER,
ALTER COLUMN "name" DROP NOT NULL,
ALTER COLUMN "recorded_at" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "training_route_source_athlete_id_idx" ON "training_route"("source_athlete_id");

-- AddForeignKey
ALTER TABLE "training_route" ADD CONSTRAINT "training_route_source_athlete_id_fkey" FOREIGN KEY ("source_athlete_id") REFERENCES "athlete"("athlete_id") ON DELETE CASCADE ON UPDATE CASCADE;
