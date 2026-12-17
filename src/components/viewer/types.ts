import type { MomentType } from './links';

/** One clickable moment. `time` is on the GameEvent clock; `player` is a GamePlayer id. */
export type Moment = {
    id: string;
    type: MomentType;
    time: number;
    player: string | null;
    /** The other GamePlayer involved: assister, receiver, victim, orange side of a 50/50. */
    target: string | null;
    team: number;
    actor: string;
    other: string | null;
    detail: string | null;
    /** Type-specific number; for goals and hard hits, ball speed in uu/s. */
    value: number | null;
    /** Event tags, e.g. style:one_timer, clutch:gwg (goals only). */
    tags?: string[];
    /** The scoreboard clock at the moment: "3:12" in regulation, "OT +0:32" after. */
    clock?: string;
};

export type CamMode = 'player' | 'ball' | 'car' | 'broadcast' | 'topdown' | 'free';

export type WatchInitial = {
    t?: number;
    clip: [number, number] | null;
    player?: string;
    moments?: MomentType;
    cam?: CamMode;
    /**
     * Play the `moments` back to back as a montage. On for chapter links unless
     * they pin a time or turn the clip off (the full page's "whole game" view).
     */
    montage?: boolean;
};

/** A player's in-game camera, as recorded in the replay. */
export type ViewerCamera = {
    fov: number;
    height: number;
    pitch: number;
    distance: number;
    stiffness: number;
    swivel: number;
    transition: number | null;
    ballCamPct: number | null;
};

/** Everything the viewer knows about a GamePlayer beyond the replay itself. */
export type RosterPlayer = {
    id: string;
    name: string;
    team: number;
    /** Car body name from the loadout, e.g. "Fennec". */
    car: string | null;
    /** Team paint as 0xRRGGBB, when the replay recorded it. */
    primary: number | null;
    accent: number | null;
    camera: ViewerCamera | null;
    goalExplosion: string | null;
    /** Boost (rocket trail) item and its paint name, e.g. "Titanium White". */
    boost: string | null;
    boostPaint: string | null;
    /** Supersonic trail item and its paint name. */
    trail: string | null;
    trailPaint: string | null;
    title: string | null;
};

export type GameInfo = {
    blueScore: number;
    orangeScore: number;
    overtime: boolean;
    mapName: string | null;
};

/**
 * A cross-game highlight reel (/reel) driving the viewer one clip at a time.
 * The viewer plays `clip` and moves within the game when `index` changes; the
 * reel remounts it (keyed by game) to change games. Read through a ref, so a
 * fresh object every render is fine.
 */
export type ReelControl = {
    index: number;
    count: number;
    /** [start, end] on the GameEvent clock. */
    clip: [number, number];
    /** The moment the clip is about. */
    t: number;
    /** GamePlayer to follow; else whoever made the moment, else broadcast. */
    player: string | null;
    /** The overlay title: "Clip 3 of 12" over "Alice · goal · Mar 3". */
    kicker: string;
    line: string | null;
    team: number | null;
    /** Tooltip per clip on the segmented timeline. */
    titles: string[];
    /** Off: loop the clip instead of moving on. */
    autoplay: boolean;
    /** Go to reel clip i (the reel decides whether that's another game). */
    go: (i: number) => void;
    /** The replay is loaded and playing. */
    onReady?: () => void;
    /** The replay couldn't be loaded. */
    onError?: () => void;
};
