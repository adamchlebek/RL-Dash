-- AlterTable
ALTER TABLE "game_players" ADD COLUMN     "point_drought" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "point_drought_at" DOUBLE PRECISION;
