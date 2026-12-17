'use client';

import { useCallback, useRef, useState } from 'react';
import Link from 'next/link';
import { RotateCw } from 'lucide-react';
import type { PlayerCardData } from '@/lib/playerCard';
import { RatingPill } from '@/components/overview/RatingPill';
import { InfoTip } from '@/components/overview/InfoTip';
import { cn } from '@/lib/utils';
import s from './PlayerCard.module.css';

const initials = (name: string) =>
    name
        .replace(/[^\p{L}\p{N} ]/gu, '')
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((w) => w[0]!.toUpperCase())
        .join('') || '?';

const f2 = (v: number) => v.toFixed(2);

/**
 * Collectible player card: Power as the overall, a role, six group-percentile
 * attributes. Click / tap / Enter / Space flips it to the extras on the back.
 */
export function PlayerCard({ card }: { card: PlayerCardData }): React.ReactElement {
    const [flipped, setFlipped] = useState(false);
    const stage = useRef<HTMLDivElement>(null);

    const onMove = useCallback((e: React.PointerEvent) => {
        const el = stage.current;
        if (!el || e.pointerType !== 'mouse') return;
        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        const r = el.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width;
        const y = (e.clientY - r.top) / r.height;
        el.dataset.tilting = 'true';
        el.style.setProperty('--ry', `${((x - 0.5) * 10).toFixed(2)}deg`);
        el.style.setProperty('--rx', `${((0.5 - y) * 8).toFixed(2)}deg`);
        el.style.setProperty('--mx', `${(x * 100).toFixed(1)}%`);
        el.style.setProperty('--my', `${(y * 100).toFixed(1)}%`);
        el.style.setProperty('--shine', '1');
    }, []);
    const onLeave = useCallback(() => {
        const el = stage.current;
        if (!el) return;
        el.dataset.tilting = 'false';
        for (const k of ['--rx', '--ry', '--mx', '--my', '--shine']) el.style.removeProperty(k);
    }, []);

    const overall =
        card.power == null
            ? 'Power not ranked yet'
            : `Power ${card.power}${card.early ? ', early' : ''}`;
    return (
        <div
            ref={stage}
            className={cn(s.stage, s[card.finish])}
            data-flipped={flipped}
            onPointerMove={onMove}
            onPointerLeave={onLeave}
        >
            <button
                type="button"
                className={s.toggle}
                aria-pressed={flipped}
                aria-label={`${card.name}'s player card: ${overall}, ${card.role.label}. ${flipped ? 'Showing the back; press to flip to the front.' : 'Press to flip for more stats.'}`}
                onClick={() => setFlipped((f) => !f)}
            />
            <div className={s.tilt}>
                <div className={s.flipper}>
                    <div className={cn(s.face, s.front)} inert={flipped} aria-hidden={flipped}>
                        <Front card={card} />
                    </div>
                    <div className={cn(s.face, s.back)} inert={!flipped} aria-hidden={!flipped}>
                        <Back card={card} />
                    </div>
                </div>
            </div>
        </div>
    );
}

function Shell({
    card,
    children
}: {
    card: PlayerCardData;
    children: React.ReactNode;
}): React.ReactElement {
    return (
        <>
            <div className={s.frame} />
            <div className={s.body}>
                {card.finish === 'prism' && <div className={s.holo} />}
                <div className={s.shine} />
                {children}
            </div>
        </>
    );
}

