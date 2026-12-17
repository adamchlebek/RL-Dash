//! Per-player metadata read straight from the replay's network stream:
//! loadouts (+ paint attributes), car team paint, camera settings, ball-cam
//! usage, ping, party/club/title, and the game's own PRI stat counters.
//!
//! subtr-actor doesn't expose most of this, so we walk `network_frames`
//! ourselves. Values are keyed by the player's `UniqueId.remote_id`, which
//! serializes exactly like subtr-actor's `PlayerId`, so `player_id` here
//! matches `player_id` everywhere else in the analysis.

use std::collections::HashMap;

use boxcars::{Attribute, ProductValue, RemoteId};
use serde_json::{json, Map, Value};

/// Item slots of `TAGame.PRI_TA:ClientLoadouts` (boxcars `Loadout`).
/// `boost` is boxcars' `rocket_trail`; `trail` is the supersonic trail;
/// `anthem` (boxcars' `product_id`) is the goal music stinger.
const ITEM_KEYS: &[&str] = &[
    "body", "decal", "wheels", "boost", "antenna", "topper", "engine_audio", "trail", "goal_explosion", "banner", "anthem",
];

/// `ClientLoadoutsOnline` slot index → our item key. Indices follow the game's
/// equip-slot order (0 body … 5 topper, 13 engine audio, 14 trail, 15 goal
/// explosion, 16 banner). Other slots (paint finish, avatar border, title, …)
/// are reported by raw index under `other_attributes`.
fn online_slot_key(slot: usize) -> Option<&'static str> {
    Some(match slot {
        0 => "body",
        1 => "decal",
        2 => "wheels",
        3 => "boost",
        4 => "antenna",
        5 => "topper",
        13 => "engine_audio",
        14 => "trail",
        15 => "goal_explosion",
        16 => "banner",
        _ => return None,
    })
}

/// Painted-item colour ids (ProductAttribute_Painted_TA).
pub const PAINTS: &[&str] = &[
    "None", "Crimson", "Lime", "Black", "Sky Blue", "Cobalt", "Burnt Sienna", "Forest Green", "Purple", "Pink",
    "Orange", "Grey", "Titanium White", "Saffron", "Gold", "Rose Gold", "White Gold", "Onyx", "Platinum",
];

#[derive(Default)]
struct Pri {
    remote_id: Option<RemoteId>,
    platform_system_id: Option<u8>,
    name: Option<String>,
    team_actor: Option<i32>,
    is_bot: Option<bool>,
    title: Option<i32>,
    club_id: Option<i64>,
    party_leader: Option<Option<RemoteId>>,
    steering_sensitivity: Option<f32>,
    loadout: Option<boxcars::TeamLoadout>,
    loadout_online: Option<boxcars::LoadoutsOnline>,
    ping: Option<u8>,
    time_played: Option<f32>,
    counters: Map<String, Value>,
}

#[derive(Default)]
struct Camera {
    pri: Option<i32>,
    settings: Option<boxcars::CamSettings>,
    ball_cam: Option<bool>,
    behind_view: Option<bool>,
}

#[derive(Default)]
struct Acc {
    ping_weighted: f64,
    ping_time: f64,
    ping_max: u8,
    ping_min: u8,
    ball_cam_time: f64,
    cam_known_time: f64,
    ball_cam_toggles: u32,
    last_ball_cam: Option<bool>,
    team_paint: Option<boxcars::TeamPaint>,
}

/// Attributes we care about, resolved once from the object table.
#[derive(Clone, Copy, PartialEq)]
enum F {
    UniqueId,
    Name,
    Team,
    Bot,
    Ping,
    Title,
    ClubId,
    PartyLeader,
    Steering,
    Loadouts,
    LoadoutsOnline,
    TimePlayed,
    Counter,
    CamPri,
    CamSettings,
    CamBallCam,
    CamBehindView,
    PawnPri,
    TeamPaint,
}

