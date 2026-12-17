//! Exact-time car events (output key `car_events`, v4+), detected on every
//! replay frame rather than the 15 Hz track, for later analysis (mechanics,
//! landings, challenges). Nothing here feeds the rating yet.
//!
//! Per player, compact row arrays (column names in `columns`):
//!  - `jump`        jump component switched on: t, x, y, z, speed, from_wall
//!                  (1 if the wheels were on a wall/ramp/ceiling, else 0)
//!  - `double_jump` double-jump component switched on: t, x, y, z, since_jump
//!                  (s since the last jump, −1 if none)
//!  - `dodge`       dodge component switched on: t, dir (1 forward, 2 forward
//!                  diagonal, 3 side, 4 back diagonal, 5 back, 0 unknown),
//!                  side (+1 right / −1 left / 0, from the torque's roll sign),
//!                  x, y, z, speed, since_jump (−1 = no jump first: a flip
//!                  reset or off a ledge), then car angular velocity (rad/s ×
//!                  10, world frame) and pitch/roll (degrees) at +0.1, +0.2,
//!                  +0.3, +0.45 and +0.6 s after the dodge (5 × [wx, wy, wz,
//!                  pitch, roll]; zeros if the car vanished): enough to tell
//!                  speed flips, flip cancels and half flips apart later.
//!  - `landing`     first wheel contact after ≥ 0.25 s airborne: t, air_time,
//!                  speed, vz (just before contact), pitch, roll (at contact),
//!                  surface (0 floor, 1 wall/ramp/ceiling), angular velocity
//!                  at contact and ~0.2 s before (wx, wy, wz × 10, each).
//!  - `touch`       every attributed ball contact the replay reports: t,
//!                  car speed, ball speed before, relative speed (ball − car
//!                  velocity, magnitude), relative approach (car velocity
//!                  component toward the ball), dodge (0 none, else dodge dir
//!                  as above), jumping, on_wheels, supersonic, boost.
//! Plus `camera`: every ball-cam / behind-view toggle the replay recorded:
//! [player index, t, ball_cam (1/0/−1 unknown), behind_view (1/0/−1)].
//!
//! The 15 Hz track carries the matching per-sample state (flags 512 = a flip
//! or double jump still in reserve while airborne, see `FlipState`).

use std::collections::{HashMap, VecDeque};

use serde_json::{json, Value};
use subtr_actor::{ArenaGeometry, PlayerId, ProcessorView};

use crate::plays::{dodge_dir, orientation, wheel_contact, SPIN_SCALE};

const DODGE_OFFSETS: [f32; 5] = [0.1, 0.2, 0.3, 0.45, 0.6];
/// After a jump, the game allows a dodge / double jump for this long.
const FLIP_WINDOW: f32 = 1.25;

/// Whether a flip is in reserve: reset on the ground, used by a dodge or
/// double jump, refreshed by a flip reset, and limited to FLIP_WINDOW after a
/// jump (leaving the ground without jumping keeps it until landing).
#[derive(Default, Clone, Copy)]
pub struct FlipState {
    pub reserve: bool,
    pub jumped_at: Option<f32>,
}

impl FlipState {
    pub fn available(&self, now: f32, airborne: bool) -> bool {
        airborne && self.reserve && self.jumped_at.is_none_or(|j| now - j <= FLIP_WINDOW)
    }
}

#[derive(Default)]
struct PlayerState {
    jump: bool,
    double_jump: bool,
    dodge: bool,
    on_wheels: Option<bool>,
    on_wall: bool,
    airborne_since: Option<f32>,
    last_jump: Option<f32>,
    flip: FlipState,
    prev_v: (f32, f32, f32),
    recent_w: VecDeque<(f32, [i32; 3])>,
    /// Dodge rows still waiting for their angular-velocity window: (row index, start time).
    pending: Vec<(usize, f32)>,
}

#[derive(Default)]
struct PlayerEvents {
    jump: Vec<Vec<f64>>,
    double_jump: Vec<Vec<f64>>,
    dodge: Vec<Vec<f64>>,
    landing: Vec<Vec<f64>>,
    touch: Vec<Vec<f64>>,
}

