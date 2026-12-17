//! Replay → analysis JSON. Compiled to wasm32-unknown-unknown with a tiny C ABI
//! (alloc / analyze / out_ptr / out_len) so Node and browsers can load it with
//! plain `WebAssembly.instantiate`, no wasm-bindgen glue.

use std::collections::HashMap;

use serde_json::{json, Map, Value};
use subtr_actor::{Collector, FrameRateDecorator, ProcessorView, ReplayProcessor, SubtrActorResult, TimeAdvance};

mod car_events;
mod goals;
mod meta;
mod plays;
mod stream;
mod touches;

/// Bump when the output shape or stat definitions change; stored per game so
/// old games can be re-analyzed.
///
/// v2: event-only modules (dodge, beaten_to_ball, player_possession, *_goal)
/// now keep events and get synthesized `player_stats`; more event lists kept;
/// `core.goals_conceded_while_last_defender` fixed; heatmaps survive roster
/// changes; new top-level `players_meta`.
///
/// v3: new top-level `track` (15 Hz ball/car/boost/threat samples for the
/// play-by-play rating, see plays.rs). Every v2 key is unchanged.
///
/// v4: track cars gain yaw/pitch/roll (real orientation from the rigid-body
/// rotation), flag 4 becomes a wheel-contact estimate (surface distance + roof
/// direction + jump state, see plays::wheel_contact) with new flags 16 (on a
/// wall/ramp/ceiling), 32 (jump active), 64 (double jump active) and 128
/// (powerslide), 256 (supersonic, inferred) and 512 (flip in reserve), flag 2
/// (boosting) needs a non-empty tank, a packed `ctl` column carries throttle,
/// steer and dodge direction, and the ball gains spin. New top-level
/// `car_events` (car_events.rs): exact-time jumps, double jumps, dodges (with
/// direction and an angular-velocity window), landings, touches with the car's
/// state, and camera toggles. Every other key is unchanged.
///
/// v5: new top-level `game_events` (stream.rs: the game's own counters with
/// timestamps, MatchScore deltas, possession flips from HitTeamNum, exact goal
/// points, paired car-to-car contacts, AirActivate landings, double-jump
/// impulses, kickoff go/first-touch times, distracted spans, enriched demos,
/// DodgesRefreshed flip resets) and `ball_touches` (touches.rs: ball state
/// before/after every touch, hitbox contact point, ball predictions with and
/// without the touch); `players_meta[].input` (keyboard vs analog). Every v4
/// key is unchanged.
pub const ANALYSIS_VERSION: u32 = 5;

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
    // v2: low-volume event lists (a handful to a few dozen per game).
    ("beaten_to_ball", "events"),
    ("player_possession", "events"),
    ("ceiling_shot", "events"),
    ("double_tap", "events"),
    ("backboard", "events"),
    ("half_volley", "events"),
    ("wall_aerial", "events"),
    ("wavedash", "events"),
    ("half_flip", "events"),
    ("speed_flip", "events"),
    ("dodge_reset", "events"),
    ("ball_carry", "events"),
    ("controlled_play", "events"),
    ("pinch", "events"),
    ("rush", "events"),
    ("territorial_pressure", "events"),
];

