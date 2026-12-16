//! Replay → analysis JSON. Compiled to wasm32-unknown-unknown with a tiny C ABI
//! (alloc / analyze / out_ptr / out_len) so Node and browsers can load it with
//! plain `WebAssembly.instantiate`, no wasm-bindgen glue.

use serde_json::{json, Map, Value};
use subtr_actor::{FrameRateDecorator, NDArrayCollector, ReplayProcessor};

/// Bump when the output shape or stat definitions change; stored per game so
/// old games can be re-analyzed.
pub const ANALYSIS_VERSION: u32 = 1;

/// Heatmap grid: x across the field (±4096), y along it (±5120 + goals).
pub const GRID_X: usize = 24;
pub const GRID_Y: usize = 32;
const FIELD_X: f32 = 4096.0;
const FIELD_Y: f32 = 5120.0 + 880.0;

/// Modules whose event lists we keep (everything else keeps summaries only).
const EVENT_KEYS: &[(&str, &str)] = &[
    ("core", "goal_context"),
    ("core", "timeline"),
    ("demo", "demolitions"),
    ("boost", "pickup_events"),
    ("touch", "events"),
    ("pass", "events"),
    ("fifty_fifty", "events"),
    ("kickoff", "events"),
    ("flick", "events"),
    ("flip_reset", "events"),
    ("air_dribble", "events"),
    ("bump", "events"),
    ("whiff", "events"),
    ("center", "events"),
    ("one_timer", "events"),
    ("wall_aerial_shot", "events"),
];

fn err<E: std::fmt::Debug>(stage: &str) -> impl Fn(E) -> String + '_ {
    move |e| format!("{stage}: {e:?}")
}

pub fn analyze(data: &[u8]) -> Result<Value, String> {
    let replay = boxcars::ParserBuilder::new(data)
        .must_parse_network_data()
        .parse()
        .map_err(|e| format!("parse: {e}"))?;

    // 1. Summaries + selected events from every built-in stats module.
    let stats = subtr_actor::StatsCollector::new()
        .get_stats(&replay)
        .map_err(|e| format!("stats: {}", e.variant))?;
    let mut stats = serde_json::to_value(&stats).map_err(err("stats json"))?;
    if let Some(mods) = stats.get_mut("modules").and_then(Value::as_object_mut) {
        for (name, m) in mods.iter_mut() {
            if let Some(obj) = m.as_object_mut() {
                obj.retain(|k, _| {
                    matches!(k.as_str(), "player_stats" | "team_zero" | "team_one" | "stats")
                        || EVENT_KEYS.contains(&(name.as_str(), k.as_str()))
                });
            }
        }
    }

    // 2. Expected goals + live-play timeline.
    let timeline = subtr_actor::StatsTimelineEventCollector::new()
        .with_expected_goals()
        .get_replay_stats_timeline_scaffold(&replay)
        .map_err(|e| format!("timeline: {}", e.variant))?;
    let timeline = serde_json::to_value(&timeline).map_err(err("timeline json"))?;
    let (live_times, momentum) = summarize_timeline(&timeline);
    let xg = summarize_xg(&timeline);
    let activity = timeline.get("activity_summary").cloned().unwrap_or(Value::Null);
    drop(timeline);

    // 3. Positions at 10 fps → heatmaps (live play only).
    let heatmaps = heatmaps(&replay, &live_times)?;

    Ok(json!({
        "version": ANALYSIS_VERSION,
        "parser": format!("subtr-actor 3.1.3 / boxcars 0.13.1 / rlparse {}", env!("CARGO_PKG_VERSION")),
        "header": header(&replay),
        "replay_meta": stats.get("replay_meta").cloned().unwrap_or(Value::Null),
        "modules": stats.get("modules").cloned().unwrap_or(Value::Null),
        "activity": activity,
        "xg": xg,
        "momentum": momentum,
        "heatmaps": heatmaps,
    }))
}

