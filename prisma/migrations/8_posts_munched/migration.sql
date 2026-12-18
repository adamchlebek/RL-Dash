-- AlterTable
ALTER TABLE "game_players" ADD COLUMN     "posts_munched" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "post_munch_times" DOUBLE PRECISION[] DEFAULT ARRAY[]::DOUBLE PRECISION[];
