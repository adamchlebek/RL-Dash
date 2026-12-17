//! Events read straight from the replay's attribute stream (output key
//! `game_events`, v5+), fed every replay frame from the same processor pass as
//! the 15 Hz track. Everything here is what the GAME replicated, not an
//! estimate, unless a column says otherwise.
//!
//! Attributes replicate when they change, and the whole actor is re-sent at
//! spawn and at keyframes (~every 10 s), so every value is diffed against the
//! previous value for the same actor, and a value arriving in the frame its
//! actor spawned is a baseline, never an event.
//!
//! Player columns are roster indices (same order as `track.players`,
//! `car_events.players` and `players_meta`); −1 = not resolvable. Times are
//! replay seconds (the clock every other event uses). Lists (columns in
//! `columns`):
//!  - `counters`   [t, player, kind, delta]: every change of one of the game's
//!                 own scoreboard counters (`TAGame.PRI_TA:BallTouches`,
//!                 `Match*`, …; `kind` indexes `counter_kinds`, snake_case
//!                 names as in `players_meta[].game_stats`). MatchScore is in
//!                 `score`. Timing (16 demo games, vs our touches): touch-type
//!                 counters move on the touch frame (ball_touches, aerial_hits,
//!                 saves, epic_saves, bicycle_hits, first_touches: 82–94 %
//!                 within one frame); outcome counters move when the game
//!                 decides: shots, centers, clears, crossbar_hits, goals,
//!                 assists 0.5–3.5 s after the touch, flip_resets ~3 s after
//!                 the reset (see `flip_resets`).
//!  - `score`      [t, player, delta]: `TAGame.PRI_TA:MatchScore` changes
//!                 (+2 touch, +10 center/shot, +20 clear, +50 save/assist,
//!                 +75 epic save, +100 goal, goal bonuses, …).
//!  - `possession` [t, team, kickoff]: `TAGame.Ball_TA:HitTeamNum` changes =
//!                 the team that last touched the ball flipped (team 0/1);
//!                 kickoff = 1 for the first touch after a kickoff.
//!  - `goals`      [t, x, y, z, scorer, team]: the ball's goal explosion
//!                 (`TAGame.Ball_TA:ReplicatedExplosionDataExtended`, falling
//!                 back to `…ExplosionData`): the game's own goal point (uu,
//!                 ball centre when the goal registered), scorer from the
//!                 explosion's instigator (car or PRI), team = scoring team
//!                 (from the goal side: +y = team 0 scored).
//!  - `bumps`      [t, a, b, same_team, a_speed, b_speed, a_boost, b_boost,
//!                 a_closing, b_closing, exact]: `TAGame.PRI_TA:CarTouches`
//!                 increments (both cars increment on the same frame) paired
//!                 into contacts. Speeds and closing speeds (velocity
//!                 component toward the other car, uu/s) are from the frame
//!                 before the contact replicated; `a` is the car that was
//!                 driving into the other harder. exact = 1 when both counters
//!                 moved within one frame, 0 when one side was paired with the
//!                 nearest car (< 500 uu) instead.
//!  - `air_resets` [t, player, x, y, z, surface]: a car's
//!                 `CarComponent_AirActivate_TA:AirActivateCount` (boost,
//!                 dodge or double-jump component) dropping back to 0, i.e.
//!                 the game re-armed its in-air actions: a landing after a
//!                 flight in which boost/dodge/double jump was used in the
//!                 air (flights that used none of them don't show up).
//!                 Resets within 0.2 s are merged. surface = our wheel-contact
//!                 estimate at that frame (0 floor, 1 wall/ramp/ceiling,
//!                 2 not on a surface per the estimate).
//!  - `double_jumps` [t, player, ix, iy, iz]:
//!                 `CarComponent_DoubleJump_TA:DoubleJumpImpulse`, the exact
//!                 world-frame impulse the game applied (≈525 along the roof;
//!                 the horizontal part shows a tilted/directional double jump).
//!  - `kickoffs`   [go_t, countdown_t, first_touch_t, first_team,
//!                 first_player, round]: `GameEvent_TA:ReplicatedRoundCountDownNumber`
//!                 3 (countdown_t) → 0 (go_t, cars released), then
//!                 `GameEvent_Soccar_TA:bBallHasBeenHit` (first_touch_t) with
//!                 the team from HitTeamNum and the player from the
//!                 `MatchFirstTouches` counter (−1 if not replicated).
//!  - `distracted` [player, start, end]: `TAGame.PRI_TA:bIsDistracted`
//!                 intervals (menu open / tabbed out); end = last frame if
//!                 never cleared.
//!  - `demos`      [t, attacker, victim, victim_boost, attacker_speed,
//!                 victim_speed, x, y, z, respawn_t]: subtr-actor's demolish
//!                 events plus the victim's boost just before (0–100) and the
//!                 time the victim's new car spawned (−1 if not seen).
//!  - `flip_resets` [t, player, x, y, z]: `TAGame.Car_TA:DodgesRefreshedCounter`
//!                 increments (the game refreshed the car's dodge in the air:
//!                 a real flip reset), via subtr-actor.
//! Per player (merged into `players_meta[].input` by lib.rs): the raw
//! `Vehicle_TA:ReplicatedSteer` / `ReplicatedThrottle` bytes, see `input_json`.

