'use client';

import { useState } from 'react';
import { Pitch, toScreen } from '@/components/field/Pitch';
import { Face, Key } from './ui';
import { cn } from '@/lib/utils';

export interface TouchPoint {
    x: number;
    y: number;
    team: number;
    who: number;
    hard: boolean;
    /** km/h of the hit */
    kph: number;
    /** 3D viewer link (hard hits only) */
    href?: string;
}

/** Every touch of the ball, coloured by team; hard hits drawn larger. Filter by player. */
export function TouchMap({ touches, players }: { touches: TouchPoint[]; players: { name: string; img?: string | null; team: number }[] }): React.ReactElement {
    const [who, setWho] = useState<number | null>(null);
    const [hardOnly, setHardOnly] = useState(false);
    const shown = touches.filter((t) => (who == null || t.who === who) && (!hardOnly || t.hard));
    // Soft touches first so hard hits sit on top.
    const sorted = [...shown].sort((a, b) => Number(a.hard) - Number(b.hard));

    const chip = (active: boolean) =>
        cn(
            'flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12px] font-medium transition-colors',
            active ? 'border-line-2 bg-ink-3 text-fg' : 'border-line text-fg-3 hover:text-fg-2'
        );

    return (
        <div>
            <div className="scrollbar-none mb-3 flex gap-1.5 overflow-x-auto">
                <button type="button" className={chip(who == null)} onClick={() => setWho(null)}>
                    Everyone
                </button>
                {players.map((p, i) => (
                    <button key={i} type="button" className={chip(who === i)} onClick={() => setWho(who === i ? null : i)}>
                        <Face name={p.name} src={p.img} size={16} />
                        <span className={cn('max-w-[7rem] truncate', who === i && (p.team === 0 ? 'text-blue' : 'text-orange'))}>{p.name}</span>
                    </button>
                ))}
            </div>
            <Pitch className="w-full">
                {sorted.map((t, i) => {
                    const s = toScreen(t.x, t.y);
                    const color = t.team === 0 ? 'var(--blue)' : 'var(--orange)';
                    return t.hard ? (
                        <a key={i} href={t.href} className="cursor-pointer [&:hover>circle]:stroke-[#a99dff]">
                            <title>{`${players[t.who]?.name ?? ''} · ${t.kph.toFixed(0)} km/h hit · click to watch in 3D`}</title>
                            <circle cx={s.sx} cy={s.sy} r={135} fill={color} stroke="#fff" strokeOpacity={0.85} strokeWidth={30} />
                        </a>
                    ) : (
                        <circle key={i} cx={s.sx} cy={s.sy} r={80} fill={color} opacity={0.55} />
                    );
                })}
            </Pitch>
            <div className="mt-3 flex flex-wrap items-center gap-4">
                <Key color="var(--blue)">Blue</Key>
                <Key color="var(--orange)">Orange</Key>
                <Key color="#fff" shape="ring">Hard hit (click to watch)</Key>
                <label className="ml-auto flex cursor-pointer items-center gap-2 text-[12px] text-fg-3">
                    <input type="checkbox" checked={hardOnly} onChange={(e) => setHardOnly(e.target.checked)} className="accent-[#8b7cff]" />
                    Hard hits only
                </label>
                <span className="num text-[12px] text-fg-4">{shown.length} touches</span>
            </div>
        </div>
    );
}
