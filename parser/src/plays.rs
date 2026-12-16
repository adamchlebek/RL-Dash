//! Frame-level track for play-by-play analysis (output key `track`, v3+).
//!
//! The rating's play-by-play moments (turnovers, double commits, out of the
//! play, rotation errors, …) are detected in TypeScript (`src/lib/rating/`)
//! from this compact track, so detection can be re-tuned by re-ingesting the
//! stored analysis instead of re-parsing every replay.
//!
//! Per sample (TRACK_HZ, live play and stoppages alike):
//!  - `t`      replay seconds (same clock as every event time)
//!  - `ball`   x, y, z (uu), vx, vy, vz (uu/s ÷ 10), flattened
//!  - `cars`   per roster player: x, y, z, vx/10, vy/10, vz/10, boost 0–100, flags
//!             (flags: 1 = car present, 2 = boosting, 4 = on the ground/wall,
//!             8 = dodge active); an absent car (demolished / not spawned) is
//!             all zeros
//!  - `live`   live-play spans [start, end] (kickoff countdowns, goal
//!             replays and other stoppages excluded)
//!  - `threat` subtr-actor's trained threat model V (P(team scores within
//!             5 s), ×1000) for team 0 and team 1, −1 where unavailable (the
//!             model is 2v2-only; 3v3 games get −1 throughout)
//!
//! World orientation: blue (team 0) defends −y.

use std::collections::HashMap;

use serde_json::{json, Value};
use subtr_actor::{Collector, PlayerId, ProcessorView, SubtrActorResult, TimeAdvance};

pub const TRACK_HZ: f32 = 15.0;

pub struct Tracker {
    step: f32,
    next: f32,
    pub t: Vec<f32>,
    pub ball: Vec<i32>,
    /// Keyed by the player id's JSON string.
    pub cars: HashMap<String, Vec<i32>>,
    order: Vec<String>,
    /// Demolished players: (demo time, position frozen at the first sample after it).
    /// The replay keeps a wrecked car's last rigid body until it respawns, so
    /// without this a demoed player would look parked where they died.
    demoed: HashMap<String, (f32, Option<(i32, i32)>)>,
}

impl Tracker {
    pub fn new() -> Self {
        Self { step: 1.0 / TRACK_HZ, next: f32::MIN, t: vec![], ball: vec![], cars: HashMap::new(), order: vec![], demoed: HashMap::new() }
    }

    fn sample(&mut self, processor: &dyn ProcessorView, current_time: f32) {
        let n = self.t.len();
        self.t.push(current_time);
        match processor.get_normalized_ball_rigid_body() {
            Ok(rb) => {
                let v = rb.linear_velocity.unwrap_or(boxcars::Vector3f { x: 0.0, y: 0.0, z: 0.0 });
                self.ball.extend_from_slice(&[
                    rb.location.x.round() as i32,
                    rb.location.y.round() as i32,
                    rb.location.z.round() as i32,
                    (v.x / 10.0).round() as i32,
                    (v.y / 10.0).round() as i32,
                    (v.z / 10.0).round() as i32,
                ]);
            }
            Err(_) => self.ball.extend_from_slice(&[0, 0, 0, 0, 0, 0]),
        }
        let ids: Vec<PlayerId> = processor.iter_player_ids_in_order().cloned().collect();
        for id in ids {
            let key = serde_json::to_value(&id).map(|v| v.to_string()).unwrap_or_default();
            let row = self.cars.entry(key.clone()).or_insert_with(|| {
                self.order.push(key.clone());
                vec![0; n * 8]
            });
            // Pad rows of players who joined late.
            if row.len() < n * 8 {
                row.resize(n * 8, 0);
            }
            let mut cols = [0i32; 8];
            if let Ok(rb) = processor.get_normalized_player_rigid_body(&id) {
                let (x, y, z) = (rb.location.x, rb.location.y, rb.location.z);
                let here = (x.round() as i32, y.round() as i32);
                let wrecked = match self.demoed.get_mut(&key) {
                    Some((at, frozen)) => {
                        let still = match frozen {
                            None => {
                                *frozen = Some(here);
                                true
                            }
                            Some(f) => (f.0 - here.0).abs() <= 2 && (f.1 - here.1).abs() <= 2,
                        };
                        still && current_time - *at < 6.0
                    }
                    None => false,
                };
                if !wrecked {
                    self.demoed.remove(&key);
                }
                if !wrecked && !(x == 0.0 && y == 0.0) {
                    let v = rb.linear_velocity.unwrap_or(boxcars::Vector3f { x: 0.0, y: 0.0, z: 0.0 });
                    let boost = processor.get_player_boost_percentage(&id).unwrap_or(0.0);
                    let mut flags = 1;
                    if processor.get_boost_active(&id).map(|b| b % 2 == 1).unwrap_or(false) {
                        flags |= 2;
                    }
                    // On a surface: near the floor, or hugging a wall / the ceiling with little vertical speed.
                    let grounded = z < 30.0 || ((x.abs() > 4000.0 || y.abs() > 5020.0 || z > 1960.0) && v.z.abs() < 400.0);
                    if grounded {
                        flags |= 4;
                    }
                    if processor.get_dodge_active(&id).map(|d| d % 2 == 1).unwrap_or(false) {
                        flags |= 8;
                    }
                    cols = [
                        x.round() as i32,
                        y.round() as i32,
                        z.round() as i32,
                        (v.x / 10.0).round() as i32,
                        (v.y / 10.0).round() as i32,
                        (v.z / 10.0).round() as i32,
                        boost.round().clamp(0.0, 100.0) as i32,
                        flags,
                    ];
                }
            }
            row.extend_from_slice(&cols);
        }
        // Players missing this frame (left / not yet replicated): zeros.
        for row in self.cars.values_mut() {
            if row.len() < (n + 1) * 8 {
                row.resize((n + 1) * 8, 0);
            }
        }
    }
}

