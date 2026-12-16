import type { Analysis } from '../index';

/** Starter questions for the chat, built from whoever is actually in the data. */
export function starterQuestions(a: Analysis): string[] {
    if (!a.totals.games) return [];
    const out: string[] = ["Who's the best defender?"];
    const duo = [...a.duos.duos].sort((x, y) => y.games - x.games)[0];
    if (duo) out.push(`How do ${duo.a.name} and ${duo.b.name} do together?`);
    const hot = a.form.rows.find((r) => r.status === 'hot' || r.status === 'cold');
    out.push(hot ? `Is ${hot.name} really ${hot.status === 'hot' ? 'on fire' : 'in a slump'}?` : "Who's on form right now?");
    const most = a.players[0];
    if (most) out.push(`What's ${most.name}'s biggest weakness?`);
    out.push('What actually wins us games?');
    const second = a.players[1];
    if (most && second) out.push(`Who wins more head to head, ${most.name} or ${second.name}?`);
    return out.slice(0, 5);
}
