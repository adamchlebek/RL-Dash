-- AlterTable
ALTER TABLE "games" ADD COLUMN     "ingest_version" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "jobs" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'running',
    "all" BOOLEAN NOT NULL DEFAULT false,
    "total" INTEGER NOT NULL DEFAULT 0,
    "done" INTEGER NOT NULL DEFAULT 0,
    "failed" JSONB NOT NULL DEFAULT '[]',
    "current" TEXT,
    "cursor" TEXT,
    "locked_until" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "derived_snapshots" (
    "key" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "json" JSONB NOT NULL,
    "built_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "derived_snapshots_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "jobs_status_started_at_idx" ON "jobs"("status", "started_at");

-- CreateIndex
CREATE INDEX "games_ingest_version_idx" ON "games"("ingest_version");

