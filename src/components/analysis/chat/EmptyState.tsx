import { Clapperboard, Crosshair, Flame, Shield, Swords, Trophy, Users } from 'lucide-react';
import type { ChatStarters, StarterKind } from '@/lib/analysis/ai/starters';
import { TONES, type Tone } from '@/components/overview/tone';
import { cn } from '@/lib/utils';
import { Faces } from './Card';

const KIND: Record<StarterKind, { icon: React.ReactNode; tone: Tone }> = {
    defence: { icon: <Shield />, tone: 'blue' },
    duo: { icon: <Users />, tone: 'violet' },
    form: { icon: <Flame />, tone: 'orange' },
    weakness: { icon: <Crosshair />, tone: 'red' },
    wins: { icon: <Trophy />, tone: 'yellow' },
    rivals: { icon: <Swords />, tone: 'cyan' },
    clips: { icon: <Clapperboard />, tone: 'violet' }
};

export function EmptyState({ starters, enabled, onPick }: { starters: ChatStarters; enabled: boolean; onPick: (q: string) => void }): React.ReactElement {
    if (!enabled)
        return (
            <div className="flex flex-col gap-1.5 pt-2">
                <p className="text-fg text-[15px] font-semibold tracking-tight">Chat is off on this deployment</p>
                <p className="text-fg-3 text-[13px] leading-relaxed">Claude isn&apos;t connected here yet. Everything else on the page still works.</p>
            </div>
        );
    return (
        <div className="flex flex-col gap-4 pt-1">
            <div className="flex flex-col gap-1">
                <p className="text-fg text-[17px] leading-snug font-semibold tracking-tight">
                    Settle it with {starters.games} game{starters.games === 1 ? '' : 's'} of evidence.
                </p>
                <p className="text-fg-3 text-[13px] leading-relaxed">Claude looks the numbers up first, then answers with the boards and cards to back it.</p>
            </div>
            {starters.items.length > 0 && (
                <div className="flex flex-col gap-1.5">
                    <span className="text-fg-4 font-mono text-[10px] tracking-[0.12em] uppercase">Try</span>
                    {starters.items.map((s) => {
                        const k = KIND[s.kind];
                        return (
                            <button
                                key={s.q}
                                onClick={() => onPick(s.q)}
                                className="group border-line bg-ink-0/40 hover:border-line-2 hover:bg-ink-2 flex items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors"
                            >
                                <span className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-lg [&>svg]:h-3.5 [&>svg]:w-3.5', TONES[k.tone])}>{k.icon}</span>
                                <span className="min-w-0 flex-1">
                                    <span className="text-fg-2 group-hover:text-fg block text-[13px] leading-snug transition-colors">{s.q}</span>
                                    {s.hint && <span className="text-fg-4 block truncate text-[11px]">{s.hint}</span>}
                                </span>
                                {s.who.length > 0 && <Faces who={s.who} size={20} />}
                            </button>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
