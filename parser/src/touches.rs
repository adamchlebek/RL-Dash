//! Ball physics around every attributed touch (output key `ball_touches`,
//! v5+), from the raw replay frames (~21.7 Hz in current replays), not the
//! 15 Hz track.
//!
//! One row per touch from subtr-actor's touch module, time-ordered (columns in
//! `columns`):
//!  - t, player (roster index), dt, lag: touch time; seconds between the two
//!    ball states below; frame of the AFTER state minus the reported touch
//!    frame (−1..2; 0 = the impulse shows on the reported frame).
//!  - bx, by, bz; vx0, vy0, vz0; wx0, wy0, wz0: the ball just BEFORE the touch
//!    (position uu, velocity uu/s, spin rad/s × 10, world frame).
//!  - vx1, vy1, vz1; wx1, wy1, wz1: the ball just AFTER it.
//!    "Before/after" = the consecutive replay frames, within ±2 frames of the
//!    reported touch frame, across which the ball's velocity changed most
//!    beyond gravity (the impulse); the reported frame pair when no frame shows
//!    a clear impulse (soft dribble touches).
//!  - cx, cy, cz, region, gap: where the ball met the car, as the point on the
//!    car's hitbox (subtr-actor's per-body hitbox: octane/dominus/plank/…)
//!    closest to the ball centre, in hitbox-local uu (x forward, y right, z up,
//!    origin = hitbox centre), from whichever of the two frames had the ball
//!    closest to the car. region: 1 nose, 2 roof, 3 side, 4 underside/wheels,
//!    5 back, 6 corner/edge (two or more faces), 0 unknown. gap = ball surface
//!    to hitbox distance (≈0 for a clean read; large = the replay frames are
//!    too coarse to see the contact).
//!  - p1_kind, p1_x, p1_y, p1_z, p1_t, p1_bounces: where the ball goes from
//!    the AFTER state if nobody touches it again (subtr-actor ballistics:
//!    gravity −650, restitution 0.6, arena planes + goal frame, no ramps):
//!      kind 1 = crosses a goal plane (|y| = 5120, inside the mouth) within
//!               4 s having bounced ≤ 2 times; x, y, z = crossing point
//!               (y sign says which goal: + is orange's, i.e. team 0 scores)
//!      kind 2 = otherwise the first floor landing within 3 s
//!      kind 3 = a rolling ball (on the floor at the start, never airborne):
//!               where it is after 1 s
//!      kind 0 = none of these (e.g. riding a wall): where it is after 3 s
//!    t = seconds after the touch, bounces = surface bounces before that point.
//!  - p0_*: the same prediction from the BEFORE state: where the ball would
//!    have gone without the touch.

use std::collections::{HashMap, VecDeque};

use serde_json::{json, Value};
use subtr_actor::ballistics::{advance_ball_with_surface_bounces, standard_soccar_prediction_surfaces, BallBounceConfig, BallCollisionSurface, BallTrajectoryConfig};
use subtr_actor::{CarHitbox, PlayerId, ProcessorView};

const BALL_RADIUS: f32 = 91.25;
const GOAL_Y: f32 = 5120.0;
const GOAL_HALF_WIDTH: f32 = 892.755;
const GOAL_HEIGHT: f32 = 642.775;
const GRAVITY: f32 = -650.0;
const TICK: f32 = 1.0 / 120.0;
/// Velocity change beyond gravity that counts as a bounce / impulse (uu/s).
const IMPULSE: f32 = 30.0;

type V3 = glam::Vec3;

fn key_of(id: &PlayerId) -> String {
    serde_json::to_value(id).map(|v| v.to_string()).unwrap_or_default()
}

fn r(v: f32, scale: f64) -> f64 {
    (v as f64 * scale).round() / scale
}