fn field_of(name: &str) -> Option<F> {
    Some(match name {
        "Engine.PlayerReplicationInfo:UniqueId" => F::UniqueId,
        "Engine.PlayerReplicationInfo:PlayerName" => F::Name,
        "Engine.PlayerReplicationInfo:Team" => F::Team,
        "Engine.PlayerReplicationInfo:bBot" => F::Bot,
        "Engine.PlayerReplicationInfo:Ping" => F::Ping,
        "TAGame.PRI_TA:Title" => F::Title,
        "TAGame.PRI_TA:ClubID" => F::ClubId,
        "TAGame.PRI_TA:PartyLeader" => F::PartyLeader,
        "TAGame.PRI_TA:SteeringSensitivity" => F::Steering,
        "TAGame.PRI_TA:ClientLoadouts" => F::Loadouts,
        "TAGame.PRI_TA:ClientLoadoutsOnline" => F::LoadoutsOnline,
        "TAGame.PRI_TA:TotalGameTimePlayed" => F::TimePlayed,
        "TAGame.CameraSettingsActor_TA:PRI" => F::CamPri,
        "TAGame.CameraSettingsActor_TA:ProfileSettings" => F::CamSettings,
        "TAGame.CameraSettingsActor_TA:bUsingSecondaryCamera" => F::CamBallCam,
        "TAGame.CameraSettingsActor_TA:bUsingBehindView" => F::CamBehindView,
        "Engine.Pawn:PlayerReplicationInfo" => F::PawnPri,
        "TAGame.Car_TA:TeamPaint" => F::TeamPaint,
        n if counter_key(n).is_some() => F::Counter,
        _ => return None,
    })
}

/// The game's own per-player counters (newer replays only, ~late 2026 builds).
pub fn counter_key(attr: &str) -> Option<String> {
    let rest = attr.strip_prefix("TAGame.PRI_TA:")?;
    let base = match rest {
        "BallTouches" | "CarTouches" | "BoostPickups" | "Dodges" | "SelfDemolitions" => rest,
        r if r.starts_with("Match") => &r[5..],
        _ => return None,
    };
    // CamelCase → snake_case
    let mut out = String::new();
    for (i, c) in base.chars().enumerate() {
        if c.is_ascii_uppercase() {
            if i > 0 {
                out.push('_');
            }
            out.push(c.to_ascii_lowercase());
        } else {
            out.push(c);
        }
    }
    Some(out)
}

/// Same string as `serde_json::Value::to_string()` of the player_id used
/// elsewhere (Value maps sort their keys, so go through Value).
fn rid_key(r: &RemoteId) -> String {
    serde_json::to_value(r).map(|v| v.to_string()).unwrap_or_default()
}

fn platform_name(r: &RemoteId) -> &'static str {
    match r {
        RemoteId::Steam(_) => "Steam",
        RemoteId::Epic(_) => "Epic",
        RemoteId::PlayStation(_) | RemoteId::PsyNet(_) => "PlayStation",
        RemoteId::Xbox(_) => "Xbox",
        RemoteId::Switch(_) => "Switch",
        RemoteId::SplitScreen(_) => "SplitScreen",
        _ => "Unknown",
    }
}

fn item_ids(l: &boxcars::Loadout) -> [Option<u32>; 11] {
    [
        Some(l.body),
        Some(l.decal),
        Some(l.wheels),
        Some(l.rocket_trail),
        Some(l.antenna),
        Some(l.topper),
        l.engine_audio,
        l.trail,
        l.goal_explosion,
        l.banner,
        l.product_id,
    ]
}

fn product_value(objects: &[String], p: &boxcars::Product) -> Option<(String, Value)> {
    let attr = objects.get(p.object_ind.0 as usize).map(String::as_str).unwrap_or("");
    let kind = attr.rsplit('.').next().unwrap_or(attr).trim_start_matches("ProductAttribute_").trim_end_matches("_TA");
    let v = match &p.value {
        ProductValue::NewPaint(id) | ProductValue::OldPaint(id) => {
            return Some((
                "paint".into(),
                json!({ "id": id, "name": PAINTS.get(*id as usize).copied() }),
            ))
        }
        ProductValue::NewColor(c) | ProductValue::OldColor(c) => json!(format!("#{:08x}", c)),
        ProductValue::Title(s) => json!(s),
        ProductValue::SpecialEdition(id) => json!(id),
        ProductValue::NewTeamEdition(id) | ProductValue::OldTeamEdition(id) => json!(id),
        ProductValue::Certified { stat, value } => json!({ "stat": stat, "value": value }),
        _ => return None,
    };
    let key = match kind {
        "UserColor" => "color",
        "SpecialEdition" => "special_edition",
        "TeamEdition" => "team_edition",
        "Certified" => "certified",
        "TitleID" => "title",
        other => return Some((other.to_ascii_lowercase(), v)),
    };
    Some((key.into(), v))
}