use std::collections::{HashMap, HashSet};

use boxcars::Attribute;
use serde_json::{json, Value};
use subtr_actor::{ArenaGeometry, PlayerId, ProcessorView};

use crate::plays::wheel_contact;

#[derive(Clone, Copy, PartialEq)]
enum A {
    UniqueId,
    Name,
    Counter(usize),
    Score,
    Distracted,
    PawnPri,
    CompVehicle,
    AirActivate,
    DoubleJumpImpulse,
    HitTeam,
    ExplosionExt,
    Explosion,
    CountDown,
    BallHit,
    RoundNum,
    Steer,
    Throttle,
}

/// Roster-ordered player key (JSON of the remote id) → index.
fn key_of(id: &PlayerId) -> String {
    serde_json::to_value(id).map(|v| v.to_string()).unwrap_or_default()
}

fn r(v: f32, scale: f64) -> f64 {
    (v as f64 * scale).round() / scale
}

#[derive(Default)]
struct Kickoff {
    go: f32,
    countdown: f32,
    first_touch: Option<f32>,
    first_team: i32,
    first_player: i32,
    round: i32,
}

pub struct Stream {
    arena: ArenaGeometry,
    /// Object id → the attribute it is, if we read it.
    attr: Vec<Option<A>>,
    explosion_scale: f32,
    counter_kinds: Vec<String>,
    first_touch_kind: Option<usize>,
    car_touch_kind: Option<usize>,
    roster: HashMap<String, usize>,
    names: HashMap<String, usize>,
    teams: Vec<bool>,
    pri_player: HashMap<i32, usize>,
    car_pri: HashMap<i32, i32>,
    comp_car: HashMap<i32, i32>,
    prev: HashMap<(i32, i32), i32>,
    prev_bool: HashMap<(i32, i32), bool>,
    prev_vec: HashMap<(i32, i32), [f32; 3]>,
    ball_explosion_done: HashSet<i32>,
    last_goal: f32,
    // Per-player state.
    last_boost: Vec<f32>,
    /// Each player's car on the previous frame (contact velocities are read
    /// from here: by the frame a contact replicates, the cars have bounced).
    last_rb: Vec<Option<boxcars::RigidBody>>,
    distracted_since: Vec<Option<f32>>,
    last_air_reset: Vec<f32>,
    /// CarTouches increments still waiting for their partner: (time, player).
    pending_bump: Vec<(f32, usize)>,
    steer: Vec<[u32; 256]>,
    throttle: Vec<[u32; 256]>,
    open_demos: Vec<(usize, usize)>,
    kickoff: Option<Kickoff>,
    last_time: f32,
    // Outputs.
    pub counters: Vec<[f64; 4]>,
    pub score: Vec<[f64; 3]>,
    pub possession: Vec<[f64; 3]>,
    pub goals: Vec<[f64; 6]>,
    pub bumps: Vec<[f64; 11]>,
    pub air_resets: Vec<[f64; 6]>,
    pub double_jumps: Vec<[f64; 5]>,
    pub kickoffs: Vec<[f64; 6]>,
    pub distracted: Vec<[f64; 3]>,
    pub demos: Vec<[f64; 10]>,
    pub flip_resets: Vec<[f64; 5]>,
}

