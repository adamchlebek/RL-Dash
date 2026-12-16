/**
 * Shape of parser/dist/rlparse.wasm output (see parser/src/lib.rs). Module
 * contents come straight from subtr-actor, so they're typed loosely.
 */

/** e.g. { Steam: "7656…" }, { Epic: "abc…" }, { PlayStation: { … } } */
export type RemoteId = Record<string, unknown>;

export type Stats = Record<string, number | boolean | string | null | object>;

export interface PlayerStatsEntry {
    player_id: RemoteId;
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

export interface Analysis {
    version: number;
    parser: string;
    header: Record<string, unknown>;
    replay_meta: { team_zero: MetaPlayer[]; team_one: MetaPlayer[] };
    modules: Record<string, AnalysisModule>;
    activity: { live_play_seconds?: number; players?: { player_id: RemoteId; active_seconds: number }[] } | null;
    xg: {
        players: { player_id: RemoteId; is_team_0: boolean; stats: Stats | null }[];
        teams: { is_team_0: boolean; stats: Stats | null }[];
    };
    momentum: { columns: string[]; teams: { is_team_0: boolean; points: [number, number | null, number | null][] }[] };
    heatmaps: { fps: number; cols: number; rows: number; extent: [number, number]; ball: number[]; players: Grid[] };
}
