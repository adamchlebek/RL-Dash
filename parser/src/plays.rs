//! Frame-level track for play-by-play analysis (output key `track`, v3+).
//!
//! The rating's play-by-play moments (turnovers, double commits, out of the
//! play, rotation errors, …) are detected in TypeScript (`src/lib/rating/`)
//! from this compact track, so detection can be re-tuned by re-ingesting the
//! stored analysis instead of re-parsing every replay.
//!
//! Per sample (TRACK_HZ, live play and stoppages alike):
//!  - `t`      replay seconds (same clock as every event time)
//!  - `ball`   x, y, z (uu), vx, vy, vz (uu/s ÷ 10), then (v4+) spin wx, wy,
//!             wz (rad/s × 10), flattened
//!  - `cars`   per roster player, CAR_COLS numbers per sample: x, y, z,
//!             vx/10, vy/10, vz/10, boost 0–100, flags, then (v4+) yaw, pitch,
//!             roll in whole degrees (see `orientation`) and `ctl`, the
//!             packed driver inputs (see `controls`). Car angular velocity
//!             isn't sampled for the whole match (it doubled the track's
//!             size); `car_events` keeps it around dodges and landings. Flags:
//!               1  car present
//!               2  boosting: the boost component is active AND the tank isn't
//!                  empty (v3 used the component byte alone, which stays set
//!                  for a moment after the tank runs dry)
//!               4  wheels on a surface (v4: estimated, see `wheel_contact`;
//!                  v3 was a position-only guess)
//!               8  dodge active
//!               16 (v4) that surface is a wall, ramp or the ceiling, not the floor
//!               32 (v4) jump component active (just jumped / holding jump)
//!               64 (v4) double-jump component active
//!               128 (v4) handbrake / powerslide held
//!               256 (v4) supersonic (inferred: not replicated; ≥ 2,200 uu/s to
//!                   enter, held down to 2,100)
//!               512 (v4) airborne with a flip / double jump still in reserve
//!                   (car_events::FlipState)
//!             An absent car (demolished / not spawned) is all zeros.
//!
//!             Not in the replay, so not here: the game's own wheel-contact
//!             and supersonic states (estimated / inferred from speed ≥ 2,200
//!             like subtr-actor does), and analog jump/boost inputs beyond the
//!             component states, per-frame ball-cam (subtr-actor only exposes
//!             it outside the collector view; the per-player ball-cam share is
//!             in `players_meta`). Car-to-car bumps, boost pad pickups and
//!             demos are already stats-module event lists (`modules.bump`,
//!             `modules.boost.pickup_events`, `modules.demo`), so they aren't
//!             duplicated here.
//!  - `live`   live-play spans [start, end] (kickoff countdowns, goal
//!             replays and other stoppages excluded)
//!  - `threat` subtr-actor's trained threat model V (P(team scores within
//!             5 s), ×1000) for team 0 and team 1, −1 where unavailable (the
//!             model is 2v2-only; 3v3 games get −1 throughout)
//!
//! World orientation: blue (team 0) defends −y.

use std::collections::HashMap;

use serde_json::{json, Value};
use subtr_actor::{ArenaGeometry, Collector, PlayerId, ProcessorView, SubtrActorResult, TimeAdvance};

pub const TRACK_HZ: f32 = 15.0;
/// Numbers per car per sample (v3 had 8: no orientation).
pub const CAR_COLS: usize = 12;
/// Numbers per ball sample (v3 had 6: no spin).
pub const BALL_COLS: usize = 9;
/// Replays carry angular velocity in rad/s × 100; it's stored as rad/s × 10
/// (raw × this), rounded.
pub const SPIN_SCALE: f32 = 0.1;

/// Dodge direction from the dodge component's replicated torque (car-relative:
/// y > 0 = forward, x = sideways roll), while a dodge is active:
/// 1 forward, 2 forward diagonal, 3 side, 4 back diagonal, 5 back
/// (45° sectors centred on each); 0 = none.
pub fn dodge_dir(torque: (f32, f32, f32)) -> i32 {
    let (x, y, _) = torque;
    if x.abs() + y.abs() < 1e-3 {
        return 0;
    }
    let a = x.abs().atan2(y).to_degrees(); // 0 = forward, 180 = back
    match a {
        a if a < 22.5 => 1,
        a if a < 67.5 => 2,
        a if a < 112.5 => 3,
        a if a < 157.5 => 4,
        _ => 5,
    }
}