/// Header properties as plain JSON (Id, MatchType, TeamSize, Date, MapName, PlayerStats, Goals, …).
fn header(replay: &boxcars::Replay) -> Value {
    let mut out = Map::new();
    for (k, v) in &replay.properties {
        if let Ok(v) = serde_json::to_value(v) {
            out.insert(k.clone(), v);
        }
    }
    out.insert("NetVersion".into(), json!(replay.net_version));
    out.insert("MajorVersion".into(), json!(replay.major_version));
    out.insert("MinorVersion".into(), json!(replay.minor_version));
    Value::Object(out)
}

/// Live-play time spans and a ~2 Hz team threat curve for momentum graphs.
fn summarize_timeline(t: &Value) -> (Vec<(f32, f32)>, Value) {
    let frames = t.get("frames").and_then(Value::as_array).cloned().unwrap_or_default();
    let mut spans: Vec<(f32, f32)> = vec![];
    let mut open: Option<f32> = None;
    let mut times = vec![];
    for f in &frames {
        let time = f.get("time").and_then(Value::as_f64).unwrap_or(0.0) as f32;
        let live = f.get("is_live_play").and_then(Value::as_bool).unwrap_or(false);
        times.push(time);
        match (live, open) {
            (true, None) => open = Some(time),
            (false, Some(s)) => {
                spans.push((s, time));
                open = None;
            }
            _ => {}
        }
    }
    if let (Some(s), Some(e)) = (open, times.last()) {
        spans.push((s, *e));
    }

    let mut teams = vec![];
    if let Some(ts) = t.pointer("/expected_goals_tracks/teams").and_then(Value::as_array) {
        for team in ts {
            let pts = team.get("points").and_then(Value::as_array).cloned().unwrap_or_default();
            let mut series = vec![];
            let mut last_t = f32::MIN;
            for p in &pts {
                let frame = p.get("frame").and_then(Value::as_u64).unwrap_or(0) as usize;
                let time = *times.get(frame).unwrap_or(&0.0);
                if time - last_t < 0.5 {
                    continue;
                }
                last_t = time;
                let s = p.get("stats").cloned().unwrap_or(Value::Null);
                series.push(json!([
                    round(time, 2),
                    s.get("current_threat").and_then(Value::as_f64).map(|v| round(v as f32, 4)),
                    s.get("xg").and_then(Value::as_f64).map(|v| round(v as f32, 3)),
                ]));
            }
            teams.push(json!({ "is_team_0": team.get("is_team_0"), "points": series }));
        }
    }
    (spans, json!({ "columns": ["time", "threat", "xg"], "teams": teams }))
}

/// Final cumulative xG numbers per player and team.
fn summarize_xg(t: &Value) -> Value {
    let last = |track: &Value| {
        track.get("points").and_then(Value::as_array).and_then(|p| p.last()).and_then(|p| p.get("stats")).cloned()
    };
    let players: Vec<Value> = t
        .pointer("/expected_goals_tracks/players")
        .and_then(Value::as_array)
        .map(|ps| {
            ps.iter()
                .map(|p| json!({ "player_id": p.get("player_id"), "is_team_0": p.get("is_team_0"), "stats": last(p) }))
                .collect()
        })
        .unwrap_or_default();
    let teams: Vec<Value> = t
        .pointer("/expected_goals_tracks/teams")
        .and_then(Value::as_array)
        .map(|ts| ts.iter().map(|tm| json!({ "is_team_0": tm.get("is_team_0"), "stats": last(tm) })).collect())
        .unwrap_or_default();
    json!({ "players": players, "teams": teams })
}

fn round(v: f32, d: i32) -> f32 {
    let m = 10f32.powi(d);
    (v * m).round() / m
}

fn in_spans(spans: &[(f32, f32)], t: f32) -> bool {
    spans.iter().any(|(s, e)| t >= *s && t <= *e)
}

fn cell(x: f32, y: f32) -> usize {
    let cx = (((x + FIELD_X) / (2.0 * FIELD_X)) * GRID_X as f32).floor().clamp(0.0, GRID_X as f32 - 1.0) as usize;
    let cy = (((y + FIELD_Y) / (2.0 * FIELD_Y)) * GRID_Y as f32).floor().clamp(0.0, GRID_Y as f32 - 1.0) as usize;
    cy * GRID_X + cx
}