/// Goal-tag modules (`aerial_goal`, `flick_goal`, …): events only upstream.
fn is_goal_tag_module(name: &str) -> bool {
    name.ends_with("_goal")
}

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
        let scorers = goal_scorers(mods.get("core"));
        fix_last_defender(mods);
        for (name, m) in mods.iter_mut() {
            if let Some(obj) = m.as_object_mut() {
                synthesize_player_stats(name, obj, &scorers);
                obj.retain(|k, _| {
                    matches!(k.as_str(), "player_stats" | "team_zero" | "team_one" | "stats")
                        || EVENT_KEYS.contains(&(name.as_str(), k.as_str()))
                        || (k == "events" && is_goal_tag_module(name))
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
    let threat = plays::threat_series(&timeline);
    drop(timeline);

    // 3. Positions at 10 fps → heatmaps (live play only).
    let roster = roster(stats.get("replay_meta"));
    let touches: Vec<(usize, String)> = stats
        .pointer("/modules/touch/events")
        .and_then(Value::as_array)
        .map(|es| {
            es.iter()
                .filter_map(|e| Some((e.get("frame")?.as_u64()? as usize, e.get("player").filter(|p| !p.is_null())?.to_string())))
                .collect()
        })
        .unwrap_or_default();
    let (heatmaps, tracker) = heatmaps(&replay, &live_times, &roster, &touches)?;
    let track = plays::track_json(&tracker, &roster, &threat, &live_times);
    let car_events = tracker.events.json(&roster);
    let game_events = tracker.stream.json();
    let ball_touches = tracker.touch_physics.json();

    // 4. Loadouts, camera, ping, party, … from the raw network stream.
    let mut players_meta = meta::players_meta(&replay, &roster, &live_times);
    if let Some(ps) = players_meta.as_array_mut() {
        for (i, p) in ps.iter_mut().enumerate() {
            if let Some(o) = p.as_object_mut() {
                o.insert("input".into(), tracker.stream.input_json(i));
            }
        }
    }
    drop(tracker);

    // 5. Per-goal shot physics (goals.rs); never fails the whole analysis.
    let goal_detail = goals::goal_detail(&replay, stats.get("modules")).unwrap_or(Value::Null);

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
        "players_meta": players_meta,
        "track": track,
        "car_events": car_events,
        "game_events": game_events,
        "ball_touches": ball_touches,
        "goal_detail": goal_detail,
    }))
}

/// (scorer, scoring_team_is_team_0) per goal index, from `core.goal_context`.
fn goal_scorers(core: Option<&Value>) -> Vec<(Value, Option<bool>)> {
    core.and_then(|c| c.get("goal_context"))
        .and_then(Value::as_array)
        .map(|gs| {
            gs.iter()
                .map(|g| (g.get("scorer").cloned().unwrap_or(Value::Null), g.get("scoring_team_is_team_0").and_then(Value::as_bool)))
                .collect()
        })
        .unwrap_or_default()
}

/// subtr-actor 3.1.3 only credits `goals_conceded_while_last_defender` when it
/// sees `TAGame.Team_Soccar_TA:GameScore` change, but that attribute is the
/// series game score (constant within a match), so the stat is always 0.
/// Recompute it from each goal's `defending_team_most_back_player` (the
/// defender deepest toward their own goal at the goal frame), which is what the
/// upstream last-defender check computes.
fn fix_last_defender(mods: &mut Map<String, Value>) {
    let Some(core) = mods.get_mut("core").and_then(Value::as_object_mut) else { return };
    let mut counts: HashMap<String, u64> = HashMap::new();
    for g in core.get("goal_context").and_then(Value::as_array).into_iter().flatten() {
        if let Some(p) = g.get("defending_team_most_back_player").filter(|p| !p.is_null()) {
            *counts.entry(p.to_string()).or_default() += 1;
        }
    }
    for entry in core.get_mut("player_stats").and_then(Value::as_array_mut).into_iter().flatten() {
        let key = entry.get("player_id").map(Value::to_string).unwrap_or_default();
        if let Some(stats) = entry.get_mut("stats").and_then(Value::as_object_mut) {
            if stats.contains_key("goals_conceded_while_last_defender") {
                stats.insert("goals_conceded_while_last_defender".into(), json!(counts.get(&key).copied().unwrap_or(0)));
            }
        }
    }
}

#[derive(Default)]
struct Tally {
    team: Option<bool>,
    stats: Map<String, Value>,
}

