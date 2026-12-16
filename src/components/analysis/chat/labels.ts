import { FEATURES } from '@/lib/analysis/features';
import { STATS } from '@/lib/statCatalog';

/** Leaderboard stat key (analysis feature or catalog slug) → label, for "Ranking saves…". */
export const FEATURE_LABELS: Record<string, string> = {
    ...Object.fromEntries(STATS.map((s) => [s.slug, s.label])),
    ...Object.fromEntries(FEATURES.map((f) => [f.key, f.label])),
    rating: 'Match rating',
    winRate: 'Win rate',
    skillAdjustedWin: 'Skill-adjusted wins'
};