impl Stream {
    pub fn new(replay: &boxcars::Replay, arena: ArenaGeometry, roster: &[(Value, bool, Value)]) -> Self {
        let mut counter_kinds: Vec<String> = vec![];
        let attr: Vec<Option<A>> = replay
            .objects
            .iter()
            .map(|o| {
                Some(match o.as_str() {
                    "Engine.PlayerReplicationInfo:UniqueId" => A::UniqueId,
                    "Engine.PlayerReplicationInfo:PlayerName" => A::Name,
                    "TAGame.PRI_TA:MatchScore" => A::Score,
                    "TAGame.PRI_TA:bIsDistracted" => A::Distracted,
                    "Engine.Pawn:PlayerReplicationInfo" => A::PawnPri,
                    "TAGame.CarComponent_TA:Vehicle" => A::CompVehicle,
                    "TAGame.CarComponent_AirActivate_TA:AirActivateCount" => A::AirActivate,
                    "TAGame.CarComponent_DoubleJump_TA:DoubleJumpImpulse" => A::DoubleJumpImpulse,
                    "TAGame.Ball_TA:HitTeamNum" => A::HitTeam,
                    "TAGame.Ball_TA:ReplicatedExplosionDataExtended" => A::ExplosionExt,
                    "TAGame.Ball_TA:ReplicatedExplosionData" => A::Explosion,
                    "TAGame.GameEvent_TA:ReplicatedRoundCountDownNumber" => A::CountDown,
                    "TAGame.GameEvent_Soccar_TA:bBallHasBeenHit" => A::BallHit,
                    "TAGame.GameEvent_Soccar_TA:RoundNum" => A::RoundNum,
                    "TAGame.Vehicle_TA:ReplicatedSteer" => A::Steer,
                    "TAGame.Vehicle_TA:ReplicatedThrottle" => A::Throttle,
                    n => {
                        let k = crate::meta::counter_key(n)?;
                        if k == "score" {
                            return None;
                        }
                        counter_kinds.push(k);
                        A::Counter(counter_kinds.len() - 1)
                    }
                })
            })
            .collect();
        let pos = |name: &str| counter_kinds.iter().position(|k| k == name);
        let n = roster.len();
        Self {
            arena,
            first_touch_kind: pos("first_touches"),
            car_touch_kind: pos("car_touches"),
            attr,
            // Explosion locations are decoded as compressed vectors (÷100 on net version ≥ 7).
            explosion_scale: if replay.net_version.unwrap_or(0) >= 7 { 100.0 } else { 1.0 },
            counter_kinds,
            roster: roster.iter().enumerate().map(|(i, (pid, _, _))| (pid.to_string(), i)).collect(),
            names: roster.iter().enumerate().filter_map(|(i, (_, _, name))| Some((name.as_str()?.to_string(), i))).collect(),
            teams: roster.iter().map(|(_, t, _)| *t).collect(),
            pri_player: HashMap::new(),
            car_pri: HashMap::new(),
            comp_car: HashMap::new(),
            prev: HashMap::new(),
            prev_bool: HashMap::new(),
            prev_vec: HashMap::new(),
            ball_explosion_done: HashSet::new(),
            last_goal: f32::MIN,
            last_boost: vec![0.0; n],
            last_rb: vec![None; n],
            distracted_since: vec![None; n],
            last_air_reset: vec![f32::MIN; n],
            pending_bump: vec![],
            steer: vec![[0; 256]; n],
            throttle: vec![[0; 256]; n],
            open_demos: vec![],
            kickoff: None,
            last_time: 0.0,
            counters: vec![],
            score: vec![],
            possession: vec![],
            goals: vec![],
            bumps: vec![],
            air_resets: vec![],
            double_jumps: vec![],
            kickoffs: vec![],
            distracted: vec![],
            demos: vec![],
            flip_resets: vec![],
        }
    }