impl Tally {
    fn add(&mut self, key: &str, v: f64) {
        let cur = self.stats.get(key).and_then(Value::as_f64).unwrap_or(0.0);
        let next = cur + v;
        self.stats.insert(
            key.into(),
            if next.fract() == 0.0 && next.abs() < 1e15 { json!(next as i64) } else { json!(round(next as f32, 3)) },
        );
    }
}

/// Modules that upstream exports as `{events}` only get per-player (and, where
/// teams are known, per-team) summaries so they look like every other module.
fn synthesize_player_stats(name: &str, m: &mut Map<String, Value>, scorers: &[(Value, Option<bool>)]) {
    if m.contains_key("player_stats") {
        return;
    }
    let Some(events) = m.get("events").and_then(Value::as_array) else { return };
    let mut by: Vec<(String, Value, Tally)> = vec![];
    fn slot<'a>(by: &'a mut Vec<(String, Value, Tally)>, pid: &Value, team: Option<bool>) -> &'a mut Tally {
        let key = pid.to_string();
        let i = match by.iter().position(|(k, _, _)| *k == key) {
            Some(i) => i,
            None => {
                by.push((key, pid.clone(), Tally { team, ..Default::default() }));
                by.len() - 1
            }
        };
        &mut by[i].2
    }
    let f = |e: &Value, k: &str| e.get(k).and_then(Value::as_f64).unwrap_or(0.0);
    let team_of = |e: &Value| e.get("is_team_0").and_then(Value::as_bool);
    match name {
        "dodge" => {
            for e in events {
                let Some(p) = e.get("player") else { continue };
                let t = slot(&mut by, p, team_of(e));
                t.add("count", 1.0);
                let kind = e.pointer("/dodge_physics/mechanic_kind").and_then(Value::as_str).unwrap_or("unclassified");
                t.add(&format!("{kind}_count"), 1.0);
                if e.pointer("/dodge_physics/ground_launch").and_then(Value::as_bool) == Some(true) {
                    t.add("ground_launch_count", 1.0);
                }
            }
        }
        "beaten_to_ball" => {
            for e in events {
                if let Some(p) = e.get("player") {
                    let t = slot(&mut by, p, team_of(e));
                    t.add("beaten_count", 1.0);
                    t.add("margin_seconds_sum", f(e, "margin_seconds"));
                }
                if let Some(w) = e.get("winner").filter(|w| !w.is_null()) {
                    slot(&mut by, w, team_of(e).map(|t| !t)).add("beat_opponent_count", 1.0);
                }
            }
        }
        "player_possession" => {
            for e in events {
                let Some(p) = e.get("player_id") else { continue };
                let t = slot(&mut by, p, team_of(e));
                t.add("count", 1.0);
                for k in ["duration", "close_time", "carry_time", "air_dribble_time", "advance_distance", "retreat_distance"] {
                    t.add(&format!("total_{k}"), f(e, k));
                }
                for k in ["touch_count", "aerial_touch_count", "wall_touch_count", "carry_count", "air_dribble_count"] {
                    t.add(&format!("total_{k}"), f(e, k));
                }
                if e.get("sustained_control").and_then(Value::as_bool) == Some(true) {
                    t.add("sustained_count", 1.0);
                }
            }
        }
        n if is_goal_tag_module(n) => {
            let (mut t0, mut t1) = (0u64, 0u64);
            for e in events {
                let Some((scorer, team)) = e.get("goal_index").and_then(Value::as_u64).and_then(|i| scorers.get(i as usize)) else {
                    continue;
                };
                match team {
                    Some(true) => t0 += 1,
                    Some(false) => t1 += 1,
                    None => {}
                }
                if !scorer.is_null() {
                    slot(&mut by, scorer, *team).add("count", 1.0);
                }
            }
            m.insert("team_zero".into(), json!({ "count": t0 }));
            m.insert("team_one".into(), json!({ "count": t1 }));
        }
        _ => return,
    }
    let entries: Vec<Value> = by
        .into_iter()
        .map(|(_, pid, t)| json!({ "player_id": pid, "is_team_0": t.team, "stats": t.stats }))
        .collect();
    m.insert("player_stats".into(), Value::Array(entries));
}

