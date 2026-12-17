import { CircleAlert } from 'lucide-react';
import { FEATURE_LABELS } from './labels';
import { CompilationCard } from './CompilationCard';
import { FindingsCard } from './FindingsCard';
import { GameCard } from './GameCard';
import { GamesCard } from './GamesCard';
import { TableCard } from './TableCard';
import { TrendCard } from './TrendCard';
import { GoalsCard } from './GoalsCard';
import { Leaderboard } from './Leaderboard';
import { NightsCard } from './NightsCard';
import { PairCard } from './PairCard';
import { PlayerCard } from './PlayerCard';
import { RecordsCard } from './RecordsCard';
import { ToolSkeleton } from './Skeleton';
import type { ChatToolPart } from './types';

type Input = Record<string, unknown> | undefined;

const list = (xs: string[]) => (xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);

/** What the skeleton says while a tool runs. */
function runningLabel(name: string, input: Input): string {
    const i = input ?? {};
    switch (name) {
        case 'leaderboard': {
            const stats = Array.isArray(i.stats) ? (i.stats as unknown[]).filter((s): s is string => typeof s === 'string') : [];
            return stats.length ? `Ranking ${list(stats.map((s) => FEATURE_LABELS[s] ?? s).map((s) => s.toLowerCase()))}…` : 'Ranking everyone…';
        }
        case 'playerReport':
            return typeof i.name === 'string' ? `Scouting ${i.name}…` : 'Scouting…';
        case 'pair':
            return typeof i.a === 'string' && typeof i.b === 'string' ? `${i.a} & ${i.b}, together and apart…` : 'Checking the duo…';
        case 'records':
            return 'Digging out the records…';
        case 'nights':
            return i.detail ? 'Replaying the night…' : 'Pulling recent nights…';
        case 'goalProfiles':
            return typeof i.name === 'string' ? `How ${i.name} scores…` : 'Sorting goals by type…';
        case 'analysis':
            return 'Running the numbers…';
        case 'findGoals':
            return i.preset === 'poop' ? 'Finding every poop shot…' : typeof i.scorer === 'string' ? `Pulling ${i.scorer}'s goals…` : 'Pulling the goals…';
        case 'findMoments':
            return typeof i.kind === 'string' ? `Finding every ${String(i.kind).replace(/_/g, ' ')}…` : 'Finding the moments…';
        case 'findGames':
        case 'headToHead':
            return 'Going through the games…';
        case 'gameDetail':
            return 'Replaying the game…';
        case 'playerTrend':
            return 'Charting it over time…';
        case 'compare':
            return 'Lining them up…';
        case 'rankings':
            return 'Ranking by Power…';
        case 'streaks':
            return typeof i.name === 'string' ? `${i.name}'s streaks…` : 'Counting streaks…';
        case 'query':
            return typeof i.title === 'string' ? `${i.title}…` : 'Querying every game…';
        default:
            return 'Looking it up…';
    }
}

/** One tool call in an answer: a skeleton while it runs, then its card. */
export function ToolView({ part, live }: { part: ChatToolPart; live: boolean }): React.ReactElement | null {
    const name = part.type.slice(5);
    if (name === 'listPlayers' || name === 'describeData' || name === 'howItWorks' || name === 'gameRating') return null;
    if (part.state === 'input-streaming' || part.state === 'input-available')
        return live ? <ToolSkeleton name={name} label={runningLabel(name, part.input as Input)} /> : <p className="text-fg-4 text-[12px]">Stopped before this loaded.</p>;
    if (part.state === 'output-error')
        return (
            <p className="text-fg-3 flex items-center gap-1.5 text-[12px]">
                <CircleAlert className="h-3.5 w-3.5" /> Couldn&apos;t load that one.
            </p>
        );
    if (part.state !== 'output-available') return null;
    const out = part.output as { error?: string; ui?: unknown };
    if (out.error || !out.ui) {
        if (!out.error) return null;
        return (
            <p className="text-fg-3 flex items-center gap-1.5 text-[12px]">
                <CircleAlert className="h-3.5 w-3.5 shrink-0" /> {out.error.split('. Players:')[0]}
            </p>
        );
    }
    switch (part.type) {
        case 'tool-leaderboard':
            return part.output.ui && <Leaderboard boards={part.output.ui.boards} focusId={part.output.ui.focusId} />;
        case 'tool-playerReport':
            return part.output.ui && <PlayerCard p={part.output.ui} />;
        case 'tool-pair':
            return part.output.ui && <PairCard d={part.output.ui} />;
        case 'tool-records':
            return part.output.ui && <RecordsCard d={part.output.ui} />;
        case 'tool-nights':
            return part.output.ui && <NightsCard d={part.output.ui} />;
        case 'tool-goalProfiles':
            return part.output.ui && <GoalsCard d={part.output.ui} />;
        case 'tool-analysis':
            return part.output.ui && <FindingsCard d={part.output.ui} />;
        case 'tool-findGoals':
        case 'tool-findMoments':
            return part.output.ui && <CompilationCard d={part.output.ui} />;
        case 'tool-findGames':
        case 'tool-headToHead':
            return part.output.ui && <GamesCard d={part.output.ui} />;
        case 'tool-gameDetail':
            return part.output.ui && <GameCard d={part.output.ui} />;
        case 'tool-playerTrend':
            return part.output.ui && <TrendCard d={part.output.ui} />;
        case 'tool-compare':
        case 'tool-rankings':
            return part.output.ui && <Leaderboard boards={part.output.ui.boards} focusId={part.output.ui.focusId} />;
        case 'tool-streaks':
            return part.output.ui && <FindingsCard d={part.output.ui} />;
        case 'tool-query':
            return part.output.ui && <TableCard d={part.output.ui} />;
        default:
            return null;
    }
}