    fn player_of_car(&self, car: i32) -> Option<usize> {
        self.car_pri.get(&car).and_then(|p| self.pri_player.get(p)).copied()
    }

    fn player_of_comp(&self, comp: i32) -> Option<usize> {
        self.comp_car.get(&comp).and_then(|c| self.player_of_car(*c))
    }

    /// Change since the previous value for (actor, attribute); None = no change, or a
    /// baseline (first value of an actor in its spawn frame). PRI counters are keyed by
    /// player instead of actor, so a re-created PRI (rejoin, end-of-match re-spawn)
    /// continues from the player's last value instead of swallowing a change.
    fn int_delta(&mut self, actor: i32, obj: i32, v: i32, spawned: bool) -> Option<i32> {
        let key = self.pri_player.get(&actor).map(|p| -1 - *p as i32).unwrap_or(actor);
        let p = self.prev.insert((key, obj), v);
        if spawned && p.is_none() {
            return None;
        }
        let d = v - p.unwrap_or(0);
        (d != 0).then_some(d)
    }

    fn finish_kickoff(&mut self) {
        if let Some(k) = self.kickoff.take() {
            self.kickoffs.push([
                r(k.go, 100.0),
                r(k.countdown, 100.0),
                k.first_touch.map(|t| r(t, 100.0)).unwrap_or(-1.0),
                k.first_team as f64,
                k.first_player as f64,
                k.round as f64,
            ]);
        }
    }

