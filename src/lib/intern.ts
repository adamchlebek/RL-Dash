import { cache } from 'react';

type Who = { id: string; name: string; img: string | null };

/**
 * One shared object per player for the whole request. React's RSC payload
 * writes an object once and refers back to it after that, so leaderboards that
 * repeat the same players dozens of times (overview leader cards, the player
 * page's rank badges) send each player's name and picture URL once.
 */
const whoTable = cache(() => new Map<string, Who>());

export function sharedWho<T extends Who>(who: T): Who {
    const table = whoTable();
    const known = table.get(who.id);
    if (known && known.name === who.name && known.img === who.img) return known;
    const own = { id: who.id, name: who.name, img: who.img };
    table.set(who.id, own);
    return own;
}

/** Rows with a `who`, re-pointed at the shared player objects. */
export function withSharedWho<R extends { who: Who }>(rows: R[]): R[] {
    return rows.map((r) => ({ ...r, who: sharedWho(r.who) }));
}
