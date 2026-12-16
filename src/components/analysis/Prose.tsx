import { Fragment } from 'react';
import { cn } from '@/lib/utils';

/** **bold** inside a line → <strong>. Everything else is plain text (no HTML). */
function inline(text: string): React.ReactNode[] {
    return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
        part.startsWith('**') && part.endsWith('**') && part.length > 4 ? (
            <strong key={i} className="text-fg font-semibold">
                {part.slice(2, -2)}
            </strong>
        ) : (
            <Fragment key={i}>{part.replace(/(^|\s)\*([^*\s][^*]*)\*(?=\s|$|[.,!?])/g, '$1$2')}</Fragment>
        )
    );
}

/**
 * A tiny, safe renderer for the markdown Claude writes: paragraphs, bullet and
 * numbered lists, **bold**. Headings are shown as bold lines.
 */
export function Prose({ text, className }: { text: string; className?: string }): React.ReactElement {
    const blocks = text.trim().split(/\n{2,}/);
    return (
        <div className={cn('flex flex-col gap-3', className)}>
            {blocks.map((b, i) => {
                const lines = b.split('\n').filter((l) => l.trim());
                if (lines.length >= 2 && lines.every((l) => l.trim().startsWith('|'))) {
                    const rows = lines
                        .filter((l) => !/^\s*\|[\s:|-]+\|\s*$/.test(l))
                        .map((l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim()));
                    const [head, ...body] = rows;
                    return (
                        <div key={i} className="overflow-x-auto">
                            <table className="w-full text-left text-[12.5px]">
                                <thead>
                                    <tr className="text-fg-4">
                                        {head.map((c, j) => (
                                            <th key={j} className="py-1 pr-3 font-medium whitespace-nowrap">
                                                {inline(c)}
                                            </th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody>
                                    {body.map((r, j) => (
                                        <tr key={j} className="border-line border-t">
                                            {r.map((c, k) => (
                                                <td key={k} className="num py-1 pr-3 whitespace-nowrap">
                                                    {inline(c)}
                                                </td>
                                            ))}
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    );
                }
                if (lines.length && lines.every((l) => /^\s*([-*•]|\d+[.)])\s+/.test(l))) {
                    const ordered = /^\s*\d/.test(lines[0]);
                    const List = ordered ? 'ol' : 'ul';
                    return (
                        <List key={i} className={cn('flex flex-col gap-1.5 pl-5', ordered ? 'list-decimal' : 'list-disc', 'marker:text-fg-4')}>
                            {lines.map((l, j) => (
                                <li key={j}>{inline(l.replace(/^\s*([-*•]|\d+[.)])\s+/, ''))}</li>
                            ))}
                        </List>
                    );
                }
                return (
                    <p key={i}>
                        {lines.map((l, j) => (
                            <Fragment key={j}>
                                {j > 0 && <br />}
                                {/^#{1,6}\s/.test(l) ? <strong className="text-fg font-semibold">{l.replace(/^#{1,6}\s+/, '')}</strong> : inline(l)}
                            </Fragment>
                        ))}
                    </p>
                );
            })}
        </div>
    );
}