pub struct CarEvents {
    arena: ArenaGeometry,
    state: HashMap<String, PlayerState>,
    events: HashMap<String, PlayerEvents>,
    frame_times: Vec<f32>,
    camera: Vec<(PlayerId, subtr_actor::PlayerCameraStateChange)>,
    /// Attributed touches from the touch stats module: (frame, player key), sorted by frame.
    touches: Vec<(usize, String)>,
    next_touch: usize,
}

fn key_of(id: &PlayerId) -> String {
    serde_json::to_value(id).map(|v| v.to_string()).unwrap_or_default()
}

fn r(v: f32, scale: f64) -> f64 {
    (v as f64 * scale).round() / scale
}

impl CarEvents {
    /// `touches`: (frame, player key) of every attributed touch (the touch stats module), so each
    /// gets the car's state at that exact frame.
    pub fn new(arena: ArenaGeometry, mut touches: Vec<(usize, String)>) -> Self {
        touches.sort_by_key(|t| t.0);
        Self { arena, state: HashMap::new(), events: HashMap::new(), frame_times: vec![], camera: vec![], touches, next_touch: 0 }
    }

    /// Flip in reserve for this player right now (for the 15 Hz track flag).
    pub fn flip_available(&self, key: &str, now: f32) -> bool {
        self.state.get(key).is_some_and(|s| s.flip.available(now, s.on_wheels.is_none() && s.airborne_since.is_some()))
    }