function Front({ card }: { card: PlayerCardData }): React.ReactElement {
    const sash = card.power == null ? `NEEDS ${card.needs} MORE` : card.early ? 'EARLY' : null;
    return (
        <Shell card={card}>
            <div className={s.avatar}>
                <div className={s.avatarInner}>
                    {card.img ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                            src={card.img}
                            alt=""
                            width={148}
                            height={148}
                            className="h-full w-full object-cover"
                        />
                    ) : (
                        <span className="text-fg-2 flex h-full w-full items-center justify-center font-mono text-[44px] font-semibold">
                            {initials(card.name)}
                        </span>
                    )}
                </div>
            </div>
            {sash && <div className={s.sash}>{sash}</div>}

            {/* Overall, role, platform */}
            <div className="absolute top-[16px] left-[18px] flex w-[86px] flex-col items-center">
                <span
                    className={cn(
                        'num text-[58px] leading-[0.95] font-extrabold tracking-[-0.04em]',
                        s.ink
                    )}
                    title={card.power == null ? 'Power shows after a few games' : undefined}
                >
                    {card.power ?? '–'}
                </span>
                <span
                    className={cn(
                        'mt-1 text-[10px] font-semibold tracking-[0.18em] uppercase',
                        s.accent
                    )}
                >
                    Power
                </span>
                <span className={cn('my-2.5 w-10', s.rule)} />
                <span className="pointer-events-auto [&_button]:no-underline">
                    <InfoTip text={`${card.role.label}: ${card.role.info}`}>
                        <span className="text-fg text-[20px] leading-none font-bold tracking-[0.06em] no-underline">
                            {card.role.code}
                        </span>
                    </InfoTip>
                </span>
                <span className="text-fg-3 mt-1 text-[10.5px] font-medium">{card.role.label}</span>
            </div>

            {card.platform && (
                <span className="absolute top-[140px] right-[26px] z-[2] rounded-[3px] bg-black/60 px-1.5 py-[2px] text-[9px] font-semibold tracking-[0.14em] text-white/80 uppercase backdrop-blur-sm">
                    {card.platform}
                </span>
            )}

            {/* Name */}
            <div className="absolute inset-x-[18px] top-[184px] flex flex-col items-center gap-2.5">
                <h2 className="text-fg w-full truncate text-center text-[20px] leading-tight font-bold tracking-[0.04em] uppercase">
                    {card.name}
                </h2>
                <span className={cn('w-full', s.rule)} />
            </div>

            {/* Six attributes */}
            <div className="absolute inset-x-[22px] top-[240px] grid grid-cols-2 justify-items-center gap-y-[15px] [&_button]:no-underline">
                {card.stats.map((st) => (
                    <span key={st.key} className="pointer-events-auto">
                        <InfoTip text={st.detail ? `${st.info} ${st.detail}` : st.info}>
                            <span className="flex items-baseline gap-2">
                                <span className="num text-fg w-[34px] text-right text-[26px] leading-none font-bold">
                                    {st.value}
                                </span>
                                <span className="text-fg-2 w-[30px] text-[13px] font-semibold tracking-[0.1em]">
                                    {st.code}
                                </span>
                            </span>
                        </InfoTip>
                    </span>
                ))}
            </div>
            <span className="bg-line-2 absolute top-[240px] left-1/2 h-[112px] w-px" />

            {/* Footer */}
            <div className="absolute inset-x-[18px] bottom-[16px] flex items-center gap-2">
                <span className={cn('absolute inset-x-0 -top-[13px]', s.rule)} />
                <span className="pointer-events-auto flex items-center gap-1.5">
                    <RatingPill value={card.rating.avg} size="sm" early={card.rating.early} />
                    <span className="text-fg-3 text-[10px] font-semibold tracking-[0.12em]">
                        AVG
                    </span>
                </span>
                <span className="text-fg-4">·</span>
                <span className="num text-fg-2 text-[11.5px] font-semibold">
                    {card.games}
                    <span className="text-fg-3 ml-1 text-[10px] tracking-[0.12em]">GP</span>
                </span>
                {card.tierLabel && (
                    <>
                        <span className="text-fg-4">·</span>
                        <span
                            className={cn(
                                'text-[10px] font-semibold tracking-[0.12em] uppercase',
                                s.accent
                            )}
                        >
                            {card.tierLabel}
                        </span>
                    </>
                )}
                <RotateCw className={cn('text-fg-3 ml-auto h-3.5 w-3.5', s.hint)} aria-hidden />
            </div>
        </Shell>
    );
}

function Row({ k, children }: { k: string; children: React.ReactNode }): React.ReactElement {
    return (
        <div className="flex min-h-[19px] items-center gap-2 text-[11.5px]">
            <span className="text-fg-3 w-[78px] shrink-0">{k}</span>
            <span className="text-fg min-w-0 flex-1 truncate text-right">{children}</span>
        </div>
    );
}

const L =
    'pointer-events-auto underline decoration-white/20 underline-offset-2 hover:decoration-white/60';