/// Time-at-position grids (tenths of a second per cell) for each player and the ball.
/// Grids are in world orientation (blue defends −y).
fn heatmaps(replay: &boxcars::Replay, live: &[(f32, f32)]) -> Result<Value, String> {
    let mut collector = NDArrayCollector::<f32>::from_strings(
        &["CurrentTime", "BallRigidBodyNoVelocities"],
        &["PlayerRigidBodyNoVelocities"],
    )
    .map_err(|e| format!("ndarray: {}", e.variant))?;
    {
        let mut decorated = FrameRateDecorator::new_from_fps(10.0, &mut collector);
        let mut processor = ReplayProcessor::new(replay).map_err(|e| format!("processor: {}", e.variant))?;
        processor.process(&mut decorated).map_err(|e| format!("frames: {}", e.variant))?;
    }
    let (meta, arr) = collector.get_meta_and_ndarray().map_err(|e| format!("ndarray: {}", e.variant))?;
    let meta = serde_json::to_value(&meta).map_err(err("meta json"))?;
    let globals = meta.pointer("/column_headers/global_headers").and_then(Value::as_array).map(|a| a.len()).unwrap_or(0);
    let per_player = meta.pointer("/column_headers/player_headers").and_then(Value::as_array).map(|a| a.len()).unwrap_or(0);
    let players: Vec<Value> = ["team_zero", "team_one"]
        .iter()
        .flat_map(|t| meta.pointer(&format!("/replay_meta/{t}")).and_then(Value::as_array).cloned().unwrap_or_default())
        .collect();

    let cells = GRID_X * GRID_Y;
    let mut ball = vec![0u32; cells];
    let mut grids = vec![vec![0u32; cells]; players.len()];
    for row in arr.outer_iter() {
        let t = row[0];
        if !in_spans(live, t) {
            continue;
        }
        ball[cell(row[1], row[2])] += 1;
        for (i, g) in grids.iter_mut().enumerate() {
            let base = globals + i * per_player;
            if base + 1 >= row.len() {
                break;
            }
            let (x, y) = (row[base], row[base + 1]);
            if x == 0.0 && y == 0.0 {
                continue; // no data (demolished / not spawned)
            }
            g[cell(x, y)] += 1;
        }
    }
    let players: Vec<Value> = players
        .iter()
        .zip(grids)
        .map(|(p, g)| json!({ "player_id": p.get("remote_id"), "name": p.get("name"), "grid": g }))
        .collect();
    Ok(json!({ "fps": 10, "cols": GRID_X, "rows": GRID_Y, "extent": [FIELD_X, FIELD_Y], "ball": ball, "players": players }))
}

// ---- C ABI for WebAssembly ------------------------------------------------

static mut OUT: Vec<u8> = Vec::new();

#[no_mangle]
pub extern "C" fn alloc(n: usize) -> *mut u8 {
    let mut v = Vec::<u8>::with_capacity(n);
    let p = v.as_mut_ptr();
    std::mem::forget(v);
    p
}

#[no_mangle]
pub extern "C" fn out_ptr() -> *const u8 {
    unsafe { (*std::ptr::addr_of!(OUT)).as_ptr() }
}

#[no_mangle]
pub extern "C" fn out_len() -> usize {
    unsafe { (*std::ptr::addr_of!(OUT)).len() }
}

/// Analyze `len` bytes at `ptr` (allocated with `alloc`; ownership is taken).
/// Returns 0 on success (OUT = analysis JSON) or 1 on failure (OUT = {"error"}).
#[no_mangle]
pub extern "C" fn analyze_replay(ptr: *mut u8, len: usize) -> i32 {
    let data = unsafe { Vec::from_raw_parts(ptr, len, len) };
    let (code, v) = match analyze(&data) {
        Ok(v) => (0, v),
        Err(e) => (1, json!({ "error": e })),
    };
    drop(data);
    unsafe { OUT = serde_json::to_vec(&v).unwrap_or_default() };
    code
}