fn loadout_json(objects: &[String], l: &boxcars::Loadout, online: Option<&Vec<Vec<boxcars::Product>>>) -> Value {
    let mut items = Map::new();
    for (key, id) in ITEM_KEYS.iter().zip(item_ids(l)) {
        if let Some(id) = id {
            items.insert((*key).into(), json!({ "id": id }));
        }
    }
    let mut other = Map::new();
    if let Some(slots) = online {
        for (slot, products) in slots.iter().enumerate() {
            let attrs: Map<String, Value> = products.iter().filter_map(|p| product_value(objects, p)).collect();
            if attrs.is_empty() {
                continue;
            }
            match online_slot_key(slot).and_then(|k| items.get_mut(k)).and_then(Value::as_object_mut) {
                Some(item) => item.extend(attrs),
                None => {
                    other.insert(slot.to_string(), Value::Object(attrs));
                }
            }
        }
    }
    json!({ "version": l.version, "items": items, "other_attributes": other })
}

/// Walks the network frames once. `live` = live-play spans (for ball-cam usage).
pub fn players_meta(replay: &boxcars::Replay, roster: &[(Value, bool, Value)], live: &[(f32, f32)]) -> Value {
    let Some(net) = replay.network_frames.as_ref() else {
        return json!([]);
    };
    let objects = &replay.objects;
    let fields: Vec<Option<F>> = objects.iter().map(|o| field_of(o)).collect();
    let team_obj: HashMap<usize, bool> = objects
        .iter()
        .enumerate()
        .filter_map(|(i, o)| match o.as_str() {
            "Archetypes.Teams.Team0" => Some((i, true)),
            "Archetypes.Teams.Team1" => Some((i, false)),
            _ => None,
        })
        .collect();

    let mut pris: HashMap<i32, Pri> = HashMap::new();
    let mut cams: HashMap<i32, Camera> = HashMap::new();
    let mut pawn_pri: HashMap<i32, i32> = HashMap::new();
    let mut team_actor_is_0: HashMap<i32, bool> = HashMap::new();
    // Accumulators are per player (remote id), surviving PRI re-creation.
    let mut acc: HashMap<String, Acc> = HashMap::new();
    let mut pri_order: Vec<i32> = vec![];
    let mut done_pris: Vec<Pri> = vec![];

    for frame in &net.frames {
        for a in &frame.deleted_actors {
            if let Some(p) = pris.remove(&a.0) {
                done_pris.push(p);
            }
            cams.remove(&a.0);
            pawn_pri.remove(&a.0);
        }
        for a in &frame.new_actors {
            if let Some(is0) = team_obj.get(&(a.object_id.0 as usize)) {
                team_actor_is_0.insert(a.actor_id.0, *is0);
            }
        }
        for u in &frame.updated_actors {
            let Some(Some(f)) = fields.get(u.object_id.0 as usize) else { continue };
            let id = u.actor_id.0;
            if matches!(
                f,
                F::UniqueId | F::Name | F::Team | F::Bot | F::Ping | F::Title | F::ClubId | F::PartyLeader
                    | F::Steering | F::Loadouts | F::LoadoutsOnline | F::TimePlayed | F::Counter
            ) {
                if !pris.contains_key(&id) {
                    pri_order.push(id);
                }
                let p = pris.entry(id).or_default();
                match (f, &u.attribute) {
                    (F::UniqueId, Attribute::UniqueId(uid)) => {
                        p.remote_id = Some(uid.remote_id.clone());
                        p.platform_system_id = Some(uid.system_id);
                    }
                    (F::Name, Attribute::String(s)) => p.name = Some(s.clone()),
                    (F::Team, Attribute::ActiveActor(a)) => p.team_actor = a.active.then_some(a.actor.0),
                    (F::Bot, Attribute::Boolean(b)) => p.is_bot = Some(*b),
                    (F::Ping, Attribute::Byte(b)) => p.ping = Some(*b),
                    (F::Title, Attribute::Int(t)) => p.title = Some(*t),
                    (F::ClubId, Attribute::Int64(c)) => p.club_id = Some(*c),
                    (F::PartyLeader, Attribute::PartyLeader(l)) => {
                        p.party_leader = Some(l.as_ref().map(|u| u.remote_id.clone()))
                    }
                    (F::Steering, Attribute::Float(s)) => p.steering_sensitivity = Some(*s),
                    (F::Loadouts, Attribute::TeamLoadout(l)) => p.loadout = Some(**l),
                    (F::LoadoutsOnline, Attribute::LoadoutsOnline(l)) => p.loadout_online = Some(l.clone()),
                    (F::TimePlayed, Attribute::Float(t)) => p.time_played = Some(*t),
                    (F::Counter, Attribute::Int(v)) => {
                        if let Some(k) = counter_key(&objects[u.object_id.0 as usize]) {
                            p.counters.insert(k, json!(v));
                        }
                    }
                    _ => {}
                }
                continue;
            }
            match (f, &u.attribute) {
                (F::CamPri, Attribute::ActiveActor(a)) => cams.entry(id).or_default().pri = a.active.then_some(a.actor.0),
                (F::CamSettings, Attribute::CamSettings(s)) => cams.entry(id).or_default().settings = Some(**s),
                (F::CamBallCam, Attribute::Boolean(b)) => cams.entry(id).or_default().ball_cam = Some(*b),
                (F::CamBehindView, Attribute::Boolean(b)) => cams.entry(id).or_default().behind_view = Some(*b),
                (F::PawnPri, Attribute::ActiveActor(a)) => {
                    if a.active {
                        pawn_pri.insert(id, a.actor.0);
                    }
                }
                (F::TeamPaint, Attribute::TeamPaint(tp)) => {
                    if let Some(rid) = pawn_pri.get(&id).and_then(|p| pris.get(p)).and_then(|p| p.remote_id.as_ref()) {
                        acc.entry(rid_key(rid)).or_default().team_paint = Some(*tp);
                    }
                }
                _ => {}
            }
        }

        // Time-weighted samples for this frame.
        let dt = frame.delta.max(0.0) as f64;
        let is_live = live.iter().any(|(s, e)| frame.time >= *s && frame.time <= *e);
        for p in pris.values() {
            let (Some(rid), Some(ping)) = (p.remote_id.as_ref(), p.ping) else { continue };
            let a = acc.entry(rid_key(rid)).or_default();
            if a.ping_time == 0.0 || ping < a.ping_min {
                a.ping_min = ping;
            }
            a.ping_weighted += ping as f64 * dt;
            a.ping_time += dt;
            a.ping_max = a.ping_max.max(ping);
        }
        for c in cams.values() {
            let Some(rid) = c.pri.and_then(|p| pris.get(&p)).and_then(|p| p.remote_id.as_ref()) else { continue };
            let a = acc.entry(rid_key(rid)).or_default();
            let on = c.ball_cam.unwrap_or(false);
            if let Some(prev) = a.last_ball_cam {
                if prev != on && is_live {
                    a.ball_cam_toggles += 1;
                }
            }
            a.last_ball_cam = Some(on);
            if is_live {
                a.cam_known_time += dt;
                if on {
                    a.ball_cam_time += dt;
                }
            }
        }
    }

    // Camera settings by player (last seen).
    let mut cam_by_player: HashMap<String, (boxcars::CamSettings, Option<bool>)> = HashMap::new();
    for c in cams.values() {
        if let (Some(s), Some(rid)) = (c.settings, c.pri.and_then(|p| pris.get(&p)).and_then(|p| p.remote_id.as_ref())) {
            cam_by_player.insert(rid_key(rid), (s, c.behind_view));
        }
    }

    // Merge PRIs per player (a rejoin creates a new PRI); later values win, counters take the max.
    let mut merged: HashMap<String, Pri> = HashMap::new();
    let live_ids: Vec<i32> = pri_order.iter().copied().filter(|id| pris.contains_key(id)).collect();
    let all: Vec<Pri> = done_pris.into_iter().chain(live_ids.into_iter().filter_map(|id| pris.remove(&id))).collect();
    for p in all {
        // Bots (and some split-screen guests) have no UniqueId; key those by name.
        let key = match (&p.remote_id, &p.name) {
            (Some(rid), _) => rid_key(rid),
            (None, Some(name)) => format!("name:{name}"),
            (None, None) => continue,
        };
        let team_is_0 = p.team_actor.and_then(|t| team_actor_is_0.get(&t)).copied();
        let m = merged.entry(key).or_default();
        if p.remote_id.is_some() {
            m.remote_id = p.remote_id.clone();
        }
        macro_rules! take {
            ($($f:ident),*) => { $( if p.$f.is_some() { m.$f = p.$f.clone(); } )* };
        }
        take!(platform_system_id, name, is_bot, title, club_id, party_leader, steering_sensitivity, loadout, loadout_online, time_played);
        if let Some(t) = team_is_0 {
            m.team_actor = Some(if t { 0 } else { 1 });
        }
        for (k, v) in p.counters {
            let cur = m.counters.get(&k).and_then(Value::as_i64).unwrap_or(i64::MIN);
            if v.as_i64().unwrap_or(0) >= cur {
                m.counters.insert(k, v);
            }
        }
    }

    // Party groups: players sharing a (non-null) party leader queued together.
    let mut party_size: HashMap<String, usize> = HashMap::new();
    for m in merged.values() {
        if let Some(Some(l)) = &m.party_leader {
            *party_size.entry(rid_key(l)).or_default() += 1;
        }
    }

    let out: Vec<Value> = roster
        .iter()
        .map(|(player_id, is_team_0, name)| {
            let mut key = player_id.to_string();
            if !merged.contains_key(&key) {
                if let Some(n) = name.as_str() {
                    key = format!("name:{n}");
                }
            }
            let m = merged.get(&key);
            let a = acc.get(&key);
            let team_loadout = m.and_then(|m| m.loadout.as_ref()).map(|l| if *is_team_0 { &l.blue } else { &l.orange });
            let online = m
                .and_then(|m| m.loadout_online.as_ref())
                .map(|l| if *is_team_0 { &l.blue } else { &l.orange });
            let loadout = team_loadout.map(|l| loadout_json(objects, l, online));
            // The equipped title's text key (e.g. "S24_MVP_TRACKER") rides on a TitleID product attribute.
            let title = loadout.as_ref().and_then(|l| l.get("other_attributes")).and_then(Value::as_object).and_then(|o| {
                o.values().find_map(|a| a.get("title").and_then(Value::as_str).map(str::to_owned))
            });
            let team_paint = a.and_then(|a| a.team_paint).map(|tp| {
                json!({
                    "team": tp.team,
                    "primary_color": tp.primary_color,
                    "accent_color": tp.accent_color,
                    "primary_finish": tp.primary_finish,
                    "accent_finish": tp.accent_finish,
                })
            });
            let camera = cam_by_player.get(&key).map(|(s, behind)| {
                json!({
                    "fov": s.fov,
                    "height": s.height,
                    "pitch": s.angle,
                    "distance": s.distance,
                    "stiffness": s.stiffness,
                    "swivel_speed": s.swivel,
                    "transition_speed": s.transition,
                    "ball_cam_pct": a.filter(|a| a.cam_known_time > 0.0)
                        .map(|a| round2(100.0 * a.ball_cam_time / a.cam_known_time)),
                    "ball_cam_toggles": a.map(|a| a.ball_cam_toggles),
                    "behind_view": behind,
                    "accel_rate": s.camera_accel_rate,
                    "decel_rate": s.camera_decel_rate,
                    "free_look_speed": s.free_look_speed,
                })
            });
            let ping = a.filter(|a| a.ping_time > 0.0).map(|a| {
                // Engine.PlayerReplicationInfo:Ping is replicated as ms / 4.
                json!({
                    "avg_ms": round2(4.0 * a.ping_weighted / a.ping_time),
                    "max_ms": 4 * a.ping_max as u32,
                    "min_ms": 4 * a.ping_min as u32,
                })
            });
            let leader = m.and_then(|m| m.party_leader.clone()).flatten();
            let party_size = leader.as_ref().and_then(|l| party_size.get(&rid_key(l))).copied();
            json!({
                "player_id": player_id,
                "name": m.and_then(|m| m.name.clone()),
                "is_team_0": is_team_0,
                "platform": m.and_then(|m| m.remote_id.as_ref()).map(platform_name)
                    .or_else(|| m.filter(|m| m.is_bot == Some(true)).map(|_| "Bot")),
                "is_bot": m.and_then(|m| m.is_bot).unwrap_or(false),
                "title": title,
                "title_id": m.and_then(|m| m.title),
                "club_id": m.and_then(|m| m.club_id).filter(|c| *c != 0),
                "party_leader": leader,
                "party_size": party_size,
                "steering_sensitivity": m.and_then(|m| m.steering_sensitivity),
                "time_played": m.and_then(|m| m.time_played).map(|t| round2(t as f64)),
                "ping": ping,
                "camera": camera,
                "loadout": loadout,
                "team_paint": team_paint,
                "game_stats": m.map(|m| Value::Object(m.counters.clone())).filter(|v| v.as_object().is_some_and(|o| !o.is_empty())),
            })
        })
        .collect();
    Value::Array(out)
}

fn round2(v: f64) -> f64 {
    (v * 100.0).round() / 100.0
}