fn pos(rb: &boxcars::RigidBody) -> V3 {
    V3::new(rb.location.x, rb.location.y, rb.location.z)
}
fn vel(rb: &boxcars::RigidBody) -> V3 {
    rb.linear_velocity.map(|v| V3::new(v.x, v.y, v.z)).unwrap_or(V3::ZERO)
}
fn spin(rb: &boxcars::RigidBody) -> V3 {
    // Replays carry angular velocity in rad/s × 100; stored as rad/s × 10.
    rb.angular_velocity.map(|v| V3::new(v.x, v.y, v.z) * crate::plays::SPIN_SCALE).unwrap_or(V3::ZERO)
}

struct Snap {
    frame: usize,
    t: f32,
    ball: Option<boxcars::RigidBody>,
    cars: HashMap<String, (boxcars::RigidBody, CarHitbox)>,
}

/// Where the ball goes from `rb` with no more touches (see the module doc).
pub struct Prediction {
    pub kind: u8,
    pub at: V3,
    pub t: f32,
    pub bounces: u32,
}

pub fn predict(rb: &boxcars::RigidBody, surfaces: &[BallCollisionSurface]) -> Prediction {
    let tc = BallTrajectoryConfig::STANDARD_SOCCAR;
    let bc = BallBounceConfig::STANDARD_SOCCAR;
    let mut cur = *rb;
    if cur.linear_velocity.is_none() {
        cur.linear_velocity = Some(boxcars::Vector3f { x: 0.0, y: 0.0, z: 0.0 });
    }
    let rolling = pos(&cur).z < BALL_RADIUS + 15.0 && vel(&cur).z.abs() < 150.0;
    let mut t = 0.0f32;
    let mut bounces = 0u32;
    let mut land: Option<(V3, f32, u32)> = None;
    let mut at1: Option<V3> = None;
    let mut at3: Option<V3> = None;
    while t < 4.0 {
        let next = advance_ball_with_surface_bounces(&cur, TICK, tc, bc, surfaces);
        let (p0, p1, v0, v1) = (pos(&cur), pos(&next), vel(&cur), vel(&next));
        if p0.y.abs() < GOAL_Y && p1.y.abs() >= GOAL_Y {
            let y = GOAL_Y.copysign(p1.y);
            let f = ((y - p0.y) / (p1.y - p0.y)).clamp(0.0, 1.0);
            let c = p0 + (p1 - p0) * f;
            if c.x.abs() <= GOAL_HALF_WIDTH && c.z <= GOAL_HEIGHT && bounces <= 2 {
                return Prediction { kind: 1, at: c, t: t + TICK * f, bounces };
            }
        }
        let dv = v1 - (v0 + V3::new(0.0, 0.0, GRAVITY * TICK));
        t += TICK;
        if dv.length() > IMPULSE {
            bounces += 1;
            let floor = p1.z < BALL_RADIUS + 30.0 && v1.z > v0.z;
            if floor && land.is_none() && t <= 3.0 {
                land = Some((p1, t, bounces - 1));
            }
        }
        if at1.is_none() && t >= 1.0 {
            at1 = Some(p1);
        }
        if at3.is_none() && t >= 3.0 {
            at3 = Some(p1);
        }
        cur = next;
        if land.is_some() && bounces > 2 {
            break;
        }
    }
    let last = pos(&cur);
    match land {
        Some((p, lt, b)) => Prediction { kind: 2, at: p, t: lt, bounces: b },
        None if rolling => Prediction { kind: 3, at: at1.unwrap_or(last), t: 1.0, bounces },
        None => Prediction { kind: 0, at: at3.unwrap_or(last), t: 3.0, bounces },
    }
}

/// Closest point of the car's hitbox to the ball centre, hitbox-local
/// (reimplements subtr-actor's crate-private `car_hitbox_contact_estimate`):
/// (contact point, ball centre, distance from the box surface to the ball centre).
pub fn contact(ball: V3, car: &boxcars::RigidBody, hb: &CarHitbox) -> Option<(V3, V3, f32)> {
    let q = glam::Quat::from_xyzw(car.rotation.x, car.rotation.y, car.rotation.z, car.rotation.w);
    let q = if q.length_squared() > 1e-6 { q.normalize() } else { return None };
    let local = q.inverse() * (ball - pos(car));
    let centre = V3::new(hb.offset, 0.0, hb.elevation);
    let rot = glam::Quat::from_rotation_y(hb.angle.to_radians());
    let lb = rot.inverse() * (local - centre);
    if !lb.is_finite() {
        return None;
    }
    let half = V3::new(hb.length / 2.0, hb.width / 2.0, hb.height / 2.0);
    let cp = lb.clamp(-half, half);
    Some((cp, lb, (lb - cp).length()))
}

