import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { Avatar } from '@/components/ui/primitives';
import { cn } from '@/lib/utils';

/**
 * The frame every answer card shares: a quiet label row (kind · title · link)
 * over an inset body. Cards sit inside the chat's ink-1 panel, so they use the
 * darker ink-0 well with a hairline, like the rest of the site's panels.
 */
export function Card({
    kind,
    title,
    meta,
    href,
    hrefLabel = 'Open',
    children,
    className,
    bodyClassName
}: {
    kind: string;
    title?: React.ReactNode;
    meta?: React.ReactNode;
    href?: string | null;
    hrefLabel?: string;
    children: React.ReactNode;
    className?: string;
    bodyClassName?: string;
}): React.ReactElement {
    return (
        <section className={cn('border-line bg-ink-0/60 animate-rise overflow-hidden rounded-xl border', className)}>
            <header className="flex min-h-9 items-center gap-2 px-3 pt-2.5 pb-1.5">
                <span className="text-fg-4 font-mono text-[10px] tracking-[0.12em] uppercase">{kind}</span>
                {title && <span className="text-fg truncate text-[12.5px] font-medium">{title}</span>}
                {meta && <span className="text-fg-4 truncate text-[11.5px]">{meta}</span>}
                {href && (
                    <Link href={href} className="text-fg-3 hover:text-fg ml-auto inline-flex shrink-0 items-center gap-0.5 text-[11.5px] transition-colors">
                        {hrefLabel}
                        <ArrowUpRight className="h-3 w-3" />
                    </Link>
                )}
            </header>
            <div className={cn('px-3 pb-3', bodyClassName)}>{children}</div>
        </section>
    );
}

export function Face({ who, size = 20, className }: { who: { name: string; img: string | null }; size?: number; className?: string }): React.ReactElement {
    return <Avatar name={who.name} src={who.img} size={size} className={cn('!rounded-full', className)} />;
}

/** Overlapping avatars for a group of players. */
export function Faces({ who, size = 18, max = 4 }: { who: { id: string; name: string; img: string | null }[]; size?: number; max?: number }): React.ReactElement {
    const shown = who.slice(0, max);
    return (
        <span className="flex shrink-0 items-center">
            {shown.map((w, i) => (
                <Face key={w.id} who={w} size={size} className={cn('ring-ink-0 ring-2', i > 0 && '-ml-1.5')} />
            ))}
            {who.length > max && <span className="text-fg-4 ml-1 text-[10.5px]">+{who.length - max}</span>}
        </span>
    );
}

/** A "Show all" / "Show less" toggle row. */
export function MoreToggle({ open, count, onClick, label = 'Show all' }: { open: boolean; count: number; onClick: () => void; label?: string }): React.ReactElement {
    return (
        <button onClick={onClick} className="text-fg-3 hover:text-fg mt-1.5 w-full rounded-md py-1 text-left text-[11.5px] transition-colors">
            {open ? 'Show less' : `${label} ${count}`}
        </button>
    );
}

export const shortDate = (iso: string): string => {
    const d = new Date(`${iso}T12:00:00Z`);
    return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
};