function Back({ card }: { card: PlayerCardData }): React.ReactElement {
    const b = card.back;
    const played = b.wins + b.losses;
    const rate = played ? (b.wins / played) * 100 : 0;
    const cam = b.camera;
    const camText = cam
        ? [
              cam.fov != null && `${cam.fov} FOV`,
              cam.distance != null && `${cam.distance} dist`,
              cam.height != null && `${cam.height} ht`,
              cam.angle != null && `${cam.angle}°`,
              cam.stiffness != null && `${cam.stiffness.toFixed(2)} stiff`
          ]
              .filter(Boolean)
              .join(' · ')
        : null;
    return (
        <Shell card={card}>
            <div className="absolute inset-x-[18px] top-[16px] bottom-[14px] flex flex-col">
                {/* Header */}
                <div className="flex items-center gap-2.5">
                    <span className="border-line-2 bg-ink-3 relative h-9 w-9 shrink-0 overflow-hidden rounded-[4px] border">
                        {card.img ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                                src={card.img}
                                alt=""
                                width={36}
                                height={36}
                                className="h-full w-full object-cover"
                            />
                        ) : (
                            <span className="text-fg-2 flex h-full w-full items-center justify-center font-mono text-[12px] font-semibold">
                                {initials(card.name)}
                            </span>
                        )}
                    </span>
                    <div className="min-w-0 flex-1">
                        <div className="text-fg truncate text-[14px] leading-tight font-bold tracking-[0.03em] uppercase">
                            {card.name}
                        </div>
                        <div className="text-fg-3 text-[10.5px]">
                            {card.role.label} · {card.games} games
                        </div>
                    </div>
                    <div className="flex flex-col items-end leading-none">
                        <span className={cn('num text-[20px] font-extrabold', s.ink)}>
                            {card.rank != null ? `#${card.rank}` : '–'}
                        </span>
                        <span className="text-fg-3 mt-0.5 text-[9.5px] tracking-[0.08em] uppercase">
                            {card.rank != null ? `of ${card.of}` : 'unranked'}
                        </span>
                    </div>
                </div>

                <span className={cn('my-3', s.rule)} />

                {/* Record */}
                <div className="flex items-end justify-between">
                    <div>
                        <div className="text-fg-3 text-[9.5px] font-semibold tracking-[0.14em] uppercase">
                            Record
                        </div>
                        <div className="num text-fg text-[22px] leading-tight font-bold">
                            {b.wins}–{b.losses}
                        </div>
                    </div>
                    <div className="text-right">
                        <div className="text-fg-3 text-[9.5px] font-semibold tracking-[0.14em] uppercase">
                            Win
                        </div>
                        <div
                            className={cn(
                                'num text-[22px] leading-tight font-bold',
                                rate >= 50 ? 'text-[#34d399]' : 'text-loss'
                            )}
                        >
                            {rate.toFixed(0)}%
                        </div>
                    </div>
                    <div className="text-right">
                        <div className="text-fg-3 text-[9.5px] font-semibold tracking-[0.14em] uppercase">
                            MVP
                        </div>
                        <div className="num text-gold text-[22px] leading-tight font-bold">
                            {b.mvps}
                        </div>
                    </div>
                    <div className="text-right">
                        <div className="text-fg-3 text-[9.5px] font-semibold tracking-[0.14em] uppercase">
                            Streak
                        </div>
                        <div
                            className={cn(
                                'num text-[22px] leading-tight font-bold',
                                b.streak > 0
                                    ? 'text-[#34d399]'
                                    : b.streak < 0
                                      ? 'text-loss'
                                      : 'text-fg-3'
                            )}
                        >
                            {b.streak ? `${b.streak > 0 ? 'W' : 'L'}${Math.abs(b.streak)}` : '–'}
                        </div>
                    </div>
                </div>

                {/* Per game */}
                <div className="border-line bg-line mt-3 grid grid-cols-4 gap-px overflow-hidden rounded-[6px] border">
                    {(
                        [
                            ['Goals', b.perGame.goals],
                            ['Assists', b.perGame.assists],
                            ['Saves', b.perGame.saves],
                            ['Shots', b.perGame.shots]
                        ] as const
                    ).map(([k, v]) => (
                        <div key={k} className="bg-[#111115] px-1 py-1.5 text-center">
                            <div className="num text-fg text-[14px] leading-tight font-semibold">
                                {f2(v)}
                            </div>
                            <div className="text-fg-3 text-[9.5px]">{k}</div>
                        </div>
                    ))}
                </div>
                <div className="text-fg-4 mt-1 text-right text-[9.5px]">per game</div>

                {/* Extras */}
                <div className="mt-1 flex flex-col gap-[3px]">
                    <Row k="Avg rating">
                        <span className="inline-flex items-center gap-1.5">
                            <span className="pointer-events-auto">
                                <RatingPill
                                    value={card.rating.avg}
                                    size="sm"
                                    early={card.rating.early}
                                />
                            </span>
                            {b.best && (
                                <Link
                                    href={`/games/${b.best.gameId}`}
                                    className={cn(L, 'text-fg-2')}
                                >
                                    best {b.best.rating.toFixed(1)}
                                </Link>
                            )}
                        </span>
                    </Row>
                    <Row k="Signature">
                        {b.style ? `${b.style.label} · ${b.style.n} of ${b.style.of}` : '–'}
                    </Row>
                    <Row k="Best duo">
                        {b.duo ? (
                            <>
                                <Link href={`/players/${b.duo.id}`} className={L}>
                                    {b.duo.name}
                                </Link>
                                <span className="text-fg-3">
                                    {' '}
                                    ·{' '}
                                    {b.duo.score != null
                                        ? `${b.duo.score} chem`
                                        : `${b.duo.games} games`}
                                </span>
                            </>
                        ) : (
                            '–'
                        )}
                    </Row>
                    <Row k="Demos most">
                        {b.victim ? (
                            <>
                                <Link href={`/players/${b.victim.id}`} className={L}>
                                    {b.victim.name}
                                </Link>
                                <span className="text-fg-3"> ×{b.victim.n}</span>
                            </>
                        ) : (
                            '–'
                        )}
                    </Row>
                    <Row k="Nemesis">
                        {b.nemesis ? (
                            <>
                                <Link href={`/players/${b.nemesis.id}`} className={L}>
                                    {b.nemesis.name}
                                </Link>
                                <span className="text-fg-3"> ×{b.nemesis.n}</span>
                            </>
                        ) : (
                            '–'
                        )}
                    </Row>
                    <Row k="Hardest hit">
                        {b.hardestHit ? (
                            b.hardestHit.gameId ? (
                                <Link href={`/games/${b.hardestHit.gameId}`} className={L}>
                                    {b.hardestHit.display}
                                </Link>
                            ) : (
                                b.hardestHit.display
                            )
                        ) : (
                            '–'
                        )}
                    </Row>
                    <Row k="Best streak">
                        {b.bestStreak ? `${b.bestStreak} win${b.bestStreak === 1 ? '' : 's'}` : '–'}
                    </Row>
                    <Row k="Car">{b.car ?? '–'}</Row>
                </div>
                {camText && (
                    <div className="text-fg-3 mt-1 truncate text-right text-[10.5px]">
                        {camText}
                    </div>
                )}

                <div className="mt-auto flex items-center justify-center gap-1.5 pt-2">
                    <RotateCw className="text-fg-4 h-3 w-3" aria-hidden />
                    <span className="text-fg-4 text-[10px] tracking-[0.08em]">
                        Tap to flip back
                    </span>
                </div>
            </div>
        </Shell>
    );
}

