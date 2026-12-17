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
    /** v5+: how the player's steer/throttle replicated (keyboard vs analog). Absent on older analyses. */
    input?: PlayerInput;
}

/**
 * v5+: raw `Vehicle_TA:ReplicatedSteer` / `ReplicatedThrottle` byte changes. A keyboard only
 * ever sends 0 / 128 / 255 ("digital"); a controller sends the whole 0–255 range.
 * `device`: "keyboard" (≤ 5 distinct steer values, ≥ 98 % digital), "analog", or "unknown"
 * (< 100 steer changes).
 */
export interface PlayerInput {
    device: 'keyboard' | 'analog' | 'unknown';
    steer_changes: number;
    steer_distinct: number;
    steer_digital_pct: number;
    throttle_changes: number;
    throttle_distinct: number;
    throttle_digital_pct: number;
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
    /** v3+: frame track for the play-by-play rating (parser/src/plays.rs). */
    track?: Track;
    /** v4+: exact-time car events (parser/src/car_events.rs); not used by the rating yet. */
    car_events?: CarEvents;
    /** v3+: per-goal shot physics (parser/src/goals.rs). */
    goal_detail?: GoalDetail[] | null;
    /** v5+: events read straight from the replay's attribute stream (parser/src/stream.rs); decode with ./events `gameEvents`. */
    game_events?: GameEvents;
    /** v5+: ball state and predictions around every touch (parser/src/touches.rs); decode with ./events `ballTouches`. */
    ball_touches?: BallTouches;
}

/**
 * v3+: ball, cars and threat sampled at `hz` (see parser/src/plays.rs).
 * Flat arrays: `ball` has 6 numbers per sample, each player's `cars`
 * `car_columns.length` (8 on v3, 12 on v4+), `ball` `ball_columns.length` (6 on v3, 9 on v4+), `threat` 2.
 */
export interface Track {
    hz: number;
    car_columns: string[];
    ball_columns: string[];
    t: number[];
    /** Live-play spans [start, end] in replay seconds. */
    live: [number, number][];
    /** x, y, z, vx/10, vy/10, vz/10 per sample, then v4+: spin wx, wy, wz (rad/s × 10). */
    ball: number[];
    /** P(team scores within 5 s) ×1000 for team 0, team 1 per sample; −1 = unavailable. */
    threat: number[];
    players: {
        player_id: RemoteId;
        is_team_0: boolean;
        name: string | null;
        /**
         * x, y, z, vx/10, vy/10, vz/10, boost 0–100, flags (1 present, 2 boosting, 4 wheels on a surface,
         * 8 dodging, v4+: 16 that surface is a wall/ramp/ceiling, 32 jump active, 64 double jump active,
         * 128 powerslide, 256 supersonic (inferred), 512 airborne with a flip in reserve), then v4+:
         * yaw, pitch, roll in degrees (see parser/src/plays.rs `orientation`, decoded by
         * rating/track.ts axesFrom) and `ctl` = dodge direction·81 + (throttle+4)·9 + (steer+4).
         */
        cars: number[];
    }[];
}

/** v3+: per-goal shot physics from parser/src/goals.rs, one per `core.goal_context` goal. */
export interface GoalDetail {
    goal_index: number;
    missing?: boolean;
    strike?: {
        time: number;
        frame: number | null;
        touch_id: number | null;
        /** Ball position at the scoring touch. */
        ball: [number, number, number];
        /** Ball speed just before / just after the strike (uu/s). */
        speed_in: number;
        speed_out: number;
        /** Ball vertical speed just before the strike (− = dropping). */
        vz_in: number;
        /** Degrees between incoming and outgoing ball direction. */
        turn: number;
        /** Launch elevation of the shot in degrees (+ = rising). */
        launch: number;
        /** Seconds since the ball last bounced off the floor, if it did in the 0.7 s before. */
        bounce_before: number | null;
        car: [number, number, number] | null;
        car_speed: number | null;
        /** Ground distance from the strike to the goal centre. */
        dist: number;
    };
    flight?: {
        secs: number;
        apex: number;
        path: number;
        ground_bounces: number;
        first_bounce: number | null;
        wall_bounces: number;
        backboard: number;
        ceiling: number;
        post: boolean;
        bar: boolean;
        /** Fraction of the flight spent rolling on the floor. */
        rolling: number;
        /** Touches by anyone between the strike and the line. */
        touches_after: { player: RemoteId; is_team_0: boolean; dt: number }[];
    };
    line?: {
        time: number;
        /** Where the ball centre crossed the goal line. */
        pos: [number, number, number];
        speed: number;
        vz: number;
        /** Horizontal entry angle (0 = straight in). */
        angle: number;
        crossed: boolean;
    };
    defenders?: {
        player: RemoteId;
        at_strike: [number, number, number];
        at_line: [number, number, number] | null;
        speed: number;
        goal_dist: number;
        in_goal: boolean;
        in_lane: boolean;
        goal_side: boolean;
        closest: number | null;
    }[];
}

/**
 * v4+: exact-time car events from every replay frame (parser/src/car_events.rs).
 * Each list is rows of numbers named by `columns[list]` (see the Rust doc for
 * units: times in replay seconds, speeds in uu/s, angles in degrees, angular
 * velocity in rad/s × 10, dodge dir 1 forward · 2 forward diagonal · 3 side ·
 * 4 back diagonal · 5 back).
 */
export interface CarEvents {
    columns: Record<'jump' | 'double_jump' | 'dodge' | 'landing' | 'touch' | 'camera', string[]>;
    /** Same order as `track.players` / the roster. */
    players: {
        player_id: RemoteId;
        jump: number[][];
        double_jump: number[][];
        dodge: number[][];
        landing: number[][];
        touch: number[][];
    }[];
    /** [player index, t, ball_cam (1/0/−1 unknown), behind_view (1/0/−1)]. */
    camera: number[][];
}

/**
 * v5+: events straight from the replay's attribute stream (parser/src/stream.rs has the full
 * column docs). Each list is rows of numbers named by `columns[list]`; player columns are roster
 * indices (same order as `track.players` / `players_meta`), −1 = unknown. Use ./events
 * `gameEvents()` for typed objects instead of indexing rows.
 */
export interface GameEvents {
    columns: Record<GameEventList, string[]>;
    /** Counter names for `counters[].kind` (snake_case, as in `players_meta[].game_stats`). */
    counter_kinds: string[];
    counters: number[][];
    score: number[][];
    possession: number[][];
    goals: number[][];
    bumps: number[][];
    air_resets: number[][];
    double_jumps: number[][];
    kickoffs: number[][];
    distracted: number[][];
    demos: number[][];
    flip_resets: number[][];
}

export type GameEventList =
    | 'counters'
    | 'score'
    | 'possession'
    | 'goals'
    | 'bumps'
    | 'air_resets'
    | 'double_jumps'
    | 'kickoffs'
    | 'distracted'
    | 'demos'
    | 'flip_resets';

/** v5+: one row per attributed touch (parser/src/touches.rs); use ./events `ballTouches()`. */
export interface BallTouches {
    columns: string[];
    /** Names for the `region` column: unknown, nose, roof, side, underside, back, corner. */
    regions: string[];
    rows: number[][];
}
