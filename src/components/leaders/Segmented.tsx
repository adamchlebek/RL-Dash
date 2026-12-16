import Link from 'next/link';
import { cn } from '@/lib/utils';

/** Link-based segmented control, so every state lives in the URL. */
export function Segmented({
    items,
    label
}: {
    items: { key: string; label: string; href: string; active: boolean; title?: string }[];
    label?: string;
}): React.ReactElement {
    return (
        <div className="flex items-center gap-2">
            {label && <span className="text-[12px] text-fg-3">{label}</span>}
            <nav className="flex rounded-xl border border-line bg-ink-1 p-1">
                {items.map((m) => (
                    <Link
                        key={m.key}
                        href={m.href}
                        scroll={false}
                        title={m.title}
                        className={cn(
                            'rounded-lg px-3 py-1.5 text-[13px] font-medium whitespace-nowrap transition-colors',
                            m.active ? 'bg-ink-3 text-fg' : 'text-fg-3 hover:text-fg-2'
                        )}
                    >
                        {m.label}
                    </Link>
                ))}
            </nav>
        </div>
    );
}
