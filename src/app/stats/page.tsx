import Link from 'next/link';
import type { Metadata } from 'next';
import { STATS } from '@/lib/statCatalog';

export const metadata: Metadata = { title: 'Stats' };

const GROUPS: { title: string; sections: string[] }[] = [
    { title: 'Scoring & rating', sections: ['leaders-scoring', 'leaders-overall', 'ranking'] },
    { title: 'Clutch & goal types', sections: ['leaders-clutch', 'goal-styles'] },
    { title: 'Mechanics', sections: ['leaders-mechanics', 'single-game-records'] },
    { title: 'Playmaking & duels', sections: ['leaders-playmaking'] },
    { title: 'Kickoffs & ball control', sections: ['leaders-kickoffs'] },
    { title: 'Defense & blame', sections: ['leaders-defense'] },
    { title: 'Boost & movement', sections: ['leaders-boost'] }
];

/** Every searchable stat, grouped. Each opens its own page. */
export default function StatsIndex(): React.ReactElement {
    return (
        <div className="flex flex-col gap-8 pt-4">
            <header className="flex flex-col gap-2">
                <h1 className="text-[36px] leading-tight font-bold tracking-tight">Stats</h1>
                <p className="text-fg-2 max-w-2xl text-[15px]">
                    Every stat we track. Open one for the full leaderboard, the best single games and every time it happened. You can also type a
                    stat into the search bar (⌘K).
                </p>
            </header>
            {GROUPS.map((g) => {
                const list = STATS.filter((s) => s.section && g.sections.includes(s.section));
                if (!list.length) return null;
                return (
                    <section key={g.title}>
                        <h2 className="mb-3 text-[18px] font-semibold tracking-tight">{g.title}</h2>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                            {list.map((s) => (
                                <Link
                                    key={s.slug}
                                    href={`/stats/${s.slug}`}
                                    className="panel hover:border-line-2 group flex flex-col gap-1 px-4 py-3 transition-colors"
                                >
                                    <span className="group-hover:text-signal font-medium">{s.label}</span>
                                    <span className="text-fg-3 line-clamp-2 text-[12.5px]">{s.info}</span>
                                </Link>
                            ))}
                        </div>
                    </section>
                );
            })}
        </div>
    );
}