const pctColor = (v: number) =>
    v >= 80
        ? '#34d399'
        : v >= 60
          ? '#a3c94a'
          : v >= 40
            ? 'var(--fg-2)'
            : v >= 20
              ? '#ffb02e'
              : '#ff7a45';

/** The card's six attributes spelled out: bar, percentile and the raw rates behind it. */
export function CardAttributes({
    card,
    info
}: {
    card: PlayerCardData;
    info: string;
}): React.ReactElement {
    return (
        <div className="panel px-5 py-4">
            <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
                <h2 className="flex items-center gap-1.5 text-[15px] font-semibold tracking-tight">
                    Card attributes
                    <InfoTip text={info} />
                </h2>
                <span className="text-fg-3 text-[12.5px]">
                    <span className="text-fg-2 font-semibold">{card.role.code}</span>{' '}
                    {card.role.label}:{' '}
                    {card.role.info.charAt(0).toLowerCase() + card.role.info.slice(1)}
                </span>
            </div>
            <div className="grid grid-cols-1 gap-x-8 gap-y-3 sm:grid-cols-2 xl:grid-cols-3">
                {card.stats.map((st) => (
                    <div key={st.key} className="min-w-0">
                        <div className="flex items-baseline gap-2">
                            <span className="text-fg-3 w-8 text-[11px] font-semibold tracking-[0.1em]">
                                {st.code}
                            </span>
                            <InfoTip text={st.info}>
                                <span className="text-fg-2 text-[13px]">{st.label}</span>
                            </InfoTip>
                            <span
                                className="num ml-auto text-[15px] font-semibold"
                                style={{ color: pctColor(st.value) }}
                            >
                                {st.value}
                            </span>
                        </div>
                        <div className="bg-ink-3 relative mt-1.5 h-1.5 overflow-hidden rounded-full">
                            <span className="absolute top-0 left-1/2 h-full w-px bg-white/15" />
                            <span
                                className="block h-full rounded-full"
                                style={{ width: `${st.value}%`, background: pctColor(st.value) }}
                            />
                        </div>
                        {st.detail && (
                            <div
                                className="text-fg-3 mt-1 truncate text-[11.5px]"
                                title={st.detail}
                            >
                                {st.detail}
                            </div>
                        )}
                    </div>
                ))}
            </div>
        </div>
    );
}