    pub fn frame(&mut self, processor: &dyn ProcessorView, frame: &boxcars::Frame, now: f32) {
        self.last_time = now;
        let ids: Vec<PlayerId> = processor.iter_player_ids_in_order().cloned().collect();
        let id_of: HashMap<usize, &PlayerId> = ids.iter().filter_map(|id| Some((*self.roster.get(&key_of(id))?, id))).collect();
        let rb_of = |i: usize| id_of.get(&i).and_then(|id| processor.get_normalized_player_rigid_body(id).ok()).filter(|rb| !(rb.location.x == 0.0 && rb.location.y == 0.0));

        let spawned: HashSet<i32> = frame.new_actors.iter().map(|a| a.actor_id.0).collect();
        // Actor ids are recycled: forget everything about a deleted or (re)spawned actor.
        let gone: HashSet<i32> = frame.deleted_actors.iter().map(|a| a.0).chain(spawned.iter().copied()).collect();
        if !gone.is_empty() {
            for a in frame.deleted_actors.iter().map(|a| a.0) {
                self.car_pri.remove(&a);
                self.comp_car.remove(&a);
                self.pri_player.remove(&a);
            }
            self.prev.retain(|k, _| !gone.contains(&k.0));
            self.prev_bool.retain(|k, _| !gone.contains(&k.0));
            self.prev_vec.retain(|k, _| !gone.contains(&k.0));
            self.ball_explosion_done.retain(|a| !gone.contains(a));
        }
        // PRI identities first: a (re)spawned PRI's counters arrive in the same frame as its UniqueId.
        for u in &frame.updated_actors {
            if let (Some(Some(A::UniqueId)), Attribute::UniqueId(uid)) = (self.attr.get(u.object_id.0 as usize), &u.attribute) {
                if let Some(i) = self.roster.get(&key_of(&uid.remote_id)) {
                    self.pri_player.insert(u.actor_id.0, *i);
                }
            }
        }
        let mut car_touch_now: Vec<usize> = vec![];
        let mut first_touch_player: Option<usize> = None;
        for u in &frame.updated_actors {
            let Some(Some(kind)) = self.attr.get(u.object_id.0 as usize).copied() else { continue };
            let actor = u.actor_id.0;
            let obj = u.object_id.0;
            let is_new = spawned.contains(&actor);
            match (kind, &u.attribute) {
                (A::UniqueId, Attribute::UniqueId(uid)) => {
                    if let Some(i) = self.roster.get(&key_of(&uid.remote_id)) {
                        self.pri_player.insert(actor, *i);
                    }
                }
                (A::Name, Attribute::String(s)) => {
                    if !self.pri_player.contains_key(&actor) {
                        if let Some(i) = self.names.get(s) {
                            self.pri_player.insert(actor, *i);
                        }
                    }
                }
                (A::PawnPri, Attribute::ActiveActor(a)) if a.active => {
                    let fresh = self.car_pri.get(&actor) != Some(&a.actor.0);
                    self.car_pri.insert(actor, a.actor.0);
                    // A new car for a demolished player = respawn.
                    if fresh {
                        if let Some(p) = self.pri_player.get(&a.actor.0).copied() {
                            if let Some(k) = self.open_demos.iter().position(|(_, v)| *v == p) {
                                let (row, _) = self.open_demos.remove(k);
                                self.demos[row][9] = r(now, 100.0);
                            }
                        }
                    }
                }
                (A::CompVehicle, Attribute::ActiveActor(a)) if a.active => {
                    self.comp_car.insert(actor, a.actor.0);
                }
                (A::Counter(k), Attribute::Int(v)) => {
                    let Some(d) = self.int_delta(actor, obj, *v, is_new) else { continue };
                    let p = self.pri_player.get(&actor).copied();
                    self.counters.push([r(now, 100.0), p.map(|p| p as f64).unwrap_or(-1.0), k as f64, d as f64]);
                    if d > 0 && Some(k) == self.car_touch_kind {
                        if let Some(p) = p {
                            car_touch_now.push(p);
                        }
                    }
                    if d > 0 && Some(k) == self.first_touch_kind {
                        first_touch_player = p;
                    }
                }
                (A::Score, Attribute::Int(v)) => {
                    let Some(d) = self.int_delta(actor, obj, *v, is_new) else { continue };
                    let p = self.pri_player.get(&actor).map(|p| *p as f64).unwrap_or(-1.0);
                    self.score.push([r(now, 100.0), p, d as f64]);
                }
                (A::Distracted, Attribute::Boolean(b)) => {
                    let prev = self.prev_bool.insert((actor, obj), *b).unwrap_or(false);
                    let Some(p) = self.pri_player.get(&actor).copied() else { continue };
                    if *b && !prev {
                        self.distracted_since[p] = Some(now);
                    } else if !*b && prev {
                        if let Some(s) = self.distracted_since[p].take() {
                            self.distracted.push([p as f64, r(s, 100.0), r(now, 100.0)]);
                        }
                    }
                }
                (A::AirActivate, Attribute::Int(v)) => {
                    let prev = self.prev.insert((actor, obj), *v);
                    if is_new || *v != 0 || prev.unwrap_or(0) == 0 {
                        continue;
                    }
                    let Some(p) = self.player_of_comp(actor) else { continue };
                    if now - self.last_air_reset[p] < 0.2 {
                        continue;
                    }
                    self.last_air_reset[p] = now;
                    let (pos, surface) = match rb_of(p) {
                        Some(rb) => {
                            let s = match wheel_contact(&self.arena, &rb, false) {
                                Some(false) => 0.0,
                                Some(true) => 1.0,
                                None => 2.0,
                            };
                            ([rb.location.x, rb.location.y, rb.location.z], s)
                        }
                        None => ([0.0; 3], -1.0),
                    };
                    self.air_resets.push([r(now, 100.0), p as f64, r(pos[0], 1.0), r(pos[1], 1.0), r(pos[2], 1.0), surface]);
                }
                (A::DoubleJumpImpulse, Attribute::Location(l)) => {
                    let v = [l.x, l.y, l.z];
                    let prev = self.prev_vec.insert((actor, obj), v);
                    if (is_new && prev.is_none()) || prev == Some(v) {
                        continue;
                    }
                    let Some(p) = self.player_of_comp(actor) else { continue };
                    self.double_jumps.push([r(now, 100.0), p as f64, r(l.x, 10.0), r(l.y, 10.0), r(l.z, 10.0)]);
                }
                (A::HitTeam, Attribute::Byte(b)) => {
                    if self.int_delta(actor, obj, *b as i32 + 1, is_new).is_none() {
                        continue;
                    }
                    let mut kickoff = 0.0;
                    if let Some(k) = self.kickoff.as_mut() {
                        if k.first_team < 0 {
                            k.first_team = *b as i32;
                            k.first_touch.get_or_insert(now);
                            kickoff = 1.0;
                        }
                    }
                    self.possession.push([r(now, 100.0), *b as f64, kickoff]);
                }
                (A::ExplosionExt | A::Explosion, a) => {
                    let (ex, secondary) = match a {
                        Attribute::ExtendedExplosion(x) => (x.explosion, Some(x.secondary_actor.0)),
                        Attribute::Explosion(x) => (*x, None),
                        _ => continue,
                    };
                    // Once per goal: keyframes re-send it, and the ball actor can be
                    // (re)spawned in the very frame of a match-ending goal.
                    if !self.ball_explosion_done.insert(actor) || now - self.last_goal < 5.0 {
                        continue;
                    }
                    self.last_goal = now;
                    let s = self.explosion_scale;
                    let (x, y, z) = (ex.location.x * s, ex.location.y * s, ex.location.z * s);
                    let scorer = self
                        .player_of_car(ex.actor.0)
                        .or_else(|| self.pri_player.get(&ex.actor.0).copied())
                        .or_else(|| secondary.and_then(|a| self.pri_player.get(&a).copied().or_else(|| self.player_of_car(a))));
                    self.goals.push([
                        r(now, 100.0),
                        r(x, 1.0),
                        r(y, 1.0),
                        r(z, 1.0),
                        scorer.map(|p| p as f64).unwrap_or(-1.0),
                        if y > 0.0 { 0.0 } else { 1.0 },
                    ]);
                }
                (A::CountDown, Attribute::Int(v)) => {
                    let prev = self.prev.insert((actor, obj), *v);
                    if prev == Some(*v) {
                        continue;
                    }
                    if *v >= 3 {
                        self.finish_kickoff();
                        self.kickoff = Some(Kickoff { go: -1.0, countdown: now, first_team: -1, first_player: -1, round: -1, ..Default::default() });
                    } else if *v == 0 {
                        let k = self.kickoff.get_or_insert(Kickoff { go: -1.0, countdown: -1.0, first_team: -1, first_player: -1, round: -1, ..Default::default() });
                        if k.go < 0.0 {
                            k.go = now;
                        }
                    }
                }
                (A::RoundNum, Attribute::Int(v)) => {
                    if let Some(k) = self.kickoff.as_mut() {
                        k.round = *v;
                    }
                }
                (A::BallHit, Attribute::Boolean(b)) => {
                    let prev = self.prev_bool.insert((actor, obj), *b).unwrap_or(false);
                    if *b && !prev {
                        if let Some(k) = self.kickoff.as_mut().filter(|k| k.go >= 0.0) {
                            k.first_touch = Some(k.first_touch.map_or(now, |t| t.min(now)));
                        }
                    }
                }
                (A::Steer | A::Throttle, Attribute::Byte(b)) => {
                    let Some(p) = self.player_of_car(actor) else { continue };
                    let prev = self.prev.insert((actor, obj), *b as i32);
                    if prev == Some(*b as i32) {
                        continue;
                    }
                    if kind == A::Steer {
                        self.steer[p][*b as usize] += 1;
                    } else {
                        self.throttle[p][*b as usize] += 1;
                    }
                }
                _ => {}
            }
        }
        if let (Some(p), Some(k)) = (first_touch_player, self.kickoff.as_mut()) {
            if k.first_player < 0 {
                k.first_player = p as i32;
            }
        }

        // Demolitions (subtr-actor's attribution) with the victim's boost before the hit.
        for d in processor.current_frame_demolish_events() {
            let (Some(a), Some(v)) = (self.roster.get(&key_of(&d.attacker)).copied(), self.roster.get(&key_of(&d.victim)).copied()) else {
                continue;
            };
            let len = |v: &boxcars::Vector3f| (v.x * v.x + v.y * v.y + v.z * v.z).sqrt();
            self.open_demos.retain(|(_, p)| *p != v);
            self.open_demos.push((self.demos.len(), v));
            self.demos.push([
                r(d.time, 100.0),
                a as f64,
                v as f64,
                r(self.last_boost[v], 1.0),
                r(len(&d.attacker_velocity), 1.0),
                r(len(&d.victim_velocity), 1.0),
                r(d.victim_location.x, 1.0),
                r(d.victim_location.y, 1.0),
                r(d.victim_location.z, 1.0),
                -1.0,
            ]);
        }
        for e in processor.current_frame_dodge_refreshed_events() {
            let Some(p) = self.roster.get(&key_of(&e.player)).copied() else { continue };
            let pos = e.player_position.unwrap_or([0.0; 3]);
            self.flip_resets.push([r(e.time, 100.0), p as f64, r(pos[0], 1.0), r(pos[1], 1.0), r(pos[2], 1.0)]);
        }

        // Bumps: pair CarTouches increments (same frame, or one frame apart).
        let mut singles: Vec<usize> = vec![];
        let mut now_list = car_touch_now;
        now_list.dedup();
        while let Some(a) = now_list.pop() {
            // Nearest other incrementing car this frame.
            let pa = rb_of(a);
            let best = now_list
                .iter()
                .enumerate()
                .filter_map(|(j, b)| {
                    let (pa, pb) = (pa?, rb_of(*b)?);
                    let d = ((pa.location.x - pb.location.x).powi(2) + (pa.location.y - pb.location.y).powi(2) + (pa.location.z - pb.location.z).powi(2)).sqrt();
                    Some((j, d))
                })
                .min_by(|x, y| x.1.total_cmp(&y.1));
            match best {
                Some((j, _)) => {
                    let b = now_list.remove(j);
                    self.push_bump(a, b, now, true, &rb_of);
                }
                None => singles.push(a),
            }
        }
        // Singles: pair with last frame's single if there is one, else keep for the next frame.
        let mut still: Vec<(f32, usize)> = vec![];
        let pending = std::mem::take(&mut self.pending_bump);
        let mut used = vec![false; pending.len()];
        for a in singles {
            if let Some(k) = pending.iter().enumerate().position(|(k, (t, b))| !used[k] && *b != a && now - t < 0.1) {
                used[k] = true;
                self.push_bump(pending[k].1, a, now, true, &rb_of);
            } else {
                still.push((now, a));
            }
        }
        for (k, (t, a)) in pending.into_iter().enumerate() {
            if used[k] {
                continue;
            }
            if now - t < 0.1 && still.iter().all(|s| s.1 != a) {
                still.push((t, a));
                continue;
            }
            // Never matched: pair with the nearest car.
            if let Some(pa) = rb_of(a) {
                let near = (0..self.teams.len())
                    .filter(|b| *b != a)
                    .filter_map(|b| {
                        let pb = rb_of(b)?;
                        let d = ((pa.location.x - pb.location.x).powi(2) + (pa.location.y - pb.location.y).powi(2) + (pa.location.z - pb.location.z).powi(2)).sqrt();
                        Some((b, d))
                    })
                    .min_by(|x, y| x.1.total_cmp(&y.1));
                if let Some((b, d)) = near {
                    if d < 500.0 {
                        self.push_bump(a, b, t, false, &rb_of);
                    }
                }
            }
        }
        self.pending_bump = still;

        for (i, id) in &id_of {
            if let Ok(b) = processor.get_player_boost_percentage(id) {
                self.last_boost[*i] = b;
            }
        }
        for i in 0..self.last_rb.len() {
            self.last_rb[i] = rb_of(i);
        }
    }

