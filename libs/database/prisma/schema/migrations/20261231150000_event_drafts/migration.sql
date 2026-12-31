-- CreateTable
CREATE TABLE "event_draft" (
    "event_draft_id" SERIAL NOT NULL,
    "start_date" TIMESTAMP(3) NOT NULL,
    "content" JSONB NOT NULL,
    "publishing_at" TIMESTAMP(3),
    "coach_user_id" INTEGER NOT NULL,
    "athlete_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "event_draft_pkey" PRIMARY KEY ("event_draft_id")
);

-- CreateIndex
CREATE INDEX "event_draft_coach_user_id_athlete_id_start_date_idx" ON "event_draft"("coach_user_id", "athlete_id", "start_date");

-- CreateIndex
CREATE INDEX "event_draft_athlete_id_idx" ON "event_draft"("athlete_id");

-- AddForeignKey
ALTER TABLE "event_draft" ADD CONSTRAINT "event_draft_coach_user_id_fkey" FOREIGN KEY ("coach_user_id") REFERENCES "user"("user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "event_draft" ADD CONSTRAINT "event_draft_athlete_id_fkey" FOREIGN KEY ("athlete_id") REFERENCES "athlete"("athlete_id") ON DELETE CASCADE ON UPDATE CASCADE;
