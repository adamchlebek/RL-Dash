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
        return await fetch(url, { signal: ctrl.signal, cache: 'no-store' });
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

/** One avatar from the public profile XML (no API key). */
async function viaProfileXml(id: string): Promise<string | null> {
    const res = await fetchWithTimeout(`https://steamcommunity.com/profiles/${id}/?xml=1`);
    if (!res.ok) return null;
    const xml = await res.text();
    const m = xml.match(/<avatarFull>\s*(?:<!\[CDATA\[)?\s*(https:\/\/[^\]<\s]+)/);
    return m ? m[1] : null;
}

export async function fetchSteamAvatars(steamIds: string[]): Promise<Map<string, string>> {
    const ids = [...new Set(steamIds.filter((id) => STEAM_ID.test(id)))];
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
            if (r.status === 'fulfilled' && r.value) out.set(batch[j], r.value);
        });
    }
    return out;
}

export interface AvatarRefreshResult {
    checked: number;
    updated: number;
    missing: string[];
}

/**
 * Updates GlobalPlayer.imageUrl for Steam players. By default only players
 * without a picture; `all` re-checks everyone (avatars change).
 */
export async function refreshSteamAvatars(opts: { all?: boolean } = {}): Promise<AvatarRefreshResult> {
    const players = await prisma.globalPlayer.findMany({
        where: { platform: 'steam', ...(opts.all ? {} : { imageUrl: null }) },
        select: { id: true, name: true, platformId: true, imageUrl: true }
    });
    if (players.length === 0) return { checked: 0, updated: 0, missing: [] };

    const avatars = await fetchSteamAvatars(players.map((p) => p.platformId));
    let updated = 0;
    const missing: string[] = [];
    for (const p of players) {
        const url = avatars.get(p.platformId);
        if (!url) {
            missing.push(p.name);
            continue;
        }
        if (url !== p.imageUrl) {
            await prisma.globalPlayer.update({ where: { id: p.id }, data: { imageUrl: url } });
            updated++;
        }
    }
    return { checked: players.length, updated, missing };
}