    fn push_bump(&mut self, a: usize, b: usize, t: f32, exact: bool, rb_of: &dyn Fn(usize) -> Option<boxcars::RigidBody>) {
        let pre = |i: usize| self.last_rb[i].or_else(|| rb_of(i));
        let (Some(ra), Some(rb)) = (pre(a), pre(b)) else {
            self.bumps.push([r(t, 100.0), a as f64, b as f64, (self.teams[a] == self.teams[b]) as i32 as f64, 0.0, 0.0, r(self.last_boost[a], 1.0), r(self.last_boost[b], 1.0), 0.0, 0.0, exact as i32 as f64]);
            return;
        };
        let p = |x: &boxcars::RigidBody| glam::Vec3::new(x.location.x, x.location.y, x.location.z);
        let v = |x: &boxcars::RigidBody| x.linear_velocity.map(|v| glam::Vec3::new(v.x, v.y, v.z)).unwrap_or(glam::Vec3::ZERO);
        let ab = (p(&rb) - p(&ra)).normalize_or_zero();
        let ca = v(&ra).dot(ab);
        let cb = v(&rb).dot(-ab);
        let (a, b, ra, rb, ca, cb) = if cb > ca { (b, a, rb, ra, cb, ca) } else { (a, b, ra, rb, ca, cb) };
        self.bumps.push([
            r(t, 100.0),
            a as f64,
            b as f64,
            (self.teams[a] == self.teams[b]) as i32 as f64,
            r(v(&ra).length(), 1.0),
            r(v(&rb).length(), 1.0),
            r(self.last_boost[a], 1.0),
            r(self.last_boost[b], 1.0),
            r(ca, 1.0),
            r(cb, 1.0),
            exact as i32 as f64,
        ]);
    }

