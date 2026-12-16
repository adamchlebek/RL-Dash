/**
 * Shape of parser/dist/rlparse.wasm output (see parser/src/lib.rs). Module
 * contents come straight from subtr-actor, so they're typed loosely.
 */

/** e.g. { Steam: "7656…" }, { Epic: "abc…" }, { PlayStation: { … } } */
export type RemoteId = Record<string, unknown>;

export type Stats = Record<string, number | boolean | string | null | object>;

export interface PlayerStatsEntry {
    player_id: RemoteId;
    /** Present on stats synthesized by rlparse (v2+) for event-only modules. */
    is_team_0?: boolean | null;
    stats: Stats;
}

export interface AnalysisModule {
    player_stats?: PlayerStatsEntry[];
    team_zero?: Stats;
    team_one?: Stats;
    stats?: Stats;
    events?: Record<string, unknown>[];
    [key: string]: unknown;
}

export interface MetaPlayer {
    name: string;
    remote_id: RemoteId;
    car_body_id?: number;
    car_hitbox_family?: string;
    camera_settings?: Record<string, number>;
    stats?: Record<string, unknown>;
}

export interface Grid {
    player_id?: RemoteId;
    name?: string;
    grid: number[];
}

/** A loadout item: product id (0 = none equipped) plus any product attributes. */
export interface LoadoutItem {
    id: number;
    /** Painted colour: id indexes PAINTS in ./products ("Titanium White" = 12). */
    paint?: { id: number; name: string | null };
    /** User-picked colour (banners etc.), "#aarrggbb". */
    color?: string;
    special_edition?: number;
    team_edition?: number;
    certified?: { stat: number; value: number };
    title?: string;
    [attribute: string]: unknown;
}

export type LoadoutSlot =
    | 'body'
    | 'decal'
    | 'wheels'
    | 'boost'
    | 'antenna'
    | 'topper'
    | 'engine_audio'
    | 'trail'
    | 'goal_explosion'
    | 'banner'
    | 'anthem';

export interface PlayerMeta {
    player_id: RemoteId;
    name: string | null;
    is_team_0: boolean;
    /** "Steam" | "Epic" | "PlayStation" | "Xbox" | "Switch" | "SplitScreen" | "Bot" | "Unknown" */
    platform: string | null;
    is_bot: boolean;
    /** Equipped title's text key, e.g. "S24_MVP_TRACKER" (not a display string). */
    title: string | null;
    /** Raw TAGame.PRI_TA:Title int (not a stable global id). The title text key is in loadout.other_attributes["21"].title. */
    title_id: number | null;
    club_id: number | null;
    /** Who led this player's party; players sharing a leader queued together. */
    party_leader: RemoteId | null;
    party_size: number | null;
    steering_sensitivity: number | null;
    time_played: number | null;
    /** Time-weighted over the replay; replicated as ms/4, so 4 ms resolution. */
    ping: { avg_ms: number; max_ms: number; min_ms: number } | null;
    camera: {
        fov: number;
        height: number;
        pitch: number;
        distance: number;
        stiffness: number;
        swivel_speed: number;
        transition_speed: number | null;
        /** % of live play spent in ball cam. */
        ball_cam_pct: number | null;
        ball_cam_toggles: number | null;
        behind_view: boolean | null;
        accel_rate: number | null;
        decel_rate: number | null;
        free_look_speed: number | null;
    } | null;
    loadout: {
        version: number;
        items: Partial<Record<LoadoutSlot, LoadoutItem>>;
        /** Attributes on other equip slots, keyed by slot index (e.g. "20" title colour, "21" title key). */
        other_attributes: Record<string, Record<string, unknown>>;
    } | null;
    /** Car colours: palette indices + paint-finish product ids. */
    team_paint: {
        team: number;
        primary_color: number;
        accent_color: number;
        primary_finish: number;
        accent_finish: number;
    } | null;
    /**
     * The game's own scoreboard counters (TAGame.PRI_TA:Match*, BallTouches, BoostPickups, Dodges, …).
     * Only in newer replays (seen from build 261031); null otherwise.
     */
    game_stats: Record<string, number> | null;
}

export interface Analysis {
    version: number;
    parser: string;
    header: Record<string, unknown>;
    replay_meta: { team_zero: MetaPlayer[]; team_one: MetaPlayer[] };
    modules: Record<string, AnalysisModule>;
    activity: {
        live_play_seconds?: number;
        players?: { player_id: RemoteId; active_seconds: number }[];
    } | null;
    xg: {
        players: { player_id: RemoteId; is_team_0: boolean; stats: Stats | null }[];
        teams: { is_team_0: boolean; stats: Stats | null }[];
    };
    momentum: {
        columns: string[];
        teams: { is_team_0: boolean; points: [number, number | null, number | null][] }[];
    };
    heatmaps: {
        fps: number;
        cols: number;
        rows: number;
        extent: [number, number];
        ball: number[];
        players: Grid[];
    };
    /** v2+: one entry per replay_meta player, team zero first. */
    players_meta?: PlayerMeta[];
}
