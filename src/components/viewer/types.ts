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