    pub fn finish(&mut self) {
        self.finish_kickoff();
        let end = self.last_time;
        for p in 0..self.distracted_since.len() {
            if let Some(s) = self.distracted_since[p].take() {
                self.distracted.push([p as f64, r(s, 100.0), r(end, 100.0)]);
            }
        }
        self.distracted.sort_by(|a, b| a[1].total_cmp(&b[1]));
        self.bumps.sort_by(|a, b| a[0].total_cmp(&b[0]));
    }

    /// `players_meta[i].input`: how this player's analog inputs replicated.
    /// Keyboards only ever send 0 / 128 / 255; a controller sends the whole range.
    pub fn input_json(&self, i: usize) -> Value {
        let stats = |h: &[u32; 256]| {
            let total: u32 = h.iter().sum();
            let digital = h[0] + h[128] + h[255];
            let distinct = h.iter().filter(|c| **c > 0).count();
            (total, distinct, if total > 0 { 100.0 * digital as f64 / total as f64 } else { 0.0 })
        };
        let (st, sd, sp) = stats(&self.steer[i]);
        let (tt, td, tp) = stats(&self.throttle[i]);
        let device = if st < 100 {
            "unknown"
        } else if sd <= 5 && sp >= 98.0 {
            "keyboard"
        } else {
            "analog"
        };
        json!({
            "device": device,
            "steer_changes": st,
            "steer_distinct": sd,
            "steer_digital_pct": (sp * 10.0).round() / 10.0,
            "throttle_changes": tt,
            "throttle_distinct": td,
            "throttle_digital_pct": (tp * 10.0).round() / 10.0,
        })
    }