/// Which part of the hitbox the ball met (see module doc), from the contact
/// normal (hitbox centre-side point → ball centre) in hitbox-local axes: a
/// face when one axis carries ≥ 0.8 of the normal (within ~37° of
/// perpendicular to it), otherwise an edge/corner. A ball centre inside the
/// box (the frames caught them overlapping) counts as the nearest face.
pub fn region(cp: V3, lb: V3, hb: &CarHitbox) -> u8 {
    let n = (lb - cp).normalize_or_zero();
    let face = |k: usize, s: f32| match (k, s > 0.0) {
        (0, true) => 1,
        (0, false) => 5,
        (1, _) => 3,
        (2, true) => 2,
        _ => 4,
    };
    if n == V3::ZERO {
        let half = [hb.length / 2.0, hb.width / 2.0, hb.height / 2.0];
        let c = [cp.x, cp.y, cp.z];
        let k = (0..3).min_by(|&i, &j| (half[i] - c[i].abs()).total_cmp(&(half[j] - c[j].abs()))).unwrap_or(0);
        return face(k, c[k]);
    }
    let a = [n.x, n.y, n.z];
    let k = (0..3).max_by(|&i, &j| a[i].abs().total_cmp(&a[j].abs())).unwrap_or(0);
    if a[k].abs() >= 0.8 {
        face(k, a[k])
    } else {
        6
    }
}

pub struct TouchPhysics {
    surfaces: [BallCollisionSurface; 16],
    roster: HashMap<String, usize>,
    snaps: VecDeque<Snap>,
    /// (frame, player key), sorted.
    touches: Vec<(usize, String)>,
    next: usize,
    pending: Vec<(usize, String)>,
    pub rows: Vec<Vec<f64>>,
}

impl TouchPhysics {
    pub fn new(roster: &[(Value, bool, Value)], mut touches: Vec<(usize, String)>) -> Self {
        touches.sort_by_key(|t| t.0);
        Self {
            surfaces: standard_soccar_prediction_surfaces(),
            roster: roster.iter().enumerate().map(|(i, (pid, _, _))| (pid.to_string(), i)).collect(),
            snaps: VecDeque::new(),
            touches,
            next: 0,
            pending: vec![],
            rows: vec![],
        }
    }

    pub fn frame(&mut self, processor: &dyn ProcessorView, frame_number: usize, now: f32) {
        let mut cars = HashMap::new();
        for id in processor.iter_player_ids_in_order() {
            if let Ok(rb) = processor.get_normalized_player_rigid_body(id) {
                if !(rb.location.x == 0.0 && rb.location.y == 0.0) {
                    cars.insert(key_of(id), (rb, processor.get_player_car_hitbox(id)));
                }
            }
        }
        self.snaps.push_back(Snap { frame: frame_number, t: now, ball: processor.get_normalized_ball_rigid_body().ok(), cars });
        while self.snaps.len() > 7 {
            self.snaps.pop_front();
        }
        while self.next < self.touches.len() && self.touches[self.next].0 <= frame_number {
            self.pending.push(self.touches[self.next].clone());
            self.next += 1;
        }
        let ready: Vec<(usize, String)> = self.pending.iter().filter(|(f, _)| frame_number >= f + 2).cloned().collect();
        self.pending.retain(|(f, _)| frame_number < f + 2);
        for (f, key) in ready {
            self.resolve(f, &key);
        }
    }

    pub fn finish(&mut self) {
        for (f, key) in std::mem::take(&mut self.pending) {
            self.resolve(f, &key);
        }
    }

