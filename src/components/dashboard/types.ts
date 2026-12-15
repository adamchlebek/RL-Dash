import type { StatValue } from '@/models/stats';

export type { StatValue };

export type TeamRecords = {
    best3sTeam: StatValue;
    best2sTeam: StatValue;
    worst3sTeam: StatValue;
    worst2sTeam: StatValue;
};

export type GameRecords = {
    biggestWinDeficit: StatValue;
    longestGame: StatValue;
    highestScoringGame: StatValue;
    mostGoalsInGame: StatValue;
    mostAssistsInGame: StatValue;
    mostSavesInGame: StatValue;
    mostShotsInGame: StatValue;
    mostTotalShotsInGame: StatValue;
    mostTotalSavesInGame: StatValue;
    mostTotalDemosInGame: StatValue;
};

export type Achievements = {
    highestPoints: StatValue;
    lowestPoints: StatValue;
    mostDemos: StatValue;
    mostForfeits: StatValue;
    longestWinStreak: StatValue;
    longestLossStreak: StatValue;
};

/** Shape of /api/stats/players (PlayerStatsResult, dates serialized). */
export type PlayerRow = {
    id: string;
    name: string;
    totalGoals: number;
    totalAssists: number;
    totalSaves: number;
    totalShots: number;
    totalDemos: number;
    totalScore: number;
    avgBoost: number;
    gamesPlayed: number;
    wins: number;
    losses: number;
    avgPointsPerGame: number;
    firstSeen: string;
    latestGame: string;
    currentStreak: number;
    isWinningStreak: boolean;
    nukes: number;
};

export type PositioningRow = {
    name: string;
    defensiveThirdPercent: number;
    neutralThirdPercent: number;
    offensiveThirdPercent: number;
    avgDistanceToBall: number;
    avgSpeed: number;
    timeSupersonic: number;
};

export type MovementRow = {
    name: string;
    movementPercentGround: number;
    movementPercentLowAir: number;
    movementPercentHighAir: number;
    boostPercent0_25: number;
    boostPercent25_50: number;
    boostPercent50_75: number;
    boostPercent75_100: number;
};

export type DemoRow = { playerName: string; demosGiven: number; demosReceived: number };

export type LastDefenderRow = {
    name: string;
    totalGoalsConceded: number;
    goalsAsLastDefender: number;
    totalSaves: number;
};
