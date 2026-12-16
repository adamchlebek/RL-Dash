import Link from 'next/link';
import { Camera, Car, Wifi } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Face, Pill } from './ui';

/**
 * Car, cosmetics, camera settings and ping per player. The replay parser fills
 * GamePlayer.loadout / camera / ping (parser v2+); older games have none, so
 * everything here is read defensively and empty players are dropped.
 */

export interface SetupInput {
    id: string;
    playerId: string;
    name: string;
    team: number;
    img?: string | null;
    loadout: unknown;
    camera: unknown;
    ping: number | null;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const norm = (k: string) => k.toLowerCase().replace(/[^a-z]/g, '');
const pretty = (k: string) => {
    const s = k
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .replace(/[_-]+/g, ' ')
        .trim()
        .toLowerCase();
    return s.charAt(0).toUpperCase() + s.slice(1);
};

/** A cosmetic slot can be a name, { name } / { label }, or a bare numeric id (useless to show). */
function labelOf(v: unknown): string | null {
    if (typeof v === 'string') return v.trim() || null;
    if (isObj(v)) for (const k of ['name', 'label', 'title']) if (typeof v[k] === 'string' && v[k]) return v[k] as string;
    return null;
}

const CAR_KEYS = ['car', 'carname', 'body', 'bodyname', 'carbody', 'vehicle'];
const HITBOX_KEYS = ['hitbox', 'hitboxfamily', 'carhitboxfamily'];
const SKIP = /id$|ids$|^paint|color|colour|finish|team$/;

function readLoadout(raw: unknown) {
    if (!isObj(raw)) return null;
    let car: string | null = null;
    let hitbox: string | null = null;
    const items: { label: string; value: string }[] = [];
    for (const [k, v] of Object.entries(raw)) {
        const n = norm(k);
        if (CAR_KEYS.includes(n)) car ??= labelOf(v);
        else if (HITBOX_KEYS.includes(n)) hitbox ??= labelOf(v);
        else if (!SKIP.test(n)) {
            const value = labelOf(v);
            if (value && value.toLowerCase() !== 'none') items.push({ label: pretty(k), value });
        }
    }
    if (!car && !hitbox && !items.length) return null;
    return { car, hitbox, items };
}

const CAMERA: { keys: string[]; label: string; fmt: (v: number) => string }[] = [
    { keys: ['fov', 'fieldofview'], label: 'FOV', fmt: (v) => `${v.toFixed(0)}°` },
    { keys: ['distance'], label: 'Distance', fmt: (v) => v.toFixed(0) },
    { keys: ['height'], label: 'Height', fmt: (v) => v.toFixed(0) },
    { keys: ['angle', 'pitch'], label: 'Angle', fmt: (v) => `${v.toFixed(0)}°` },
    { keys: ['stiffness'], label: 'Stiffness', fmt: (v) => v.toFixed(2) },
    { keys: ['swivelspeed', 'swivel'], label: 'Swivel', fmt: (v) => v.toFixed(1) },
    { keys: ['transitionspeed', 'transition'], label: 'Transition', fmt: (v) => v.toFixed(1) }
];

function readCamera(raw: unknown) {
    if (!isObj(raw)) return null;
    const nums = new Map<string, { key: string; v: number }>();
    for (const [k, v] of Object.entries(raw)) {
        const num = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
        if (Number.isFinite(num)) nums.set(norm(k), { key: k, v: num });
    }
    const out: { label: string; value: string }[] = [];
    const used = new Set<string>();
    for (const c of CAMERA) {
        const hit = c.keys.find((k) => nums.has(k));
        if (!hit) continue;
        used.add(hit);
        out.push({ label: c.label, value: c.fmt(nums.get(hit)!.v) });
    }
    for (const [n, { key, v }] of nums) if (!used.has(n)) out.push({ label: pretty(key), value: Number.isInteger(v) ? String(v) : v.toFixed(2) });
    return out.length ? out : null;
}

export function readSetups(players: SetupInput[]) {
    return players
        .map((p) => ({
            ...p,
            car: readLoadout(p.loadout),
            cam: readCamera(p.camera),
            pingMs: typeof p.ping === 'number' && Number.isFinite(p.ping) && p.ping > 0 ? Math.round(p.ping) : null
        }))
        .filter((p) => p.car || p.cam || p.pingMs != null);
}

export type Setup = ReturnType<typeof readSetups>[number];

export function Setups({ setups }: { setups: Setup[] }): React.ReactElement {
    return (
        <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {setups.map((p) => (
                <article key={p.id} className="panel flex flex-col gap-4 p-4">
                    <div className="flex items-center gap-2.5">
                        <span className={cn('h-6 w-[3px] shrink-0 rounded-full', p.team === 0 ? 'bg-blue' : 'bg-orange')} />
                        <Face name={p.name} src={p.img} size={28} />
                        <Link href={`/players/${p.playerId}`} className="truncate font-medium hover:text-[#a99dff]">
                            {p.name}
                        </Link>
                        {p.pingMs != null && (
                            <Pill tone={p.pingMs > 80 ? 'red' : 'neutral'} className="ml-auto">
                                <Wifi className="h-3 w-3" />
                                <span className="num">{p.pingMs} ms</span>
                            </Pill>
                        )}
                    </div>

                    {p.car && (
                        <div className="flex flex-col gap-2">
                            <div className="flex items-center gap-2">
                                <Car className="text-fg-4 h-4 w-4 shrink-0" />
                                <span className="truncate text-[15px] font-semibold">{p.car.car ?? 'Unknown car'}</span>
                                {p.car.hitbox && <Pill className="ml-auto">{p.car.hitbox} hitbox</Pill>}
                            </div>
                            {p.car.items.length > 0 && (
                                <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-[12.5px]">
                                    {p.car.items.map((it) => (
                                        <div key={it.label} className="contents">
                                            <dt className="text-fg-3">{it.label}</dt>
                                            <dd className="text-fg-2 truncate text-right">{it.value}</dd>
                                        </div>
                                    ))}
                                </dl>
                            )}
                        </div>
                    )}

                    {p.cam && (
                        <div className={cn('flex flex-col gap-2', p.car && 'border-line border-t pt-3')}>
                            <div className="text-fg-3 flex items-center gap-2 text-[12.5px]">
                                <Camera className="text-fg-4 h-4 w-4" /> Camera
                            </div>
                            <div className="grid grid-cols-4 gap-x-3 gap-y-2.5">
                                {p.cam.map((c) => (
                                    <div key={c.label} className="flex min-w-0 flex-col">
                                        <span className="text-fg-4 truncate text-[11.5px]">{c.label}</span>
                                        <span className="num text-[14px] font-semibold">{c.value}</span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </article>
            ))}
        </div>
    );
}