    fn resolve(&mut self, f: usize, key: &str) {
        let Some(&player) = self.roster.get(key) else { return };
        let s: Vec<&Snap> = self.snaps.iter().filter(|s| s.frame + 2 >= f && s.frame <= f + 2 && s.ball.is_some()).collect();
        if s.len() < 2 {
            return;
        }
        // The frame pair with the largest non-gravity velocity change.
        let mut best: Option<(usize, f32)> = None;
        for i in 0..s.len() - 1 {
            let (a, b) = (s[i].ball.as_ref().unwrap(), s[i + 1].ball.as_ref().unwrap());
            let dt = s[i + 1].t - s[i].t;
            let dv = (vel(b) - vel(a) - V3::new(0.0, 0.0, GRAVITY * dt)).length();
            if best.is_none_or(|(_, m)| dv > m) {
                best = Some((i, dv));
            }
        }
        let i = match best {
            Some((i, dv)) if dv > IMPULSE * 2.0 => i,
            // No clear impulse: the reported frame and the one before it.
            _ => s.iter().position(|x| x.frame >= f).unwrap_or(1).max(1) - 1,
        };
        let i = i.min(s.len() - 2);
        let (sa, sb) = (s[i], s[i + 1]);
        let (b0, b1) = (sa.ball.unwrap(), sb.ball.unwrap());

        let mut c = (V3::ZERO, 0u8, -1.0f32);
        let mut best_gap = f32::MAX;
        for snap in [sa, sb] {
            let (Some((car, hb)), Some(ball)) = (snap.cars.get(key), snap.ball.as_ref()) else { continue };
            if let Some((cp, lb, d)) = contact(pos(ball), car, hb) {
                let gap = d - BALL_RADIUS;
                if gap.abs() < best_gap {
                    best_gap = gap.abs();
                    c = (cp, region(cp, lb, hb), gap);
                }
            }
        }
        let p1 = predict(&b1, &self.surfaces);
        let p0 = predict(&b0, &self.surfaces);
        let (p, v0, v1, w0, w1) = (pos(&b0), vel(&b0), vel(&b1), spin(&b0), spin(&b1));
        let t = self.snaps.iter().find(|x| x.frame == f).map(|x| x.t).unwrap_or(sb.t);
        let mut row = vec![
            r(t, 100.0),
            player as f64,
            r(sb.t - sa.t, 1000.0),
            sb.frame as f64 - f as f64,
            r(p.x, 1.0),
            r(p.y, 1.0),
            r(p.z, 1.0),
            r(v0.x, 1.0),
            r(v0.y, 1.0),
            r(v0.z, 1.0),
            r(w0.x, 1.0),
            r(w0.y, 1.0),
            r(w0.z, 1.0),
            r(v1.x, 1.0),
            r(v1.y, 1.0),
            r(v1.z, 1.0),
            r(w1.x, 1.0),
            r(w1.y, 1.0),
            r(w1.z, 1.0),
            r(c.0.x, 1.0),
            r(c.0.y, 1.0),
            r(c.0.z, 1.0),
            c.1 as f64,
            r(c.2, 1.0),
        ];
        for pr in [p1, p0] {
            row.extend([pr.kind as f64, r(pr.at.x, 1.0), r(pr.at.y, 1.0), r(pr.at.z, 1.0), r(pr.t, 100.0), pr.bounces as f64]);
        }
        self.rows.push(row);
    }

    pub fn json(&self) -> Value {
        let mut rows = self.rows.clone();
        rows.sort_by(|a, b| a[0].total_cmp(&b[0]));
        json!({
            "columns": [
                "t", "player", "dt", "lag",
                "bx", "by", "bz", "vx0", "vy0", "vz0", "wx0", "wy0", "wz0",
                "vx1", "vy1", "vz1", "wx1", "wy1", "wz1",
                "cx", "cy", "cz", "region", "gap",
                "p1_kind", "p1_x", "p1_y", "p1_z", "p1_t", "p1_bounces",
                "p0_kind", "p0_x", "p0_y", "p0_z", "p0_t", "p0_bounces",
            ],
            "regions": ["unknown", "nose", "roof", "side", "underside", "back", "corner"],
            "rows": rows,
        })
    }
}
