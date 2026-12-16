import { prisma } from './prisma';

/**
 * Steam profile pictures for players. Uses the Steam Web API when
 * STEAM_API_KEY is set, otherwise the public community profile XML (no key
 * needed; works for public profiles). Non-Steam players keep initials.
 */

const STEAM_ID = /^\d{17}$/;
const TIMEOUT_MS = 8000;

async function fetchWithTimeout(url: string): Promise<Response> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
        return await fetch(url, {
            signal: ctrl.signal,
            cache: 'no-store',
            headers: {
                // Steam serves bare requests from cloud IPs inconsistently.
                'User-Agent': 'Mozilla/5.0 (compatible; RLDash/1.0; +https://rl.chlebek.us)',
                Accept: 'text/xml,application/xml;q=0.9,*/*;q=0.8',
                'Accept-Language': 'en-US,en;q=0.9'
            }
        });
    } finally {
        clearTimeout(timer);
    }
}

/** Full-size avatars for up to 100 Steam IDs via the Web API. */
async function viaWebApi(ids: string[], key: string): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    for (let i = 0; i < ids.length; i += 100) {
        const url = `https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/?key=${encodeURIComponent(key)}&steamids=${ids.slice(i, i + 100).join(',')}`;
        const res = await fetchWithTimeout(url);
        if (!res.ok) throw new Error(`Steam API ${res.status}`);
        const body = (await res.json()) as {
            response?: { players?: { steamid: string; avatarfull?: string }[] };
        };
        for (const p of body.response?.players ?? []) {
            if (p.avatarfull) out.set(p.steamid, p.avatarfull);
        }
    }
    return out;
}

/** One avatar from the public profile XML (no API key). Throws with a reason on failure. */
async function viaProfileXml(id: string): Promise<string> {
    const res = await fetchWithTimeout(`https://steamcommunity.com/profiles/${id}/?xml=1`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const xml = await res.text();
    const m = xml.match(/<avatarFull>\s*(?:<!\[CDATA\[)?\s*(https:\/\/[^\]<\s]+)/);
    if (m) return m[1];
    if (/<privacyState>\s*private/i.test(xml)) throw new Error('private profile');
    if (/<error>/i.test(xml)) throw new Error('profile not found');
    throw new Error(`unexpected response (${xml.slice(0, 60).replace(/\s+/g, ' ')})`);
}

export async function fetchSteamAvatars(
    steamIds: string[],
    errors: Map<string, string> = new Map()
): Promise<Map<string, string>> {
    const ids = [...new Set(steamIds.filter((id) => STEAM_ID.test(id)))];
    for (const id of steamIds) if (!STEAM_ID.test(id)) errors.set(id, 'not a Steam ID');
    if (ids.length === 0) return new Map();

    const key = process.env.STEAM_API_KEY;
    if (key) {
        try {
            return await viaWebApi(ids, key);
        } catch (error) {
            console.warn('Steam Web API failed, falling back to profile XML:', error);
        }
    }

    const out = new Map<string, string>();
    // A few at a time to stay polite to steamcommunity.com.
    for (let i = 0; i < ids.length; i += 4) {
        const batch = ids.slice(i, i + 4);
        const results = await Promise.allSettled(batch.map(viaProfileXml));
        results.forEach((r, j) => {
            if (r.status === 'fulfilled') out.set(batch[j], r.value);
            else {
                const e = r.reason;
                errors.set(batch[j], e?.name === 'AbortError' ? 'timed out' : e instanceof Error ? e.message : 'failed');
            }
        });
    }
    return out;
}

export interface AvatarRefreshResult {
    checked: number;
    updated: number;
    missing: string[];
    /** Why each missing player had no picture, keyed by name */
    reasons: Record<string, string>;
}

/**
 * Updates Player.imageUrl for Steam players (platform 'steam', platformId is
 * the SteamID64). By default only players without a picture; `all` re-checks
 * everyone (avatars change). `playerIds` limits it to those players.
 */
export async function refreshSteamAvatars(
    opts: { all?: boolean; playerIds?: string[] } = {}
): Promise<AvatarRefreshResult> {
    const players = await prisma.player.findMany({
        where: {
            platform: 'steam',
            ...(opts.all ? {} : { imageUrl: null }),
            ...(opts.playerIds ? { id: { in: opts.playerIds } } : {})
        },
        select: { id: true, name: true, platformId: true, imageUrl: true }
    });
    if (players.length === 0) return { checked: 0, updated: 0, missing: [], reasons: {} };

    const errors = new Map<string, string>();
    const avatars = await fetchSteamAvatars(
        players.map((p) => p.platformId),
        errors
    );
    const reasons: Record<string, string> = {};
    let updated = 0;
    const missing: string[] = [];
    const updates: { id: string; url: string }[] = [];
    for (const p of players) {
        const url = avatars.get(p.platformId);
        if (!url) {
            missing.push(p.name);
            reasons[p.name] = errors.get(p.platformId) ?? 'no avatar returned';
            continue;
        }
        if (url !== p.imageUrl) updates.push({ id: p.id, url });
    }
    if (updates.length) {
        await prisma.$transaction(
            updates.map((u) => prisma.player.update({ where: { id: u.id }, data: { imageUrl: u.url } }))
        );
        updated = updates.length;
    }
    if (missing.length) console.warn('Steam avatars missing:', reasons);
    return { checked: players.length, updated, missing, reasons };
}