/// Byte input (0–255, 128 centred) → −4..4.
fn q9(b: Option<u8>) -> i32 {
    b.map(|b| ((b as f32 - 128.0) / 127.0 * 4.0).round().clamp(-4.0, 4.0) as i32).unwrap_or(0)
}

/// Packed driver inputs, one small integer: dodge·81 + (throttle+4)·9 + (steer+4),
/// throttle and steer quantised to −4..4 (−4 = full reverse / full left as
/// replicated, 0 = neutral or not replicated), dodge from `dodge_dir` (only
/// while a dodge is active). 0..485.
pub fn controls(throttle: Option<u8>, steer: Option<u8>, dodge: i32) -> i32 {
    dodge * 81 + (q9(throttle) + 4) * 9 + (q9(steer) + 4)
}

/// Angular velocity (world frame, rad/s) × SPIN_SCALE, rounded.
fn spin(rb: &boxcars::RigidBody) -> [i32; 3] {
    rb.angular_velocity
        .map(|w| [(w.x * SPIN_SCALE).round() as i32, (w.y * SPIN_SCALE).round() as i32, (w.z * SPIN_SCALE).round() as i32])
        .unwrap_or([0, 0, 0])
}

/// Car axes from a rigid-body rotation: (forward, up). Rocket League cars
/// point along local +x with the roof along local +z.
fn axes(q: &boxcars::Quaternion) -> (glam::Vec3, glam::Vec3) {
    let q = glam::Quat::from_xyzw(q.x, q.y, q.z, q.w);
    let q = if q.length_squared() > 1e-6 { q.normalize() } else { glam::Quat::IDENTITY };
    (q * glam::Vec3::X, q * glam::Vec3::Z)
}

/// The car's heading as whole degrees (yaw, pitch, roll):
///  - yaw   atan2(forward.y, forward.x), −180..180
///  - pitch asin(forward.z), −90..90 (nose up +)
///  - roll  angle of the roof about the nose from "level", −180..180:
///          atan2(up · (forward × level), up · level), where `level` is the
///          roof direction of the same heading with no roll (world +z with
///          the forward component removed). 0 = wheels down, ±180 = on the roof.
/// src/lib/rating/track.ts rebuilds forward/up with the inverse of this.
pub fn orientation(q: &boxcars::Quaternion) -> [i32; 3] {
    let (f, up) = axes(q);
    let yaw = f.y.atan2(f.x).to_degrees();
    let pitch = f.z.clamp(-1.0, 1.0).asin().to_degrees();
    let mut level = glam::Vec3::Z - f * f.z;
    if level.length_squared() < 1e-6 {
        // Nose straight up/down: roll is measured from world +x instead.
        level = glam::Vec3::X - f * f.x;
    }
    let level = level.normalize_or_zero();
    let side = f.cross(level);
    let roll = up.dot(side).atan2(up.dot(level)).to_degrees();
    [yaw.round() as i32, pitch.round() as i32, roll.round() as i32]
}

