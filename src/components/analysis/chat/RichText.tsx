import { Fragment, useMemo } from 'react';
import Link from 'next/link';
import type { StarterWho } from '@/lib/analysis/ai/starters';
import { cn } from '@/lib/utils';
import { Face } from './Card';

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function Mention({ who, first = true }: { who: StarterWho; first?: boolean }): React.ReactElement {
    if (!first)
        return (
            <Link href={`/players/${who.id}`} className="text-fg hover:text-signal font-medium transition-colors">
                {who.name}
            </Link>
        );
    return (
        <Link
            href={`/players/${who.id}`}
            className="text-fg decoration-line-2 hover:text-signal hover:decoration-signal/50 inline-flex items-baseline gap-[5px] font-medium whitespace-nowrap underline decoration-1 underline-offset-[3px] transition-colors"
        >
            <Face who={who} size={15} className="relative top-[2.5px]" />
            {who.name}
        </Link>
    );
}

type Ctx = { re: RegExp | null; byName: Map<string, StarterWho>; byId: Map<string, StarterWho>; seen: Set<string> };

/** Plain text → text with player names turned into mentions. */
function mentions(text: string, ctx: Ctx, key: string): React.ReactNode[] {
    if (!ctx.re) return [text];
    const out: React.ReactNode[] = [];
    let last = 0;
    for (const m of text.matchAll(ctx.re)) {
        const who = ctx.byName.get(m[0]);
        if (!who || m.index == null) continue;
        if (m.index > last) out.push(text.slice(last, m.index));
        out.push(<Mention key={`${key}-${m.index}`} who={who} first={!ctx.seen.has(who.id)} />);
        ctx.seen.add(who.id);
        last = m.index + m[0].length;
    }
    if (last < text.length) out.push(text.slice(last));
    return out;
}

/** **bold**, [label](/internal/link) and player mentions. Everything else is plain text (no HTML). */
function inline(text: string, ctx: Ctx, key: string): React.ReactNode[] {
    return text.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\([^)\s]+\))/g).map((part, i) => {
        const k = `${key}-${i}`;
        if (part.startsWith('**') && part.endsWith('**') && part.length > 4)
            return (
                <strong key={k} className="text-fg font-semibold">
                    {mentions(part.slice(2, -2), ctx, k)}
                </strong>
            );
        const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(part);
        if (link) {
            const [, label, href] = link;
            const player = /^\/players\/([^/?#]+)/.exec(href);
            const who = player ? ctx.byId.get(player[1]) : undefined;
            if (who) {
                const first = !ctx.seen.has(who.id);
                ctx.seen.add(who.id);
                return <Mention key={k} who={who} first={first} />;
            }
            if (href.startsWith('/') && !href.startsWith('//'))
                return (
                    <Link key={k} href={href} className="text-signal hover:underline">
                        {label}
                    </Link>
                );
            return <Fragment key={k}>{label}</Fragment>;
        }
        const plain = part.replace(/(^|\s)\*([^*\s][^*]*)\*(?=\s|$|[.,!?])/g, '$1$2');
        return <Fragment key={k}>{mentions(plain, ctx, k)}</Fragment>;
    });
}

const BULLET = /^\s*([-*•]|\d+[.)])\s+/;

/**
 * The few bits of markdown Claude writes (paragraphs, short lists, bold,
 * internal links), with every player name as a linked mention.
 */
/** First sentence of a line, when it splits cleanly (not inside **bold** or a [link]). */
function splitLead(line: string): [string, string] | null {
    const m = /^(.{12,220}?[.!?])\s+(?=\S)/u.exec(line);
    if (!m) return null;
    const lead = m[1];
    if ((lead.match(/\*\*/g)?.length ?? 0) % 2 || (lead.match(/\[/g)?.length ?? 0) !== (lead.match(/\]/g)?.length ?? 0)) return null;
    return [lead, line.slice(m[0].length)];
}

export function RichText({ text, roster, className, lead = false }: { text: string; roster: StarterWho[]; className?: string; lead?: boolean }): React.ReactElement {
    const base = useMemo(() => {
        const names = roster.map((r) => r.name).filter((n) => n.trim().length >= 2);
        names.sort((a, b) => b.length - a.length);
        return {
            re: names.length ? new RegExp(`(?<![\\p{L}\\p{N}_])(?:${names.map(esc).join('|')})(?![\\p{L}\\p{N}_])`, 'gu') : null,
            byName: new Map(roster.map((r) => [r.name, r])),
            byId: new Map(roster.map((r) => [r.id, r]))
        };
    }, [roster]);
    // Avatar on a player's first mention only; later ones are plain links.
    const ctx: Ctx = { ...base, seen: new Set() };
    const blocks = text.trim().split(/\n{2,}/);
    return (
        <div className={cn('flex flex-col gap-2.5', className)}>
            {blocks.map((b, i) => {
                const lines = b.split('\n').filter((l) => l.trim());
                if (lines.length && lines.every((l) => BULLET.test(l))) {
                    const ordered = /^\s*\d/.test(lines[0]);
                    const List = ordered ? 'ol' : 'ul';
                    return (
                        <List key={i} className={cn('flex flex-col gap-1 pl-4', ordered ? 'list-decimal' : 'list-disc', 'marker:text-fg-4')}>
                            {lines.map((l, j) => (
                                <li key={j}>{inline(l.replace(BULLET, ''), ctx, `${i}-${j}`)}</li>
                            ))}
                        </List>
                    );
                }
                return (
                    <p key={i}>
                        {lines.map((l, j) => (
                            <Fragment key={j}>
                                {j > 0 && <br />}
                                {/^#{1,6}\s/.test(l) ? (
                                    <strong className="text-fg font-semibold">{l.replace(/^#{1,6}\s+/, '')}</strong>
                                ) : lead && i === 0 && j === 0 && splitLead(l) ? (
                                    <>
                                        <span className="text-fg">{inline(splitLead(l)![0], ctx, `${i}-${j}-l`)}</span> {inline(splitLead(l)![1], ctx, `${i}-${j}-r`)}
                                    </>
                                ) : (
                                    inline(l.replace(/^>\s?/, ''), ctx, `${i}-${j}`)
                                )}
                            </Fragment>
                        ))}
                    </p>
                );
            })}
        </div>
    );
}
