-- AlterTable
ALTER TABLE "game_players" ADD COLUMN     "double_commits" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "empty_tank_time" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "errors_to_goal" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "errors_to_shot" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "out_of_play_time" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "overcommits" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "possessions_won" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "rating_moments" JSONB,
ADD COLUMN     "rating_parts" JSONB,
ADD COLUMN     "turnovers" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "turnovers_own_third" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "value_added" DOUBLE PRECISION;