/// (player_id, is_team_0, name) in replay_meta order (team zero first).
pub type Roster = Vec<(Value, bool, Value)>;

fn roster(meta: Option<&Value>) -> Roster {
    let mut out = vec![];
    for (side, is0) in [("team_zero", true), ("team_one", false)] {
        for p in meta.and_then(|m| m.get(side)).and_then(Value::as_array).into_iter().flatten() {
            out.push((p.get("remote_id").cloned().unwrap_or(Value::Null), is0, p.get("name").cloned().unwrap_or(Value::Null)));
        }
    }
    out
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

/// Samples ball and car positions; keyed by player id so a roster change
/// mid-replay (late joiner, split-screen guest) doesn't abort the analysis,
/// which the fixed-column NDArrayCollector did.
struct PositionSampler {
    live: Vec<(f32, f32)>,
    ball: Vec<u32>,
    players: HashMap<String, (Value, Vec<u32>)>,
}

impl Collector for PositionSampler {
    fn process_frame(
        &mut self,
        processor: &dyn ProcessorView,
        _frame: &boxcars::Frame,
        _frame_number: usize,
        current_time: f32,
    ) -> SubtrActorResult<TimeAdvance> {
        if !in_spans(&self.live, current_time) {
            return Ok(TimeAdvance::NextFrame);
        }
        if let Ok(rb) = processor.get_normalized_ball_rigid_body() {
            self.ball[cell(rb.location.x, rb.location.y)] += 1;
        }
        let ids: Vec<_> = processor.iter_player_ids_in_order().cloned().collect();
        for id in ids {
            let Ok(rb) = processor.get_normalized_player_rigid_body(&id) else { continue };
            let (x, y) = (rb.location.x, rb.location.y);
            if x == 0.0 && y == 0.0 {
                continue; // no data (demolished / not spawned)
            }
            let pid = serde_json::to_value(&id).unwrap_or(Value::Null);
            let g = self
                .players
                .entry(pid.to_string())
                .or_insert_with(|| (pid, vec![0u32; GRID_X * GRID_Y]));
            g.1[cell(x, y)] += 1;
        }
        Ok(TimeAdvance::NextFrame)
    }
}

/// Time-at-position grids (tenths of a second per cell) for each player and the ball.
/// Grids are in world orientation (blue defends −y).
/// Runs in the same processor pass as the play-by-play tracker (plays.rs).
fn heatmaps(replay: &boxcars::Replay, live: &[(f32, f32)], roster: &[(Value, bool, Value)], touches: &[(usize, String)]) -> Result<(Value, plays::Tracker), String> {
    let mut sampler = PositionSampler { live: live.to_vec(), ball: vec![0u32; GRID_X * GRID_Y], players: HashMap::new() };
    let mut tracker = plays::Tracker::new(replay, subtr_actor::ArenaGeometry::from_headers(&replay.properties), roster, touches.to_vec());
    {
        let mut decorated = FrameRateDecorator::new_from_fps(10.0, &mut sampler);
        let mut both = plays::Both::new(&mut decorated, &mut tracker);
        let mut processor = ReplayProcessor::new(replay).map_err(|e| format!("processor: {}", e.variant))?;
        processor.process(&mut both).map_err(|e| format!("frames: {}", e.variant))?;
    }
    let mut players: Vec<Value> = vec![];
    for (pid, _, name) in roster {
        let grid = sampler.players.remove(&pid.to_string()).map(|(_, g)| g).unwrap_or_else(|| vec![0u32; GRID_X * GRID_Y]);
        players.push(json!({ "player_id": pid, "name": name, "grid": grid }));
    }
    Ok((json!({ "fps": 10, "cols": GRID_X, "rows": GRID_Y, "extent": [FIELD_X, FIELD_Y], "ball": sampler.ball, "players": players }), tracker))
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
