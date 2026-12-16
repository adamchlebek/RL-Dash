import products from './products.json';
import type { LoadoutSlot, PlayerMeta } from './types';

/**
 * Rocket League product id → display name, from RLBot's items.csv
 * (github.com/RLBot/gui, frontend/src/assets/items.csv). Items newer than that
 * list resolve to null.
 */
const names = products.items as Record<string, string>;

export function productName(id: number | null | undefined): string | null {
    if (!id) return null;
    return names[String(id)] ?? null;
}

/** Painted-attribute colour ids (ProductAttribute_Painted_TA). */
export const PAINTS = [
    'None',
    'Crimson',
    'Lime',
    'Black',
    'Sky Blue',
    'Cobalt',
    'Burnt Sienna',
    'Forest Green',
    'Purple',
    'Pink',
    'Orange',
    'Grey',
    'Titanium White',
    'Saffron',
    'Gold',
    'Rose Gold',
    'White Gold',
    'Onyx',
    'Platinum'
] as const;

/** Loadout as { slot: { id, name, paint } } with names resolved; null slots are unequipped. */
export function namedLoadout(meta: PlayerMeta) {
    const out: Partial<
        Record<LoadoutSlot, { id: number; name: string | null; paint: string | null }>
    > = {};
    for (const [slot, item] of Object.entries(meta.loadout?.items ?? {})) {
        if (!item || !item.id) continue;
        out[slot as LoadoutSlot] = {
            id: item.id,
            name: productName(item.id),
            paint: item.paint?.name ?? null
        };
    }
    return out;
}
