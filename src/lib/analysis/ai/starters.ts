import type { Analysis } from '../index';

export type StarterKind = 'defence' | 'duo' | 'form' | 'weakness' | 'wins' | 'rivals' | 'clips';

export interface StarterWho {
    id: string;
    name: string;
    img: string | null;
}

export interface Starter {
    q: string;
    kind: StarterKind;
    /** Players the question is about (avatars on the card). */
    who: StarterWho[];
    /** A short real-data hint under the question. */
    hint?: string;
}

export interface ChatStarters {
    items: Starter[];
    /** Everyone in the data, so names in answers become links. */
    roster: StarterWho[];
    games: number;
}

/** Starter questions for the chat, built from whoever is actually in the data. */
export function starterQuestions(a: Analysis): ChatStarters {
    const roster = a.players.map((p) => ({ id: p.id, name: p.name, img: p.img }));
    const who = (id: string) => roster.find((p) => p.id === id)!;
    if (!a.totals.games) return { items: [], roster, games: 0 };
    const out: Starter[] = [
        { q: 'Make me a reel of every poop shot', kind: 'clips', who: [], hint: 'Every soft, scrappy goal, in 3D' },
        { q: "Who's the best defender?", kind: 'defence', who: [], hint: 'Saves, positioning, last-back goals' }
    ];
    const duo = [...a.duos.duos].sort((x, y) => y.games - x.games)[0];
    if (duo) out.push({ q: `How do ${duo.a.name} and ${duo.b.name} do together?`, kind: 'duo', who: [who(duo.a.playerId), who(duo.b.playerId)], hint: `${duo.games} games as a duo` });
    const hot = a.form.rows.find((r) => r.status === 'hot' || r.status === 'cold');
    out.push(
        hot
            ? { q: `Is ${hot.name} really ${hot.status === 'hot' ? 'on fire' : 'in a slump'}?`, kind: 'form', who: [who(hot.playerId)], hint: `Last ${hot.recent.games} games` }
            : { q: "Who's on form right now?", kind: 'form', who: [], hint: 'Recent games vs before' }
    );
    const most = a.players[0];
    if (most) out.push({ q: `What's ${most.name}'s biggest weakness?`, kind: 'weakness', who: [who(most.id)], hint: `${most.games} games on record` });
    out.push({ q: 'What actually wins us games?', kind: 'wins', who: [], hint: 'Stats that split wins from losses' });
    const second = a.players[1];
    if (most && second) out.push({ q: `Who wins more head to head, ${most.name} or ${second.name}?`, kind: 'rivals', who: [who(most.id), who(second.id)] });
    return { items: out.slice(0, 5), roster, games: a.totals.games };
}