/// Whether the car's wheels are on a surface, and whether that surface is
/// something other than the floor.
///
/// Replays don't carry the game's wheel-contact state (`bOnGround` isn't
/// replicated, and subtr-actor 3.1.3 has no such query), so this is estimated
/// from the rigid body: the car's pivot sits ~17 uu off whatever its wheels
/// touch, so it's "on its wheels" when it is that close to a surface AND its
/// roof points away from it (roof · surface normal ≥ 0.6, so a car lying on
/// its roof or side doesn't count):
///  - floor:   height above the floor ≤ 32 and not rising fast (vz < 250)
///  - ramp:    the curved floor→wall transition (radius `floor_ramp_radius`):
///             distance to the curve's centre within 40 of radius − 17
///  - wall:    subtr-actor's wall-ride test (≤ 60 uu from the wall, roof ≥ 0.5
///             into the field, goal mouths excluded), roof check tightened
///  - ceiling: within 45 of the ceiling with the roof pointing down
/// A car whose jump component is active and that is moving off the surface
/// (velocity along its roof > 200 uu/s) has just jumped, so it's airborne.
/// A sleeping (stationary) rigid body is grounded.
pub fn wheel_contact(arena: &ArenaGeometry, rb: &boxcars::RigidBody, jumping: bool) -> Option<bool> {
    let p = glam::Vec3::new(rb.location.x, rb.location.y, rb.location.z);
    let v = rb.linear_velocity.map(|v| glam::Vec3::new(v.x, v.y, v.z)).unwrap_or(glam::Vec3::ZERO);
    let (_, up) = axes(&rb.rotation);
    if jumping && v.dot(up) > 200.0 {
        return None;
    }
    if rb.sleeping {
        return Some(false);
    }
    let h = arena.height_above_floor(p);
    if h <= 32.0 && up.z >= 0.6 && v.z < 250.0 {
        return Some(false);
    }
    let (_, outward, d) = arena.nearest_wall(p);
    let r = arena.floor_ramp_radius;
    if d < r && h < r && d > -50.0 {
        // Centre of the curve: r in from the wall, r above the floor.
        let a = r - d;
        let b = r - h;
        let dist = a.hypot(b);
        if (dist - (r - 17.0)).abs() <= 40.0 && dist > 1.0 {
            let n = (-outward * a + glam::Vec3::Z * b) / dist;
            if up.dot(n) >= 0.6 {
                return Some(true);
            }
        }
    }
    if subtr_actor::arena_wall_aerial_surface_contact(arena, rb).is_some() && up.dot(-outward) >= 0.6 {
        return Some(true);
    }
    if arena.ceiling_z - p.z <= 45.0 && up.z <= -0.6 {
        return Some(true);
    }
    None
}

pub struct Tracker {
    arena: ArenaGeometry,
    /// Exact-time car events, fed every frame (car_events.rs).
    pub events: crate::car_events::CarEvents,
    /// v5: events straight from the attribute stream (stream.rs).
    pub stream: crate::stream::Stream,
    /// v5: ball physics around every touch (touches.rs).
    pub touch_physics: crate::touches::TouchPhysics,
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
    /** Last sample's inferred supersonic state per player (for the hysteresis). */
    supersonic: HashMap<String, bool>,
}

impl Tracker {
    pub fn new(replay: &boxcars::Replay, arena: ArenaGeometry, roster: &[(Value, bool, Value)], touches: Vec<(usize, String)>) -> Self {
        Self {
            stream: crate::stream::Stream::new(replay, arena, roster),
            touch_physics: crate::touches::TouchPhysics::new(roster, touches.clone()),
            events: crate::car_events::CarEvents::new(arena, touches),
            arena, step: 1.0 / TRACK_HZ, next: f32::MIN, t: vec![], ball: vec![], cars: HashMap::new(), order: vec![], demoed: HashMap::new(), supersonic: HashMap::new() }
    }

