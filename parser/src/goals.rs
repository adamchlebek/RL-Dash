//! Per-goal shot physics (`goal_detail`): how the scoring strike was hit, what
//! the ball did between the strike and the goal line (bounces, walls, posts,
//! deflections), where and how fast it crossed the line, and where every
//! defender was. Built from one extra frame pass that only samples the few
//! seconds around each goal.
//!
//! Coordinates are world space (blue / team 0 defends −y). Team 0 scores on +y.

use std::collections::BTreeMap;

use serde_json::{json, Value};
use subtr_actor::{Collector, ProcessorView, ReplayProcessor, SubtrActorResult, TimeAdvance};

const GOAL_LINE: f32 = 5120.0;
const GOAL_HALF_WIDTH: f32 = 892.755;
const GOAL_HEIGHT: f32 = 642.775;
const BALL_RADIUS: f32 = 92.75;
const SIDE_WALL: f32 = 4096.0;
const CEILING: f32 = 2044.0;
/// Seconds of context kept before the strike (incoming ball, bounces).
const PRE_STRIKE: f32 = 1.5;
/// Fallback strike time when a goal has no scorer touch.
const NO_STRIKE_LOOKBACK: f32 = 2.0;
/// Frames this close to a touch are the touch's doing, not a bounce.
const TOUCH_GUARD: f32 = 0.08;

type V3 = [f32; 3];