    /// Called on every replay frame, before the track samples it.
    pub fn frame(&mut self, processor: &dyn ProcessorView, frame_number: usize, now: f32) {
        if self.frame_times.len() <= frame_number {
            self.frame_times.resize(frame_number + 1, now);
        }
        self.frame_times[frame_number] = now;
        let refreshed: Vec<String> = processor.current_frame_dodge_refreshed_events().iter().map(|e| key_of(&e.player)).collect();
        let ids: Vec<PlayerId> = processor.iter_player_ids_in_order().cloned().collect();
        let ball = processor.get_normalized_ball_rigid_body().ok();
        let odd = |r: subtr_actor::SubtrActorResult<u8>| r.map(|b| b % 2 == 1).unwrap_or(false);
        for id in &ids {
            let key = key_of(id);
            let Ok(rb) = processor.get_normalized_player_rigid_body(id) else { continue };
            if rb.location.x == 0.0 && rb.location.y == 0.0 {
                continue;
            }
            let st = self.state.entry(key.clone()).or_default();
            let ev = self.events.entry(key.clone()).or_default();
            let v = rb.linear_velocity.map(|v| (v.x, v.y, v.z)).unwrap_or((0.0, 0.0, 0.0));
            let speed = (v.0 * v.0 + v.1 * v.1 + v.2 * v.2).sqrt();
            let w = rb.angular_velocity.map(|w| [(w.x * SPIN_SCALE).round() as i32, (w.y * SPIN_SCALE).round() as i32, (w.z * SPIN_SCALE).round() as i32]).unwrap_or([0; 3]);
            let [_, pitch, roll] = orientation(&rb.rotation);
            let (x, y, z) = (rb.location.x, rb.location.y, rb.location.z);
            let jump = odd(processor.get_jump_active(id));
            let double_jump = odd(processor.get_double_jump_active(id));
            let dodge = odd(processor.get_dodge_active(id));
            let contact = wheel_contact(&self.arena, &rb, jump);

            // Jumps / double jumps / dodges: rising edges of the component bytes.
            if jump && !st.jump {
                ev.jump.push(vec![r(now, 100.0), r(x, 1.0), r(y, 1.0), r(z, 1.0), r(speed, 1.0), if st.on_wall { 1.0 } else { 0.0 }]);
                st.last_jump = Some(now);
                st.flip = FlipState { reserve: true, jumped_at: Some(now) };
            }
            let since_jump = st.last_jump.map(|j| r(now - j, 100.0)).unwrap_or(-1.0);
            if double_jump && !st.double_jump {
                ev.double_jump.push(vec![r(now, 100.0), r(x, 1.0), r(y, 1.0), r(z, 1.0), since_jump]);
                st.flip.reserve = false;
            }
            if dodge && !st.dodge {
                let torque = processor.get_dodge_torque(id).ok();
                let dir = torque.map(dodge_dir).unwrap_or(0);
                let side = torque.map(|t| if t.0 > 1e-3 { 1.0 } else if t.0 < -1e-3 { -1.0 } else { 0.0 }).unwrap_or(0.0);
                let mut row = vec![r(now, 100.0), dir as f64, side, r(x, 1.0), r(y, 1.0), r(z, 1.0), r(speed, 1.0), if st.flip.jumped_at.is_some() { since_jump } else { -1.0 }];
                row.extend(std::iter::repeat_n(0.0, DODGE_OFFSETS.len() * 5));
                st.pending.push((ev.dodge.len(), now));
                ev.dodge.push(row);
                st.flip.reserve = false;
            }
            // Fill the angular-velocity windows of recent dodges.
            st.pending.retain(|&(row, t0)| {
                for (k, off) in DODGE_OFFSETS.iter().enumerate() {
                    let col = 8 + k * 5;
                    if now >= t0 + off && ev.dodge[row][col..col + 5].iter().all(|v| *v == 0.0) {
                        ev.dodge[row][col..col + 5].copy_from_slice(&[w[0] as f64, w[1] as f64, w[2] as f64, pitch as f64, roll as f64]);
                    }
                }
                now < t0 + DODGE_OFFSETS[DODGE_OFFSETS.len() - 1]
            });
            if refreshed.contains(&key) {
                st.flip = FlipState { reserve: true, jumped_at: None };
            }

            // Landings: first wheel contact after ≥ 0.25 s airborne.
            match contact {
                Some(wall) => {
                    if let Some(since) = st.airborne_since {
                        if now - since >= 0.25 {
                            let before = st.recent_w.iter().find(|(t, _)| now - t <= 0.25).map(|x| x.1).unwrap_or([0; 3]);
                            ev.landing.push(vec![
                                r(now, 100.0),
                                r(now - since, 100.0),
                                r(speed, 1.0),
                                r(st.prev_v.2, 1.0),
                                pitch as f64,
                                roll as f64,
                                if wall { 1.0 } else { 0.0 },
                                w[0] as f64,
                                w[1] as f64,
                                w[2] as f64,
                                before[0] as f64,
                                before[1] as f64,
                                before[2] as f64,
                            ]);
                        }
                    }
                    st.airborne_since = None;
                    st.on_wall = wall;
                    if !jump {
                        st.flip = FlipState { reserve: true, jumped_at: None };
                    }
                }
                None => {
                    if st.airborne_since.is_none() {
                        st.airborne_since = Some(now);
                    }
                }
            }
            st.on_wheels = contact;
            st.jump = jump;
            st.double_jump = double_jump;
            st.dodge = dodge;
            st.prev_v = v;
            st.recent_w.push_back((now, w));
            while st.recent_w.front().is_some_and(|(t, _)| now - t > 0.3) {
                st.recent_w.pop_front();
            }
        }

        // Touches (from the touch module) with the car's state at contact.
        let mut here: Vec<String> = vec![];
        while self.next_touch < self.touches.len() && self.touches[self.next_touch].0 <= frame_number {
            if self.touches[self.next_touch].0 == frame_number {
                here.push(self.touches[self.next_touch].1.clone());
            }
            self.next_touch += 1;
        }
        for key in here {
            let Some(pid) = ids.iter().find(|i| key_of(i) == key) else { continue };
            let Ok(rb) = processor.get_normalized_player_rigid_body(pid) else { continue };
            let v = rb.linear_velocity.map(|v| glam::Vec3::new(v.x, v.y, v.z)).unwrap_or(glam::Vec3::ZERO);
            let (bv, bp) = ball
                .as_ref()
                .map(|b| (b.linear_velocity.map(|v| glam::Vec3::new(v.x, v.y, v.z)).unwrap_or(glam::Vec3::ZERO), glam::Vec3::new(b.location.x, b.location.y, b.location.z)))
                .unwrap_or((glam::Vec3::ZERO, glam::Vec3::ZERO));
            let cp = glam::Vec3::new(rb.location.x, rb.location.y, rb.location.z);
            let to_ball = (bp - cp).normalize_or_zero();
            let st = self.state.get(&key);
            let dodge = if st.is_some_and(|s| s.dodge) { processor.get_dodge_torque(pid).map(dodge_dir).unwrap_or(0) } else { 0 };
            let boost = processor.get_player_boost_percentage(pid).unwrap_or(0.0);
            let ev = self.events.entry(key).or_default();
            ev.touch.push(vec![
                r(now, 100.0),
                r(v.length(), 1.0),
                r(bv.length(), 1.0),
                r((bv - v).length(), 1.0),
                r(v.dot(to_ball), 1.0),
                dodge as f64,
                if st.is_some_and(|s| s.jump) { 1.0 } else { 0.0 },
                if st.is_some_and(|s| s.on_wheels.is_some()) { 1.0 } else { 0.0 },
                if v.length() >= 2200.0 { 1.0 } else { 0.0 },
                r(boost, 1.0),
            ]);
        }
    }