    pub fn json(&self) -> Value {
        json!({
            "columns": {
                "counters": ["t", "player", "kind", "delta"],
                "score": ["t", "player", "delta"],
                "possession": ["t", "team", "kickoff"],
                "goals": ["t", "x", "y", "z", "scorer", "team"],
                "bumps": ["t", "a", "b", "same_team", "a_speed", "b_speed", "a_boost", "b_boost", "a_closing", "b_closing", "exact"],
                "air_resets": ["t", "player", "x", "y", "z", "surface"],
                "double_jumps": ["t", "player", "ix", "iy", "iz"],
                "kickoffs": ["go_t", "countdown_t", "first_touch_t", "first_team", "first_player", "round"],
                "distracted": ["player", "start", "end"],
                "demos": ["t", "attacker", "victim", "victim_boost", "attacker_speed", "victim_speed", "x", "y", "z", "respawn_t"],
                "flip_resets": ["t", "player", "x", "y", "z"],
            },
            "counter_kinds": self.counter_kinds,
            "counters": self.counters,
            "score": self.score,
            "possession": self.possession,
            "goals": self.goals,
            "bumps": self.bumps,
            "air_resets": self.air_resets,
            "double_jumps": self.double_jumps,
            "kickoffs": self.kickoffs,
            "distracted": self.distracted,
            "demos": self.demos,
            "flip_resets": self.flip_resets,
        })
    }
}