fn sub(a: V3, b: V3) -> V3 {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
fn len(a: V3) -> f32 {
    (a[0] * a[0] + a[1] * a[1] + a[2] * a[2]).sqrt()
}
fn len2(a: V3) -> f32 {
    (a[0] * a[0] + a[1] * a[1]).sqrt()
}
fn v3(v: boxcars::Vector3f) -> V3 {
    [v.x, v.y, v.z]
}
fn r(v: f32) -> f64 {
    (v as f64).round()
}
fn r2(v: f32) -> f64 {
    (v as f64 * 100.0).round() / 100.0
}
fn rv(v: V3) -> Value {
    json!([r(v[0]), r(v[1]), r(v[2])])
}
/// Angle between two vectors in degrees (0 when either is tiny).
fn angle(a: V3, b: V3) -> f32 {
    let (la, lb) = (len(a), len(b));
    if la < 1.0 || lb < 1.0 {
        return 0.0;
    }
    let c = ((a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (la * lb)).clamp(-1.0, 1.0);
    c.acos().to_degrees()
}
fn pass_json(p: (f32, f32, f32, f32, f32, f32)) -> Value {
    json!({ "xy": r(p.0), "dz": r(p.1), "dt": r2(p.2), "car_z": r(p.3), "ball_z": r(p.4), "goal_dist": r(p.5) })
}
fn angle2(a: V3, b: V3) -> f32 {
    angle([a[0], a[1], 0.0], [b[0], b[1], 0.0])
}

#[derive(Clone)]
struct Body {
    pos: V3,
    vel: V3,
}

struct Sample {
    time: f32,
    ball: Option<Body>,
    /// (player id JSON, is_team_0, body)
    players: Vec<(Value, bool, Body)>,
}

struct GoalSampler {
    windows: Vec<(f32, f32)>,
    samples: BTreeMap<usize, Sample>,
}

impl Collector for GoalSampler {
    fn process_frame(
        &mut self,
        processor: &dyn ProcessorView,
        _frame: &boxcars::Frame,
        frame_number: usize,
        current_time: f32,
    ) -> SubtrActorResult<TimeAdvance> {
        if !self.windows.iter().any(|(s, e)| current_time >= *s && current_time <= *e) {
            return Ok(TimeAdvance::NextFrame);
        }
        let body = |rb: boxcars::RigidBody| Body {
            pos: v3(rb.location),
            vel: rb.linear_velocity.map(v3).unwrap_or([0.0; 3]),
        };
        let ball = processor
            .get_velocity_applied_ball_rigid_body(current_time)
            .or_else(|_| processor.get_normalized_ball_rigid_body())
            .ok()
            .map(body);
        let ids: Vec<_> = processor.iter_player_ids_in_order().cloned().collect();
        let mut players = vec![];
        for id in ids {
            let Ok(rb) = processor
                .get_velocity_applied_player_rigid_body(&id, current_time)
                .or_else(|_| processor.get_normalized_player_rigid_body(&id))
            else {
                continue;
            };
            if rb.location.x == 0.0 && rb.location.y == 0.0 {
                continue;
            }
            let Ok(team0) = processor.get_player_is_team_0(&id) else { continue };
            players.push((serde_json::to_value(&id).unwrap_or(Value::Null), team0, body(rb)));
        }
        self.samples.insert(frame_number, Sample { time: current_time, ball, players });
        Ok(TimeAdvance::NextFrame)
    }
}

struct Goal {
    index: usize,
    time: f32,
    team0: bool,
    scorer: Value,
    strike_time: f32,
    strike_frame: Option<usize>,
    strike_touch_id: Option<u64>,
}

struct Touch {
    time: f32,
    player: Value,
    team0: bool,
}

fn f(v: &Value, k: &str) -> Option<f32> {
    v.get(k).and_then(Value::as_f64).map(|x| x as f32)
}

/// `goal_detail`: one entry per `core.goal_context` goal (same order).
pub fn goal_detail(replay: &boxcars::Replay, modules: Option<&Value>) -> Result<Value, String> {
    let core = modules.and_then(|m| m.get("core"));
    let goals: Vec<Goal> = core
        .and_then(|c| c.get("goal_context"))
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .enumerate()
        .map(|(index, g)| {
            let time = f(g, "time").unwrap_or(0.0);
            let st = g.get("scorer_last_touch").filter(|t| !t.is_null());
            Goal {
                index,
                time,
                team0: g.get("scoring_team_is_team_0").and_then(Value::as_bool).unwrap_or(true),
                scorer: g.get("scorer").cloned().unwrap_or(Value::Null),
                strike_time: st.and_then(|t| f(t, "time")).unwrap_or(time - NO_STRIKE_LOOKBACK),
                strike_frame: st.and_then(|t| t.get("frame")).and_then(Value::as_u64).map(|x| x as usize),
                strike_touch_id: st.and_then(|t| t.get("touch_id")).and_then(Value::as_u64),
            }
        })
        .collect();
    if goals.is_empty() {
        return Ok(json!([]));
    }
    let touches: Vec<Touch> = modules
        .and_then(|m| m.pointer("/touch/events"))
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .map(|t| Touch {
            time: f(t, "time").unwrap_or(0.0),
            player: t.get("player").cloned().unwrap_or(Value::Null),
            team0: t.get("is_team_0").and_then(Value::as_bool).unwrap_or(false),
        })
        .collect();

    let mut sampler = GoalSampler {
        windows: goals.iter().map(|g| (g.strike_time - PRE_STRIKE, g.time + 0.05)).collect(),
        samples: BTreeMap::new(),
    };
    {
        let mut processor = ReplayProcessor::new(replay).map_err(|e| format!("goal processor: {}", e.variant))?;
        processor.process(&mut sampler).map_err(|e| format!("goal frames: {}", e.variant))?;
    }
    let samples: Vec<&Sample> = sampler.samples.values().filter(|s| s.ball.is_some()).collect();

    Ok(Value::Array(goals.iter().map(|g| one_goal(g, &samples, &touches)).collect()))
}

fn one_goal(g: &Goal, samples: &[&Sample], touches: &[Touch]) -> Value {
    let sgn = if g.team0 { 1.0 } else { -1.0 };
    let goal_center: V3 = [0.0, sgn * GOAL_LINE, GOAL_HEIGHT / 2.0];
    let ball = |s: &Sample| s.ball.clone().unwrap();
    let win: Vec<&Sample> = samples
        .iter()
        .copied()
        .filter(|s| s.time >= g.strike_time - PRE_STRIKE && s.time <= g.time + 0.05)
        .collect();
    if win.is_empty() {
        return json!({ "goal_index": g.index, "missing": true });
    }
    let near_touch = |t: f32| touches.iter().any(|x| (x.time - t).abs() <= TOUCH_GUARD);

    // ── strike ──
    let before: Vec<&Sample> = win.iter().copied().filter(|s| s.time < g.strike_time - 0.005).collect();
    let after: Vec<&Sample> = win.iter().copied().filter(|s| s.time > g.strike_time + 0.005).collect();
    let at = win
        .iter()
        .copied()
        .min_by(|a, b| (a.time - g.strike_time).abs().total_cmp(&(b.time - g.strike_time).abs()))
        .unwrap();
    let strike_ball = ball(at).pos;
    let vin = before.last().map(|s| ball(s).vel).unwrap_or([0.0; 3]);
    // Outgoing: fastest sample in the first ~0.15 s (the hit can take a frame to show up).
    let vout = after
        .iter()
        .take_while(|s| s.time <= g.strike_time + 0.15)
        .map(|s| ball(s).vel)
        .max_by(|a, b| len(*a).total_cmp(&len(*b)))
        .or_else(|| after.first().map(|s| ball(s).vel))
        .unwrap_or([0.0; 3]);
    // A ball poked in on the goal frame has no outgoing sample; keep its incoming speed.
    let vout = if len(vout) > 1.0 { vout } else { vin };
    let launch_deg = vout[2].atan2(len2(vout)).to_degrees();
    // Did the ball bounce off the floor in the 0.7 s before it was struck?
    let mut bounce_before: Option<f32> = None;
    for w in before.windows(2) {
        let (a, b) = (ball(w[0]), ball(w[1]));
        if b.pos[2] < BALL_RADIUS + 50.0 && a.vel[2] < -150.0 && b.vel[2] > 50.0 && g.strike_time - w[1].time <= 0.7 && !near_touch(w[1].time) {
            bounce_before = Some(g.strike_time - w[1].time);
        }
    }
    let shooter = at.players.iter().find(|p| p.0 == g.scorer).map(|p| p.2.clone());

    // ── flight: strike → line ──
    let mut cross: Option<(f32, V3, V3)> = None; // (time, pos, vel)
    let mut prev: Option<&Sample> = None;
    for s in &after {
        let b = ball(s);
        if let Some(p) = prev {
            let a = ball(p);
            let (ya, yb) = (sgn * a.pos[1], sgn * b.pos[1]);
            if ya < GOAL_LINE && yb >= GOAL_LINE {
                let k = ((GOAL_LINE - ya) / (yb - ya)).clamp(0.0, 1.0);
                let lerp = |u: V3, v: V3| [u[0] + (v[0] - u[0]) * k, u[1] + (v[1] - u[1]) * k, u[2] + (v[2] - u[2]) * k];
                cross = Some((p.time + (s.time - p.time) * k, lerp(a.pos, b.pos), lerp(a.vel, b.vel)));
                break;
            }
        }
        prev = Some(s);
    }
    // The ball freezes on the goal frame, so a crossing interpolated against it
    // takes the speed from the frame before.
    let speed_out_fallback = vout;
    let (line_t, line_pos, mut line_vel) = cross.unwrap_or_else(|| {
        if sgn * strike_ball[1] >= GOAL_LINE - BALL_RADIUS * 2.0 {
            // Poked in from on the line: the strike is the crossing.
            (g.strike_time, [strike_ball[0], sgn * GOAL_LINE, strike_ball[2]], speed_out_fallback)
        } else {
            let s = after.last().copied().unwrap_or(at);
            (s.time, ball(s).pos, ball(s).vel)
        }
    });
    if len(line_vel) < 1.0 {
        line_vel = after
            .iter()
            .rev()
            .map(|s| ball(s).vel)
            .find(|v| len(*v) > 1.0)
            .unwrap_or(speed_out_fallback);
    }

    let flight: Vec<&Sample> = after.iter().copied().filter(|s| s.time <= line_t + 0.001).collect();

    let (mut ground, mut walls, mut backboard, mut ceiling, mut post, mut bar) = (0, 0, 0, 0, false, false);
    let mut rolling = 0usize;
    let mut apex: f32 = strike_ball[2];
    let mut path = 0.0f32;
    let mut first_bounce: Option<f32> = None;
    for w in flight.windows(2) {
        let (a, b) = (ball(w[0]), ball(w[1]));
        apex = apex.max(b.pos[2]);
        path += len(sub(b.pos, a.pos));
        if b.pos[2] < BALL_RADIUS + 10.0 && b.vel[2].abs() < 80.0 {
            rolling += 1;
        }
        if near_touch(w[1].time) || near_touch(w[0].time) {
            continue;
        }
        let deep = sgn * b.pos[1];
        if b.pos[2] < BALL_RADIUS + 50.0 && a.vel[2] < -150.0 && b.vel[2] > 50.0 {
            ground += 1;
            first_bounce.get_or_insert(w[1].time - g.strike_time);
        } else if b.pos[0].abs() > SIDE_WALL - 250.0 && a.vel[0].signum() != b.vel[0].signum() && a.vel[0].abs() > 150.0 {
            walls += 1;
        } else if deep > GOAL_LINE - 250.0
            && (b.pos[2] > GOAL_HEIGHT || b.pos[0].abs() > GOAL_HALF_WIDTH + 100.0)
            && a.vel[1] * sgn > 150.0
            && b.vel[1] * sgn < 0.0
        {
            backboard += 1;
        } else if b.pos[2] > CEILING - 250.0 && a.vel[2] > 100.0 && b.vel[2] < 0.0 {
            ceiling += 1;
        } else if deep > GOAL_LINE - 300.0 && b.pos[0].abs() < GOAL_HALF_WIDTH + 150.0 {
            // Frame of the goal frame: bar from below, or a post knocking it sideways.
            if b.pos[2] > GOAL_HEIGHT - BALL_RADIUS - 120.0 && a.vel[2] > 100.0 && b.vel[2] < -50.0 {
                bar = true;
            } else if b.pos[0].abs() > GOAL_HALF_WIDTH - BALL_RADIUS - 150.0 && angle2(a.vel, b.vel) > 20.0 && len2(a.vel) > 300.0 {
                post = true;
            }
        }
    }
    let flight_secs = (line_t - g.strike_time).max(0.0);
    let after_touches: Vec<Value> = touches
        .iter()
        .filter(|t| t.time > g.strike_time + 0.01 && t.time <= line_t + 0.05)
        .map(|t| json!({ "player": t.player, "is_team_0": t.team0, "dt": r2(t.time - g.strike_time) }))
        .collect();

    // ── defenders ──
    let at_line = flight.last().copied().unwrap_or(at);
    let left_post: [f32; 2] = [-GOAL_HALF_WIDTH, sgn * GOAL_LINE];
    let right_post: [f32; 2] = [GOAL_HALF_WIDTH, sgn * GOAL_LINE];
    let in_tri = |p: [f32; 2]| {
        let s = [strike_ball[0], strike_ball[1]];
        let cross = |o: [f32; 2], a: [f32; 2], b: [f32; 2]| (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
        let d1 = cross(s, left_post, p);
        let d2 = cross(left_post, right_post, p);
        let d3 = cross(right_post, s, p);
        let neg = d1 < 0.0 || d2 < 0.0 || d3 < 0.0;
        let pos = d1 > 0.0 || d2 > 0.0 || d3 > 0.0;
        !(neg && pos)
    };
    let defenders: Vec<Value> = at
        .players
        .iter()
        .filter(|p| p.1 != g.team0)
        .map(|(pid, _, body)| {
            let line_body = at_line.players.iter().find(|q| &q.0 == pid).map(|q| q.2.clone());
            // Frame by frame through the flight (plus a beat before the strike, when
            // keepers jump early): nearest 3D approach, nearest horizontal pass-by
            // and the car height there, peak height, and how hard they drove at the ball.
            let mut closest = f32::MAX;
            // (xy, car z − ball z, dt, car z, ball z, car distance to goal)
            let mut pass: Option<(f32, f32, f32, f32, f32, f32)> = None;
            let mut pass_ab: Option<(f32, f32, f32, f32, f32, f32)> = None; // same, after the first bounce
            let mut max_z = body.pos[2];
            let mut max_vz: f32 = 0.0;
            let mut toward: f32 = 0.0;
            for s in win.iter().filter(|s| s.time >= g.strike_time - 0.3 && s.time <= line_t + 0.001) {
                let Some(car) = s.players.iter().find(|q| &q.0 == pid).map(|q| &q.2) else { continue };
                let b = ball(s);
                max_z = max_z.max(car.pos[2]);
                max_vz = max_vz.max(car.vel[2]);
                if s.time < g.strike_time {
                    continue;
                }
                let d = sub(b.pos, car.pos);
                closest = closest.min(len(d));
                let dl = len(d).max(1.0);
                toward = toward.max((car.vel[0] * d[0] + car.vel[1] * d[1] + car.vel[2] * d[2]) / dl);
                let xy = len2(d);
                let here = (xy, car.pos[2] - b.pos[2], s.time - g.strike_time, car.pos[2], b.pos[2], len2(sub(car.pos, goal_center)));
                if pass.map_or(true, |p| xy < p.0) {
                    pass = Some(here);
                }
                if first_bounce.is_some_and(|fb| here.2 > fb) && pass_ab.map_or(true, |p| xy < p.0) {
                    pass_ab = Some(here);
                }
            }
            let touched = touches.iter().any(|t| &t.player == pid && t.time > g.strike_time + 0.01 && t.time <= line_t + 0.05);
            let goalward = sgn * body.pos[1];
            json!({
                "player": pid,
                "at_strike": rv(body.pos),
                "at_line": line_body.as_ref().map(|b| rv(b.pos)),
                "speed": r(len(body.vel)),
                "goal_dist": r(len2(sub(body.pos, goal_center))),
                "in_goal": goalward > GOAL_LINE - 300.0 && body.pos[0].abs() < GOAL_HALF_WIDTH + 150.0,
                "in_lane": in_tri([body.pos[0], body.pos[1]]),
                "goal_side": goalward > sgn * strike_ball[1],
                "closest": if closest == f32::MAX { Value::Null } else { json!(r(closest)) },
                "pass": pass.map(pass_json),
                "pass_after_bounce": pass_ab.map(pass_json),
                "max_z": r(max_z),
                "max_vz": r(max_vz),
                "toward": r(toward),
                "touched": touched,
            })
        })
        .collect();

    json!({
        "goal_index": g.index,
        "strike": {
            "time": r2(g.strike_time),
            "frame": g.strike_frame,
            "touch_id": g.strike_touch_id,
            "ball": rv(strike_ball),
            "speed_in": r(len(vin)),
            "speed_out": r(len(vout)),
            "vz_in": r(vin[2]),
            "turn": r(angle(vin, vout)),
            "launch": r(launch_deg),
            "bounce_before": bounce_before.map(r2),
            "car": shooter.as_ref().map(|b| rv(b.pos)),
            "car_speed": shooter.as_ref().map(|b| r(len(b.vel))),
            "dist": r(len2(sub(strike_ball, goal_center))),
        },
        "flight": {
            "secs": r2(flight_secs),
            "apex": r(apex),
            "path": r(path),
            "ground_bounces": ground,
            "first_bounce": first_bounce.map(r2),
            "wall_bounces": walls,
            "backboard": backboard,
            "ceiling": ceiling,
            "post": post,
            "bar": bar,
            "rolling": if flight.len() > 1 { r2(rolling as f32 / (flight.len() - 1) as f32) } else { 0.0 },
            "touches_after": after_touches,
        },
        "line": {
            "time": r2(line_t),
            "pos": rv(line_pos),
            "speed": r(len(line_vel)),
            "vz": r(line_vel[2]),
            "angle": r(line_vel[0].atan2(line_vel[1] * sgn).to_degrees()),
            "crossed": cross.is_some(),
        },
        "defenders": defenders,
    })
}
