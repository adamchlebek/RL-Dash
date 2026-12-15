'use client';

import {
    Award,
    Bomb,
    Cat,
    Clock,
    Crosshair,
    Goal,
    Handshake,
    HeartCrack,
    Shield,
    Skull,
    Target,
    Trophy,
    TrendingDown,
    TrendingUp,
    Flame,
    Users,
    Swords,
    User,
    Medal
} from 'lucide-react';
import { useApi } from '@/lib/api';
import { SectionTitle } from '@/components/ui/misc';
import { IndividualRecordCard, MatchupRecordCard, TeamRecordCard } from './RecordCards';
import type { Achievements, GameRecords, TeamRecords } from './types';

export function useRecords() {
    const team = useApi<TeamRecords>('/api/stats/team');
    const game = useApi<GameRecords>('/api/stats/game');
    const ach = useApi<Achievements>('/api/stats/achievements');
    return { team: team.data, game: game.data, ach: ach.data };
}

export function TeamRecordsGrid({ team }: { team?: TeamRecords }): React.ReactElement {
    return (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <TeamRecordCard label="Best 3s team" icon={Trophy} stat={team?.best3sTeam} />
            <TeamRecordCard label="Best 2s team" icon={Trophy} stat={team?.best2sTeam} />
            <TeamRecordCard label="Worst 3s team" icon={Skull} stat={team?.worst3sTeam} worst />
            <TeamRecordCard label="Worst 2s team" icon={Skull} stat={team?.worst2sTeam} worst />
        </div>
    );
}

export function Records(): React.ReactElement {
    const { team, game, ach } = useRecords();

    return (
        <div className="space-y-10">
            <section>
                <SectionTitle
                    icon={<Users />}
                    title="Teams"
                    description="Best and worst win rates. 3s need 5+ games together, 2s need 10+."
                />
                <TeamRecordsGrid team={team} />
            </section>

            <section>
                <SectionTitle
                    icon={<Swords />}
                    title="Games"
                    description="Click a card to open the game"
                />
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                    <MatchupRecordCard label="Biggest blowout" icon={Award} stat={game?.biggestWinDeficit} tone="gold" subtitle="final score" />
                    <MatchupRecordCard label="Longest game" icon={Clock} stat={game?.longestGame} tone="accent" subtitle="incl. overtime" />
                    <MatchupRecordCard label="Highest scoring game" icon={Target} stat={game?.highestScoringGame} tone="orange" />
                    <MatchupRecordCard label="Most shots in a game" icon={Crosshair} stat={game?.mostTotalShotsInGame} tone="blue" subtitle="shots, both teams" />
                    <MatchupRecordCard label="Most saves in a game" icon={Shield} stat={game?.mostTotalSavesInGame} tone="win" subtitle="saves, both teams" />
                    <MatchupRecordCard label="Most demos in a game" icon={Bomb} stat={game?.mostTotalDemosInGame} tone="loss" subtitle="demos, both teams" />
                </div>
            </section>

            <section>
                <SectionTitle icon={<User />} title="Single-game bests" description="Best individual performance in one game" />
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                    <IndividualRecordCard label="Most goals" icon={Goal} stat={game?.mostGoalsInGame} unit="goals" />
                    <IndividualRecordCard label="Most assists" icon={Handshake} stat={game?.mostAssistsInGame} unit="assists" />
                    <IndividualRecordCard label="Most saves" icon={Shield} stat={game?.mostSavesInGame} unit="saves" />
                    <IndividualRecordCard label="Most shots" icon={Crosshair} stat={game?.mostShotsInGame} unit="shots" />
                    <IndividualRecordCard label="Highest score" icon={TrendingUp} stat={ach?.highestPoints} unit="pts" />
                    <IndividualRecordCard label="Lowest score" icon={TrendingDown} stat={ach?.lowestPoints} unit="pts" tone="loss" />
                    <IndividualRecordCard label="Most demos" icon={Bomb} stat={ach?.mostDemos} unit="demos" tone="orange" />
                </div>
            </section>

            <section>
                <SectionTitle icon={<Medal />} title="Career" description="Records across all games" />
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                    <IndividualRecordCard label="Longest win streak" icon={Flame} stat={ach?.longestWinStreak} unit="wins" tone="win" />
                    <IndividualRecordCard label="Longest loss streak" icon={HeartCrack} stat={ach?.longestLossStreak} unit="losses" tone="loss" />
                    <IndividualRecordCard label="Most forfeits" icon={Cat} stat={ach?.mostForfeits} unit="forfeits" tone="accent" />
                </div>
            </section>
        </div>
    );
}