    pub fn finish(&mut self, processor: &dyn ProcessorView) {
        self.camera = processor.player_camera_events().to_vec();
    }

    pub fn json(&self, roster: &[(Value, bool, Value)]) -> Value {
        let index: HashMap<String, usize> = roster.iter().enumerate().map(|(i, (pid, _, _))| (pid.to_string(), i)).collect();
        let players: Vec<Value> = roster
            .iter()
            .map(|(pid, _, _)| {
                let e = self.events.get(&pid.to_string());
                let rows = |f: fn(&PlayerEvents) -> &Vec<Vec<f64>>| e.map(|e| json!(f(e))).unwrap_or(json!([]));
                json!({
                    "player_id": pid,
                    "jump": rows(|e| &e.jump),
                    "double_jump": rows(|e| &e.double_jump),
                    "dodge": rows(|e| &e.dodge),
                    "landing": rows(|e| &e.landing),
                    "touch": rows(|e| &e.touch),
                })
            })
            .collect();
        let tri = |b: Option<bool>| match b {
            Some(true) => 1,
            Some(false) => 0,
            None => -1,
        };
        let camera: Vec<Value> = self
            .camera
            .iter()
            .filter_map(|(id, c)| {
                let i = *index.get(&key_of(id))?;
                let t = self.frame_times.get(c.frame).copied()?;
                if c.ball_cam_active.is_none() && c.behind_view_active.is_none() {
                    return None;
                }
                Some(json!([i, r(t, 100.0), tri(c.ball_cam_active), tri(c.behind_view_active)]))
            })
            .collect();
        let mut dodge_cols: Vec<String> = ["t", "dir", "side", "x", "y", "z", "speed", "since_jump"].iter().map(|s| s.to_string()).collect();
        for off in DODGE_OFFSETS {
            for c in ["wx10", "wy10", "wz10", "pitch", "roll"] {
                dodge_cols.push(format!("{c}@{off}"));
            }
        }
        json!({
            "columns": {
                "jump": ["t", "x", "y", "z", "speed", "from_wall"],
                "double_jump": ["t", "x", "y", "z", "since_jump"],
                "dodge": dodge_cols,
                "landing": ["t", "air_time", "speed", "vz_before", "pitch", "roll", "surface", "wx10", "wy10", "wz10", "wx10_before", "wy10_before", "wz10_before"],
                "touch": ["t", "car_speed", "ball_speed", "rel_speed", "approach", "dodge", "jumping", "on_wheels", "supersonic", "boost"],
                "camera": ["player", "t", "ball_cam", "behind_view"],
            },
            "players": players,
            "camera": camera,
        })
    }
}