impl Collector for Tracker {
    fn process_frame(
        &mut self,
        processor: &dyn ProcessorView,
        _frame: &boxcars::Frame,
        _frame_number: usize,
        current_time: f32,
    ) -> SubtrActorResult<TimeAdvance> {
        for d in processor.current_frame_demolish_events() {
            let key = serde_json::to_value(&d.victim).map(|v| v.to_string()).unwrap_or_default();
            self.demoed.insert(key, (d.time, None));
        }
        if current_time + 1e-4 >= self.next {
            self.sample(processor, current_time);
            self.next = if self.next == f32::MIN { current_time + self.step } else { (self.next + self.step).max(current_time + self.step * 0.5) };
        }
        Ok(TimeAdvance::NextFrame)
    }
}

/// Runs two collectors over one processor pass, each at its own pace.
pub struct Both<'a, A: Collector, B: Collector> {
    pub a: &'a mut A,
    pub b: &'a mut B,
    next_a: f32,
    next_b: f32,
}

impl<'a, A: Collector, B: Collector> Both<'a, A, B> {
    pub fn new(a: &'a mut A, b: &'a mut B) -> Self {
        Self { a, b, next_a: f32::MIN, next_b: f32::MIN }
    }
}

fn next_of(adv: TimeAdvance) -> f32 {
    match adv {
        TimeAdvance::NextFrame => f32::MIN,
        TimeAdvance::Time(t) => t,
    }
}

impl<A: Collector, B: Collector> Collector for Both<'_, A, B> {
    fn process_frame(
        &mut self,
        processor: &dyn ProcessorView,
        frame: &boxcars::Frame,
        frame_number: usize,
        current_time: f32,
    ) -> SubtrActorResult<TimeAdvance> {
        if current_time >= self.next_a {
            self.next_a = next_of(self.a.process_frame(processor, frame, frame_number, current_time)?);
        }
        if current_time >= self.next_b {
            self.next_b = next_of(self.b.process_frame(processor, frame, frame_number, current_time)?);
        }
        Ok(TimeAdvance::NextFrame)
    }

    fn finish_replay(&mut self, processor: &dyn ProcessorView) -> SubtrActorResult<()> {
        self.a.finish_replay(processor)?;
        self.b.finish_replay(processor)
    }
}

/// Per-team threat V by timeline frame → (times, v0, v1) at full resolution.
pub fn threat_series(timeline: &Value) -> Vec<(f32, [f32; 2])> {
    let times: Vec<f32> = timeline
        .get("frames")
        .and_then(Value::as_array)
        .map(|fs| fs.iter().map(|f| f.get("time").and_then(Value::as_f64).unwrap_or(0.0) as f32).collect())
        .unwrap_or_default();
    let mut by_frame: std::collections::BTreeMap<usize, [f32; 2]> = Default::default();
    if let Some(ts) = timeline.pointer("/expected_goals_tracks/teams").and_then(Value::as_array) {
        for team in ts {
            let idx = if team.get("is_team_0").and_then(Value::as_bool) == Some(true) { 0 } else { 1 };
            for p in team.get("points").and_then(Value::as_array).into_iter().flatten() {
                let Some(frame) = p.get("frame").and_then(Value::as_u64) else { continue };
                let Some(v) = p.pointer("/stats/current_threat").and_then(Value::as_f64) else { continue };
                by_frame.entry(frame as usize).or_insert([-1.0, -1.0])[idx] = v as f32;
            }
        }
    }
    by_frame.into_iter().filter_map(|(f, v)| times.get(f).map(|t| (*t, v))).collect()
}

/// The `track` output: roster-ordered car columns plus ball and threat.
pub fn track_json(tr: &Tracker, roster: &[(Value, bool, Value)], threat: &[(f32, [f32; 2])], live: &[(f32, f32)]) -> Value {
    let n = tr.t.len();
    // Threat at each sample: nearest series point within 0.1 s (series is per frame).
    let mut th = Vec::with_capacity(n * 2);
    let mut j = 0usize;
    for &t in &tr.t {
        while j + 1 < threat.len() && threat[j + 1].0 <= t {
            j += 1;
        }
        let pick = [threat.get(j), threat.get(j + 1)]
            .into_iter()
            .flatten()
            .filter(|(pt, _)| (pt - t).abs() <= 0.1)
            .min_by(|a, b| (a.0 - t).abs().total_cmp(&(b.0 - t).abs()));
        match pick {
            Some((_, v)) => {
                for x in v {
                    th.push(if *x < 0.0 { -1 } else { (x * 1000.0).round() as i32 });
                }
            }
            None => th.extend_from_slice(&[-1, -1]),
        }
    }
    let players: Vec<Value> = roster
        .iter()
        .map(|(pid, is0, name)| {
            let mut cars = tr.cars.get(&pid.to_string()).cloned().unwrap_or_default();
            cars.resize(n * 8, 0);
            json!({ "player_id": pid, "is_team_0": is0, "name": name, "cars": cars })
        })
        .collect();
    let t: Vec<Value> = tr.t.iter().map(|t| json!((t * 100.0).round() / 100.0)).collect();
    json!({
        "hz": TRACK_HZ,
        "car_columns": ["x", "y", "z", "vx10", "vy10", "vz10", "boost", "flags"],
        "ball_columns": ["x", "y", "z", "vx10", "vy10", "vz10"],
        "t": t,
        "live": live.iter().map(|(a, b)| json!([(a * 100.0).round() / 100.0, (b * 100.0).round() / 100.0])).collect::<Vec<_>>(),
        "ball": tr.ball,
        "threat": th,
        "players": players,
    })
}