    fn sample(&mut self, processor: &dyn ProcessorView, current_time: f32) {
        let n = self.t.len();
        self.t.push(current_time);
        match processor.get_normalized_ball_rigid_body() {
            Ok(rb) => {
                let v = rb.linear_velocity.unwrap_or(boxcars::Vector3f { x: 0.0, y: 0.0, z: 0.0 });
                let w = spin(&rb);
                self.ball.extend_from_slice(&[
                    rb.location.x.round() as i32,
                    rb.location.y.round() as i32,
                    rb.location.z.round() as i32,
                    (v.x / 10.0).round() as i32,
                    (v.y / 10.0).round() as i32,
                    (v.z / 10.0).round() as i32,
                    w[0],
                    w[1],
                    w[2],
                ]);
            }
            Err(_) => self.ball.extend_from_slice(&[0; BALL_COLS]),
        }
        let ids: Vec<PlayerId> = processor.iter_player_ids_in_order().cloned().collect();
        for id in ids {
            let key = serde_json::to_value(&id).map(|v| v.to_string()).unwrap_or_default();
            let row = self.cars.entry(key.clone()).or_insert_with(|| {
                self.order.push(key.clone());
                vec![0; n * CAR_COLS]
            });
            // Pad rows of players who joined late.
            if row.len() < n * CAR_COLS {
                row.resize(n * CAR_COLS, 0);
            }
            let mut cols = [0i32; CAR_COLS];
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
                    let odd = |r: SubtrActorResult<u8>| r.map(|b| b % 2 == 1).unwrap_or(false);
                    let mut flags = 1;
                    // The component byte lingers briefly after the tank empties; an empty tank can't boost.
                    if odd(processor.get_boost_active(&id)) && processor.get_player_boost_level(&id).map(|b| b > 0.0).unwrap_or(true) {
                        flags |= 2;
                    }
                    let jumping = odd(processor.get_jump_active(&id));
                    match wheel_contact(&self.arena, &rb, jumping) {
                        Some(false) => flags |= 4,
                        Some(true) => flags |= 4 | 16,
                        None => {}
                    }
                    if odd(processor.get_dodge_active(&id)) {
                        flags |= 8;
                    }
                    if jumping {
                        flags |= 32;
                    }
                    if odd(processor.get_double_jump_active(&id)) {
                        flags |= 64;
                    }
                    if processor.get_powerslide_active(&id).unwrap_or(false) {
                        flags |= 128;
                    }
                    let [yaw, pitch, roll] = orientation(&rb.rotation);
                    let dodge = if flags & 8 == 8 { processor.get_dodge_torque(&id).map(dodge_dir).unwrap_or(0) } else { 0 };
                    // Not replicated: inferred like the game does it, ≥ 2,200 uu/s to become
                    // supersonic, and it holds down to 2,100 while you stay fast.
                    let speed = (v.x * v.x + v.y * v.y + v.z * v.z).sqrt();
                    let was = self.supersonic.get(&key).copied().unwrap_or(false);
                    let sup = speed >= 2200.0 || (was && speed >= 2100.0);
                    self.supersonic.insert(key.clone(), sup);
                    if sup {
                        flags |= 256;
                    }
                    if self.events.flip_available(&key, current_time) {
                        flags |= 512;
                    }
                    let ctl = controls(processor.get_throttle(&id).ok(), processor.get_steer(&id).ok(), dodge);
                    cols = [
                        x.round() as i32,
                        y.round() as i32,
                        z.round() as i32,
                        (v.x / 10.0).round() as i32,
                        (v.y / 10.0).round() as i32,
                        (v.z / 10.0).round() as i32,
                        boost.round().clamp(0.0, 100.0) as i32,
                        flags,
                        yaw,
                        pitch,
                        roll,
                        ctl,
                    ];
                }
            }
            row.extend_from_slice(&cols);
        }
        // Players missing this frame (left / not yet replicated): zeros.
        for row in self.cars.values_mut() {
            if row.len() < (n + 1) * CAR_COLS {
                row.resize((n + 1) * CAR_COLS, 0);
            }
        }
    }
}

impl Collector for Tracker {
    fn process_frame(
        &mut self,
        processor: &dyn ProcessorView,
        frame: &boxcars::Frame,
        frame_number: usize,
        current_time: f32,
    ) -> SubtrActorResult<TimeAdvance> {
        self.events.frame(processor, frame_number, current_time);
        self.stream.frame(processor, frame, current_time);
        self.touch_physics.frame(processor, frame_number, current_time);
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

    fn finish_replay(&mut self, processor: &dyn ProcessorView) -> SubtrActorResult<()> {
        self.events.finish(processor);
        self.stream.finish();
        self.touch_physics.finish();
        Ok(())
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
            cars.resize(n * CAR_COLS, 0);
            json!({ "player_id": pid, "is_team_0": is0, "name": name, "cars": cars })
        })
        .collect();
    let t: Vec<Value> = tr.t.iter().map(|t| json!((t * 100.0).round() / 100.0)).collect();
    json!({
        "hz": TRACK_HZ,
        "car_columns": ["x", "y", "z", "vx10", "vy10", "vz10", "boost", "flags", "yaw", "pitch", "roll", "ctl"],
        "ball_columns": ["x", "y", "z", "vx10", "vy10", "vz10", "wx10", "wy10", "wz10"],
        "t": t,
        "live": live.iter().map(|(a, b)| json!([(a * 100.0).round() / 100.0, (b * 100.0).round() / 100.0])).collect::<Vec<_>>(),
        "ball": tr.ball,
        "threat": th,
        "players": players,
    })
}
