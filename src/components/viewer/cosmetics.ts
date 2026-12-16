/**
 * Colours for a player's boost and supersonic trail, guessed from their
 * loadout: an item's paint when it has one, otherwise a colour word in the
 * item's name, otherwise null (the caller falls back to the team colour).
 * These are our own stand-in effects, so this only picks a tint.
 */

export type ItemRef = { name: string | null; paint: string | null } | null;

/** Painted-item colours (the paint names a replay records). */
const PAINT: Record<string, number> = {
    crimson: 0xe0283c,
    lime: 0x9be83a,
    black: 0x6a6a80,
    'sky blue': 0x6fd0ff,
    cobalt: 0x3d63ff,
    'burnt sienna': 0xd9743a,
    'forest green': 0x3fae54,
    purple: 0x9c5cff,
    pink: 0xff79c8,
    orange: 0xff8f1f,
    grey: 0xb4bac4,
    'titanium white': 0xf2f5ff,
    saffron: 0xffcf3a,
    gold: 0xffc94a,
    'rose gold': 0xf5aa9e,
    'white gold': 0xf6e9b8,
    onyx: 0x5d5d6e,
    platinum: 0xdfe5ee
};

/** Colour words that commonly appear in item names. Order matters: first match wins. */
const WORDS: [RegExp, number][] = [
    [/\b(alpha|gold(en)?|royal|crown|champion)\b/i, 0xffcf4a],
    [/\b(ice|frost|frozen|snow|glacier|cryo)\b/i, 0xbfeaff],
    [/\b(toxic|radioactive|nuclear|slime|acid)\b/i, 0x8dff3a],
    [/\b(fire|flame|inferno|burn|lava|magma|blaze)\b/i, 0xff6a1f],
    [/\b(plasma|ion|electr\w*|volt\w*|lightning|thunder|spark)\b/i, 0x6fe2ff],
    [/\b(shadow|dark|void|black|nebula|cosmic)\b/i, 0x9b6bff],
    [/\b(love|heart|candy|sweet|bubble\s?gum)\b/i, 0xff7ac8],
    [/\b(red|crimson|blood)\b/i, 0xff3a3a],
    [/\b(green|lime|emerald)\b/i, 0x6fe36f],
    [/\b(purple|violet)\b/i, 0xa46bff],
    [/\b(white|light)\b/i, 0xf2f5ff]
];

export function itemColor(item: ItemRef): number | null {
    if (!item) return null;
    if (item.paint) {
        const hex = PAINT[item.paint.trim().toLowerCase()];
        if (hex != null) return hex;
    }
    if (item.name) for (const [re, hex] of WORDS) if (re.test(item.name)) return hex;
    return null;
}

/** Goal explosion flavour from the item name: an accent colour and a shape. */
export type BurstStyle = { accent: number; rise: number; rings: number; sparkScale: number };

export function burstStyle(name: string | null): BurstStyle {
    const n = name ?? '';
    if (/\b(fire|flame|inferno|dragon|lava|magma|hell)\w*/i.test(n))
        return { accent: 0xffc36b, rise: 1.6, rings: 1, sparkScale: 1.15 };
    if (/\b(ice|frost|frozen|snow|glacier|winter)\w*/i.test(n))
        return { accent: 0xdff6ff, rise: 0.6, rings: 2, sparkScale: 0.9 };
    if (/\b(electr|volt|shock|thunder|lightning|plasma|neon)\w*/i.test(n))
        return { accent: 0xbff4ff, rise: 0.9, rings: 3, sparkScale: 1.1 };
    if (/\b(gold|champ|crown|royal|trophy|alpha)\w*/i.test(n))
        return { accent: 0xffd55a, rise: 1.1, rings: 2, sparkScale: 1.2 };
    if (/\b(dark|void|shadow|black|nebula|cosmic|galaxy)\w*/i.test(n))
        return { accent: 0xb48cff, rise: 0.8, rings: 2, sparkScale: 1 };
    return { accent: 0xffffff, rise: 1, rings: 2, sparkScale: 1 };
}
