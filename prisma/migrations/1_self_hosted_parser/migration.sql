-- DropForeignKey
ALTER TABLE "Replay" DROP CONSTRAINT "Replay_blueTeamId_fkey";

-- DropForeignKey
ALTER TABLE "Replay" DROP CONSTRAINT "Replay_orangeTeamId_fkey";

-- DropForeignKey
ALTER TABLE "Replay" DROP CONSTRAINT "Replay_uploaderId_fkey";

-- DropForeignKey
ALTER TABLE "Player" DROP CONSTRAINT "Player_platform_platform_id_fkey";

-- DropForeignKey
ALTER TABLE "Player" DROP CONSTRAINT "Player_teamId_fkey";

-- DropForeignKey
ALTER TABLE "_ReplayToReplayGroup" DROP CONSTRAINT "_ReplayToReplayGroup_A_fkey";

-- DropForeignKey
ALTER TABLE "_ReplayToReplayGroup" DROP CONSTRAINT "_ReplayToReplayGroup_B_fkey";

-- DropForeignKey
ALTER TABLE "_BlueTeamPlayers" DROP CONSTRAINT "_BlueTeamPlayers_A_fkey";

-- DropForeignKey
ALTER TABLE "_BlueTeamPlayers" DROP CONSTRAINT "_BlueTeamPlayers_B_fkey";

-- DropForeignKey
ALTER TABLE "_OrangeTeamPlayers" DROP CONSTRAINT "_OrangeTeamPlayers_A_fkey";

-- DropForeignKey
ALTER TABLE "_OrangeTeamPlayers" DROP CONSTRAINT "_OrangeTeamPlayers_B_fkey";

-- DropTable
DROP TABLE "Replay";

-- DropTable
DROP TABLE "Uploader";

-- DropTable
DROP TABLE "ReplayGroup";

-- DropTable
DROP TABLE "Team";

-- DropTable
DROP TABLE "GlobalPlayer";

-- DropTable
DROP TABLE "Player";

-- DropTable
DROP TABLE "EdgeConfig";

-- DropTable
DROP TABLE "_ReplayToReplayGroup";

-- DropTable
DROP TABLE "_BlueTeamPlayers";

-- DropTable
DROP TABLE "_OrangeTeamPlayers";

