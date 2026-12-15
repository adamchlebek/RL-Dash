-- CreateTable
CREATE TABLE "Replay" (
    "id" TEXT NOT NULL,
    "ballchasingId" TEXT NOT NULL,
    "fileName" TEXT,
    "status" TEXT NOT NULL,
    "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMP(3),
    "storage_file_path" TEXT,
    "rocket_league_id" TEXT,
    "match_guid" TEXT,
    "title" TEXT,
    "map_code" TEXT,
    "map_name" TEXT,
    "match_type" TEXT,
    "team_size" INTEGER,
    "playlist_id" TEXT,
    "playlist_name" TEXT,
    "duration" INTEGER,
    "overtime" BOOLEAN DEFAULT false,
    "overtime_seconds" INTEGER,
    "season" INTEGER,
    "season_type" TEXT,
    "date" TIMESTAMP(3),
    "date_has_timezone" BOOLEAN,
    "visibility" TEXT,
    "link" TEXT,
    "created" TIMESTAMP(3),
    "uploaderId" TEXT,
    "blueTeamId" TEXT,
    "orangeTeamId" TEXT,

    CONSTRAINT "Replay_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Uploader" (
    "id" TEXT NOT NULL,
    "steam_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "profile_url" TEXT,
    "avatar" TEXT,

    CONSTRAINT "Uploader_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReplayGroup" (
    "id" TEXT NOT NULL,
    "ballchasing_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "link" TEXT,

    CONSTRAINT "ReplayGroup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Team" (
    "id" TEXT NOT NULL,
    "color" TEXT NOT NULL,
    "name" TEXT,
    "possession_time" DOUBLE PRECISION,
    "time_in_side" DOUBLE PRECISION,
    "shots" INTEGER,
    "shots_against" INTEGER,
    "goals" INTEGER,
    "goals_against" INTEGER,
    "saves" INTEGER,
    "assists" INTEGER,
    "score" INTEGER,
    "shooting_percentage" DOUBLE PRECISION,
    "boost_bpm" DOUBLE PRECISION,
    "boost_bcpm" DOUBLE PRECISION,
    "boost_avg_amount" DOUBLE PRECISION,
    "boost_amount_collected" INTEGER,
    "boost_amount_stolen" INTEGER,
    "boost_amount_collected_big" INTEGER,
    "boost_amount_stolen_big" INTEGER,
    "boost_amount_collected_small" INTEGER,
    "boost_amount_stolen_small" INTEGER,
    "boost_count_collected_big" INTEGER,
    "boost_count_stolen_big" INTEGER,
    "boost_count_collected_small" INTEGER,
    "boost_count_stolen_small" INTEGER,
    "boost_amount_overfill" INTEGER,
    "boost_amount_overfill_stolen" INTEGER,
    "boost_amount_used_while_supersonic" INTEGER,
    "boost_time_zero_boost" DOUBLE PRECISION,
    "boost_time_full_boost" DOUBLE PRECISION,
    "boost_time_boost_0_25" DOUBLE PRECISION,
    "boost_time_boost_25_50" DOUBLE PRECISION,
    "boost_time_boost_50_75" DOUBLE PRECISION,
    "boost_time_boost_75_100" DOUBLE PRECISION,
    "movement_total_distance" INTEGER,
    "movement_time_supersonic_speed" DOUBLE PRECISION,
    "movement_time_boost_speed" DOUBLE PRECISION,
    "movement_time_slow_speed" DOUBLE PRECISION,
    "movement_time_ground" DOUBLE PRECISION,
    "movement_time_low_air" DOUBLE PRECISION,
    "movement_time_high_air" DOUBLE PRECISION,
    "movement_time_powerslide" DOUBLE PRECISION,
    "movement_count_powerslide" INTEGER,
    "positioning_time_defensive_third" DOUBLE PRECISION,
    "positioning_time_neutral_third" DOUBLE PRECISION,
    "positioning_time_offensive_third" DOUBLE PRECISION,
    "positioning_time_defensive_half" DOUBLE PRECISION,
    "positioning_time_offensive_half" DOUBLE PRECISION,
    "positioning_time_behind_ball" DOUBLE PRECISION,
    "positioning_time_infront_ball" DOUBLE PRECISION,
    "demo_inflicted" INTEGER,
    "demo_taken" INTEGER,
    "boost_percent_boost_0_25" DOUBLE PRECISION,
    "boost_percent_boost_25_50" DOUBLE PRECISION,
    "boost_percent_boost_50_75" DOUBLE PRECISION,
    "boost_percent_boost_75_100" DOUBLE PRECISION,
    "boost_percent_full_boost" DOUBLE PRECISION,
    "boost_percent_zero_boost" DOUBLE PRECISION,
    "goals_against_while_last_defender" INTEGER,
    "movement_avg_powerslide_duration" DOUBLE PRECISION,
    "movement_avg_speed" DOUBLE PRECISION,
    "movement_avg_speed_percentage" DOUBLE PRECISION,
    "movement_percent_boost_speed" DOUBLE PRECISION,
    "movement_percent_ground" DOUBLE PRECISION,
    "movement_percent_high_air" DOUBLE PRECISION,
    "movement_percent_low_air" DOUBLE PRECISION,
    "movement_percent_slow_speed" DOUBLE PRECISION,
    "movement_percent_supersonic_speed" DOUBLE PRECISION,
    "positioning_avg_distance_to_ball" DOUBLE PRECISION,
    "positioning_avg_distance_to_ball_no_possession" DOUBLE PRECISION,
    "positioning_avg_distance_to_ball_possession" DOUBLE PRECISION,
    "positioning_avg_distance_to_mates" DOUBLE PRECISION,
    "positioning_percent_behind_ball" DOUBLE PRECISION,
    "positioning_percent_closest_to_ball" DOUBLE PRECISION,
    "positioning_percent_defensive_half" DOUBLE PRECISION,
    "positioning_percent_defensive_third" DOUBLE PRECISION,
    "positioning_percent_farthest_from_ball" DOUBLE PRECISION,
    "positioning_percent_infront_ball" DOUBLE PRECISION,
    "positioning_percent_most_back" DOUBLE PRECISION,
    "positioning_percent_most_forward" DOUBLE PRECISION,
    "positioning_percent_neutral_third" DOUBLE PRECISION,
    "positioning_percent_offensive_half" DOUBLE PRECISION,
    "positioning_percent_offensive_third" DOUBLE PRECISION,
    "positioning_time_closest_to_ball" DOUBLE PRECISION,
    "positioning_time_farthest_from_ball" DOUBLE PRECISION,
    "positioning_time_most_back" DOUBLE PRECISION,
    "positioning_time_most_forward" DOUBLE PRECISION,

    CONSTRAINT "Team_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GlobalPlayer" (
    "id" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "platform_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "forfeitCount" INTEGER DEFAULT 0,
    "imageUrl" TEXT,

    CONSTRAINT "GlobalPlayer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Player" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "platform_id" TEXT NOT NULL,
    "car_id" INTEGER,
    "car_name" TEXT,
    "start_time" DOUBLE PRECISION,
    "end_time" DOUBLE PRECISION,
    "steering_sensitivity" DOUBLE PRECISION,
    "mvp" BOOLEAN DEFAULT false,
    "teamId" TEXT,
    "score" INTEGER,
    "goals" INTEGER,
    "assists" INTEGER,
    "saves" INTEGER,
    "shots" INTEGER,
    "shots_against" INTEGER,
    "goals_against" INTEGER,
    "shooting_percentage" DOUBLE PRECISION,
    "boost_bpm" DOUBLE PRECISION,
    "boost_bcpm" DOUBLE PRECISION,
    "boost_avg_amount" DOUBLE PRECISION,
    "boost_amount_collected" INTEGER,
    "boost_amount_stolen" INTEGER,
    "boost_amount_collected_big" INTEGER,
    "boost_amount_stolen_big" INTEGER,
    "boost_amount_collected_small" INTEGER,
    "boost_amount_stolen_small" INTEGER,
    "boost_count_collected_big" INTEGER,
    "boost_count_stolen_big" INTEGER,
    "boost_count_collected_small" INTEGER,
    "boost_count_stolen_small" INTEGER,
    "boost_amount_overfill" INTEGER,
    "boost_amount_overfill_stolen" INTEGER,
    "boost_amount_used_while_supersonic" INTEGER,
    "boost_time_zero_boost" DOUBLE PRECISION,
    "boost_percent_zero_boost" DOUBLE PRECISION,
    "boost_time_full_boost" DOUBLE PRECISION,
    "boost_percent_full_boost" DOUBLE PRECISION,
    "boost_time_boost_0_25" DOUBLE PRECISION,
    "boost_time_boost_25_50" DOUBLE PRECISION,
    "boost_time_boost_50_75" DOUBLE PRECISION,
    "boost_time_boost_75_100" DOUBLE PRECISION,
    "boost_percent_boost_0_25" DOUBLE PRECISION,
    "boost_percent_boost_25_50" DOUBLE PRECISION,
    "boost_percent_boost_50_75" DOUBLE PRECISION,
    "boost_percent_boost_75_100" DOUBLE PRECISION,
    "movement_avg_speed" DOUBLE PRECISION,
    "movement_total_distance" INTEGER,
    "movement_time_supersonic_speed" DOUBLE PRECISION,
    "movement_time_boost_speed" DOUBLE PRECISION,
    "movement_time_slow_speed" DOUBLE PRECISION,
    "movement_time_ground" DOUBLE PRECISION,
    "movement_time_low_air" DOUBLE PRECISION,
    "movement_time_high_air" DOUBLE PRECISION,
    "movement_time_powerslide" DOUBLE PRECISION,
    "movement_count_powerslide" INTEGER,
    "movement_avg_powerslide_duration" DOUBLE PRECISION,
    "movement_avg_speed_percentage" DOUBLE PRECISION,
    "movement_percent_slow_speed" DOUBLE PRECISION,
    "movement_percent_boost_speed" DOUBLE PRECISION,
    "movement_percent_supersonic_speed" DOUBLE PRECISION,
    "movement_percent_ground" DOUBLE PRECISION,
    "movement_percent_low_air" DOUBLE PRECISION,
    "movement_percent_high_air" DOUBLE PRECISION,
    "positioning_avg_distance_to_ball" DOUBLE PRECISION,
    "positioning_avg_distance_to_ball_possession" DOUBLE PRECISION,
    "positioning_avg_distance_to_ball_no_possession" DOUBLE PRECISION,
    "positioning_avg_distance_to_mates" DOUBLE PRECISION,
    "positioning_time_defensive_third" DOUBLE PRECISION,
    "positioning_time_neutral_third" DOUBLE PRECISION,
    "positioning_time_offensive_third" DOUBLE PRECISION,
    "positioning_time_defensive_half" DOUBLE PRECISION,
    "positioning_time_offensive_half" DOUBLE PRECISION,
    "positioning_time_behind_ball" DOUBLE PRECISION,
    "positioning_time_infront_ball" DOUBLE PRECISION,
    "positioning_time_most_back" DOUBLE PRECISION,
    "positioning_time_most_forward" DOUBLE PRECISION,
    "positioning_time_closest_to_ball" DOUBLE PRECISION,
    "positioning_time_farthest_from_ball" DOUBLE PRECISION,
    "positioning_percent_defensive_third" DOUBLE PRECISION,
    "positioning_percent_offensive_third" DOUBLE PRECISION,
    "positioning_percent_neutral_third" DOUBLE PRECISION,
    "positioning_percent_defensive_half" DOUBLE PRECISION,
    "positioning_percent_offensive_half" DOUBLE PRECISION,
    "positioning_percent_behind_ball" DOUBLE PRECISION,
    "positioning_percent_infront_ball" DOUBLE PRECISION,
    "positioning_percent_most_back" DOUBLE PRECISION,
    "positioning_percent_most_forward" DOUBLE PRECISION,
    "positioning_percent_closest_to_ball" DOUBLE PRECISION,
    "positioning_percent_farthest_from_ball" DOUBLE PRECISION,
    "goals_against_while_last_defender" INTEGER,
    "demo_inflicted" INTEGER,
    "demo_taken" INTEGER,

    CONSTRAINT "Player_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EdgeConfig" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,

    CONSTRAINT "EdgeConfig_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "_ReplayToReplayGroup" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL,

    CONSTRAINT "_ReplayToReplayGroup_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateTable
CREATE TABLE "_BlueTeamPlayers" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL,

    CONSTRAINT "_BlueTeamPlayers_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateTable
CREATE TABLE "_OrangeTeamPlayers" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL,

    CONSTRAINT "_OrangeTeamPlayers_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateIndex
CREATE UNIQUE INDEX "Replay_ballchasingId_key" ON "Replay"("ballchasingId");

-- CreateIndex
CREATE UNIQUE INDEX "Uploader_steam_id_key" ON "Uploader"("steam_id");

-- CreateIndex
CREATE UNIQUE INDEX "ReplayGroup_ballchasing_id_key" ON "ReplayGroup"("ballchasing_id");

-- CreateIndex
CREATE UNIQUE INDEX "GlobalPlayer_platform_platform_id_key" ON "GlobalPlayer"("platform", "platform_id");

-- CreateIndex
CREATE INDEX "_ReplayToReplayGroup_B_index" ON "_ReplayToReplayGroup"("B");

-- CreateIndex
CREATE INDEX "_BlueTeamPlayers_B_index" ON "_BlueTeamPlayers"("B");

-- CreateIndex
CREATE INDEX "_OrangeTeamPlayers_B_index" ON "_OrangeTeamPlayers"("B");

-- AddForeignKey
ALTER TABLE "Replay" ADD CONSTRAINT "Replay_blueTeamId_fkey" FOREIGN KEY ("blueTeamId") REFERENCES "Team"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Replay" ADD CONSTRAINT "Replay_orangeTeamId_fkey" FOREIGN KEY ("orangeTeamId") REFERENCES "Team"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Replay" ADD CONSTRAINT "Replay_uploaderId_fkey" FOREIGN KEY ("uploaderId") REFERENCES "Uploader"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Player" ADD CONSTRAINT "Player_platform_platform_id_fkey" FOREIGN KEY ("platform", "platform_id") REFERENCES "GlobalPlayer"("platform", "platform_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Player" ADD CONSTRAINT "Player_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_ReplayToReplayGroup" ADD CONSTRAINT "_ReplayToReplayGroup_A_fkey" FOREIGN KEY ("A") REFERENCES "Replay"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_ReplayToReplayGroup" ADD CONSTRAINT "_ReplayToReplayGroup_B_fkey" FOREIGN KEY ("B") REFERENCES "ReplayGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_BlueTeamPlayers" ADD CONSTRAINT "_BlueTeamPlayers_A_fkey" FOREIGN KEY ("A") REFERENCES "Player"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_BlueTeamPlayers" ADD CONSTRAINT "_BlueTeamPlayers_B_fkey" FOREIGN KEY ("B") REFERENCES "Replay"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_OrangeTeamPlayers" ADD CONSTRAINT "_OrangeTeamPlayers_A_fkey" FOREIGN KEY ("A") REFERENCES "Player"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_OrangeTeamPlayers" ADD CONSTRAINT "_OrangeTeamPlayers_B_fkey" FOREIGN KEY ("B") REFERENCES "Replay"("id") ON DELETE CASCADE ON UPDATE CASCADE;