-- CreateTable
CREATE TABLE "players" (
    "id" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "platform_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "image_url" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "players_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "games" (
    "id" TEXT NOT NULL,
    "guid" TEXT NOT NULL,
    "file_name" TEXT,
    "raw_key" TEXT,
    "analysis_key" TEXT,
    "analysis_version" INTEGER NOT NULL,
    "parser" TEXT NOT NULL,
    "raw_size" INTEGER,
    "played_at" TIMESTAMP(3) NOT NULL,
    "map_code" TEXT,
    "map_name" TEXT,
    "match_type" TEXT NOT NULL,
    "team_size" INTEGER NOT NULL,
    "build_version" TEXT,
    "duration" DOUBLE PRECISION NOT NULL,
    "live_seconds" DOUBLE PRECISION NOT NULL,
    "overtime" BOOLEAN NOT NULL DEFAULT false,
    "overtime_seconds" DOUBLE PRECISION,
    "blue_score" INTEGER NOT NULL,
    "orange_score" INTEGER NOT NULL,
    "winner" INTEGER NOT NULL,
    "forfeit" BOOLEAN NOT NULL DEFAULT false,
    "blue_stats" JSONB NOT NULL,
    "orange_stats" JSONB NOT NULL,
    "momentum" JSONB,
    "ball_heatmap" JSONB,
    "uploaded_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "games_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "game_players" (
    "id" TEXT NOT NULL,
    "game_id" TEXT NOT NULL,
    "player_id" TEXT NOT NULL,
    "team" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "won" BOOLEAN NOT NULL,
    "mvp" BOOLEAN NOT NULL DEFAULT false,
    "score" INTEGER NOT NULL,
    "goals" INTEGER NOT NULL,
    "assists" INTEGER NOT NULL,
    "saves" INTEGER NOT NULL,
    "shots" INTEGER NOT NULL,
    "xg" DOUBLE PRECISION,
    "threat_added" DOUBLE PRECISION,
    "bpm" DOUBLE PRECISION NOT NULL,
    "avg_boost" DOUBLE PRECISION NOT NULL,
    "boost_collected" DOUBLE PRECISION NOT NULL,
    "boost_stolen" DOUBLE PRECISION NOT NULL,
    "boost_used" DOUBLE PRECISION NOT NULL,
    "boost_overfill" DOUBLE PRECISION NOT NULL,
    "boost_used_supersonic" DOUBLE PRECISION NOT NULL,
    "big_pads" INTEGER NOT NULL,
    "small_pads" INTEGER NOT NULL,
    "big_pads_stolen" INTEGER NOT NULL,
    "small_pads_stolen" INTEGER NOT NULL,
    "time_zero_boost" DOUBLE PRECISION NOT NULL,
    "time_full_boost" DOUBLE PRECISION NOT NULL,
    "time_boost_0_25" DOUBLE PRECISION NOT NULL,
    "time_boost_25_50" DOUBLE PRECISION NOT NULL,
    "time_boost_50_75" DOUBLE PRECISION NOT NULL,
    "time_boost_75_100" DOUBLE PRECISION NOT NULL,
    "tracked_time" DOUBLE PRECISION NOT NULL,
    "avg_speed" DOUBLE PRECISION NOT NULL,
    "distance" DOUBLE PRECISION NOT NULL,
    "time_supersonic" DOUBLE PRECISION NOT NULL,
    "time_boost_speed" DOUBLE PRECISION NOT NULL,
    "time_slow" DOUBLE PRECISION NOT NULL,
    "time_ground" DOUBLE PRECISION NOT NULL,
    "time_low_air" DOUBLE PRECISION NOT NULL,
    "time_high_air" DOUBLE PRECISION NOT NULL,
    "powerslides" INTEGER NOT NULL,
    "powerslide_time" DOUBLE PRECISION NOT NULL,
    "time_def_third" DOUBLE PRECISION NOT NULL,
    "time_neutral_third" DOUBLE PRECISION NOT NULL,
    "time_off_third" DOUBLE PRECISION NOT NULL,
    "time_def_half" DOUBLE PRECISION NOT NULL,
    "time_off_half" DOUBLE PRECISION NOT NULL,
    "time_behind_ball" DOUBLE PRECISION NOT NULL,
    "time_in_front_ball" DOUBLE PRECISION NOT NULL,
    "time_most_back" DOUBLE PRECISION NOT NULL,
    "time_most_forward" DOUBLE PRECISION NOT NULL,
    "time_closest_to_ball" DOUBLE PRECISION NOT NULL,
    "time_farthest_from_ball" DOUBLE PRECISION NOT NULL,
    "avg_dist_to_ball" DOUBLE PRECISION NOT NULL,
    "avg_dist_to_mates" DOUBLE PRECISION NOT NULL,
    "time_has_possession" DOUBLE PRECISION NOT NULL,
    "time_first_man" DOUBLE PRECISION NOT NULL,
    "time_second_man" DOUBLE PRECISION NOT NULL,
    "time_third_man" DOUBLE PRECISION NOT NULL,
    "touches" INTEGER NOT NULL,
    "aerial_touches" INTEGER NOT NULL,
    "high_aerial_touches" INTEGER NOT NULL,
    "wall_touches" INTEGER NOT NULL,
    "hard_hits" INTEGER NOT NULL,
    "first_touches" INTEGER NOT NULL,
    "ball_advance" DOUBLE PRECISION NOT NULL,
    "max_hit_speed" DOUBLE PRECISION NOT NULL,
    "passes" INTEGER NOT NULL,
    "passes_received" INTEGER NOT NULL,
    "pass_distance" DOUBLE PRECISION NOT NULL,
    "centers" INTEGER NOT NULL,
    "one_timers" INTEGER NOT NULL,
    "fifty_wins" INTEGER NOT NULL,
    "fifty_losses" INTEGER NOT NULL,
    "fifty_neutral" INTEGER NOT NULL,
    "kickoffs" INTEGER NOT NULL,
    "kickoff_wins" INTEGER NOT NULL,
    "kickoff_losses" INTEGER NOT NULL,
    "bumps" INTEGER NOT NULL,
    "bumps_taken" INTEGER NOT NULL,
    "demos" INTEGER NOT NULL,
    "demos_taken" INTEGER NOT NULL,
    "whiffs" INTEGER NOT NULL,
    "beaten_to_ball" INTEGER NOT NULL,
    "flicks" INTEGER NOT NULL,
    "flip_resets" INTEGER NOT NULL,
    "air_dribbles" INTEGER NOT NULL,
    "wall_aerials" INTEGER NOT NULL,
    "speed_flips" INTEGER NOT NULL,
    "wavedashes" INTEGER NOT NULL,
    "half_flips" INTEGER NOT NULL,
    "heatmap" JSONB,
    "boost_pads" JSONB,
    "raw" JSONB NOT NULL,

    CONSTRAINT "game_players_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "game_events" (
    "id" BIGSERIAL NOT NULL,
    "game_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "time" DOUBLE PRECISION NOT NULL,
    "frame" INTEGER NOT NULL,
    "game_player_id" TEXT,
    "target_game_player_id" TEXT,
    "team" INTEGER,
    "x" DOUBLE PRECISION,
    "y" DOUBLE PRECISION,
    "z" DOUBLE PRECISION,
    "ball_x" DOUBLE PRECISION,
    "ball_y" DOUBLE PRECISION,
    "ball_z" DOUBLE PRECISION,
    "value" DOUBLE PRECISION,
    "tags" TEXT[],
    "data" JSONB,

    CONSTRAINT "game_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "players_platform_platform_id_key" ON "players"("platform", "platform_id");

-- CreateIndex
CREATE UNIQUE INDEX "games_guid_key" ON "games"("guid");

-- CreateIndex
CREATE INDEX "games_played_at_idx" ON "games"("played_at");

-- CreateIndex
CREATE INDEX "game_players_player_id_idx" ON "game_players"("player_id");

-- CreateIndex
CREATE UNIQUE INDEX "game_players_game_id_player_id_key" ON "game_players"("game_id", "player_id");

-- CreateIndex
CREATE INDEX "game_events_game_id_type_idx" ON "game_events"("game_id", "type");

-- CreateIndex
CREATE INDEX "game_events_game_player_id_type_idx" ON "game_events"("game_player_id", "type");

-- AddForeignKey
ALTER TABLE "game_players" ADD CONSTRAINT "game_players_game_id_fkey" FOREIGN KEY ("game_id") REFERENCES "games"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "game_players" ADD CONSTRAINT "game_players_player_id_fkey" FOREIGN KEY ("player_id") REFERENCES "players"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "game_events" ADD CONSTRAINT "game_events_game_id_fkey" FOREIGN KEY ("game_id") REFERENCES "games"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "game_events" ADD CONSTRAINT "game_events_game_player_id_fkey" FOREIGN KEY ("game_player_id") REFERENCES "game_players"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "game_events" ADD CONSTRAINT "game_events_target_game_player_id_fkey" FOREIGN KEY ("target_game_player_id") REFERENCES "game_players"("id") ON DELETE CASCADE ON UPDATE CASCADE;

