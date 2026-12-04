#![forbid(unsafe_code)]

use std::{collections::{BTreeMap, BTreeSet}, env, error::Error, path::PathBuf};
use serde::Serialize;
use vrfkit::{ReplayEvent, ReplayReader};
use vrfkit::gameplay::{native_event, round_phase_event, GameplayKind, RoundPhase};

#[derive(Clone, Serialize)]
struct Player {
    id: String,
    subject: Option<String>,
}

#[derive(Clone, Serialize)]
struct Round {
    ordinal: usize,
    round_number: u32,
    start_ms: u32,
    end_ms: u32,
}

#[derive(Clone, Serialize)]
struct Sample {
    time_ms: u32,
    x: f32,
    y: f32,
    z: f32,
    yaw: f32,
}

#[derive(Serialize)]
struct MatchInfo {
    name: String,
    duration_ms: i32,
    recorded_at_ticks: i64,
    map_source: Vec<String>,
    block_verdict: String,
    stream_failure_count: usize,
    decode_error_count: u64,
    players: Vec<Player>,
    rounds: Vec<Round>,
}

#[derive(Serialize)]
struct RoundData {
    round: Round,
    players: Vec<Player>,
    tracks: BTreeMap<String, Vec<Sample>>,
}

#[derive(Default)]
struct Capture {
    subjects: BTreeMap<u32, String>,
    bodies: BTreeMap<u32, BTreeSet<u32>>,
    rounds: Vec<(u32, u32)>,
    phase_starts: Vec<u32>,
    moves: Vec<(u32, Sample)>,
}

fn is_player_state(group: &str) -> bool {
    group == "/Game/GameModes/Bomb/BombPlayerState.BombPlayerState_C"
        || group == "/Game/GameModes/_Development/Swiftplay_EndOfRoundCredits/Swiftplay_EoRCredits_PlayerState.Swiftplay_EoRCredits_PlayerState_C"
}

fn capture(path: &PathBuf, window: Option<(u32, u32)>) -> Result<(MatchInfo, Capture), Box<dyn Error>> {
    let mut capture = Capture::default();
    let summary = ReplayReader::new().read_path(path, |event| {
        match event {
            ReplayEvent::Records(batch) => {
                for field in batch.fields {
                    if let Ok(Some(observed)) = round_phase_event(field) {
                        if observed.kind == GameplayKind::RoundPhaseObserved(RoundPhase::RoundStart) {
                            capture.phase_starts.push(field.time_ms);
                        }
                    }
                    let Some(name) = field.field_name.as_deref() else { continue };
                    if !is_player_state(&field.group_path) { continue; }
                    match name {
                        "Subject" => if let Some(subject) = field.value_str.as_deref() {
                            capture.subjects.insert(field.actor_net_guid, subject.to_owned());
                        },
                        "SpawnedCharacter" => if let Some(guid) = field.value_i64.and_then(|v| u32::try_from(v).ok()).filter(|v| *v != 0) {
                            capture.bodies.entry(field.actor_net_guid).or_default().insert(guid);
                        },
                        _ => {}
                    }
                }
                for movement in &batch.movement {
                    let Some((start, end)) = window else { continue };
                    if movement.time_ms < start || movement.time_ms >= end { continue; }
                    let [x, y, z, yaw] = [movement.pos_x, movement.pos_y, movement.pos_z, movement.yaw];
                    if [x, y, z, yaw].iter().all(|v| v.is_finite()) {
                        capture.moves.push((movement.character_net_guid, Sample {
                            time_ms: movement.time_ms,
                            // Unreal replay world coordinates are centimetres with Z up.
                            // Studio uses metres with Y up.
                            x: x / 100.0, y: z / 100.0, z: y / 100.0,
                            yaw: (-yaw.to_radians().cos()).atan2(-yaw.to_radians().sin()).to_degrees(),
                        }));
                    }
                }
            }
            ReplayEvent::ContainerEvent(raw) => {
                if let Ok(Some(observed)) = native_event(&raw) {
                    if let GameplayKind::RoundStarted { round_number } = observed.kind {
                        capture.rounds.push((round_number, raw.time1));
                    }
                }
            }
            _ => {}
        }
        Ok::<(), std::convert::Infallible>(())
    })?;

    let mut players = BTreeMap::<u32, Player>::new();
    for (&state, subject) in &capture.subjects {
        players.insert(state, Player { id: format!("p{state:08x}"), subject: Some(subject.clone()) });
    }
    for (&state, bodies) in &capture.bodies {
        if !bodies.is_empty() { players.entry(state).or_insert(Player { id: format!("p{state:08x}"), subject: None }); }
    }

    let mut starts: Vec<(Option<u32>, u32)> = if capture.rounds.is_empty() {
        capture.phase_starts.iter().map(|time| (None, *time)).collect()
    } else {
        capture.rounds.iter().map(|(number, time)| (Some(*number), *time)).collect()
    };
    starts.sort_by_key(|(_, at)| *at);
    let mut unique_starts: Vec<(Option<u32>, u32)> = Vec::new();
    for (number, at) in starts {
        if let Some((previous_number, previous_at)) = unique_starts.last_mut() {
            if at.abs_diff(*previous_at) <= 1 {
                if previous_number.is_none() { *previous_number = number; }
                continue;
            }
        }
        unique_starts.push((number, at));
    }
    let mut rounds = Vec::new();
    for (i, (number, start_ms)) in unique_starts.iter().copied().enumerate() {
        let end_ms = unique_starts.get(i + 1).map(|(_, t)| *t).unwrap_or(summary.metadata.info.length_in_ms.max(0) as u32);
        if end_ms > start_ms { rounds.push(Round { ordinal: rounds.len(), round_number: number.unwrap_or(rounds.len() as u32 + 1), start_ms, end_ms }); }
    }

    let match_info = MatchInfo {
        name: summary.metadata.info.friendly_name.clone(),
        duration_ms: summary.metadata.info.length_in_ms,
        recorded_at_ticks: summary.metadata.info.timestamp,
        map_source: summary.metadata.header.level_names_and_times.iter().map(|(name, _)| name.clone()).collect(),
        block_verdict: format!("{:?}", summary.block_verdict()),
        stream_failure_count: summary.stream_failures.len(),
        decode_error_count: summary.decode_error_count,
        players: players.into_values().collect(),
        rounds,
    };
    // The parser's reader has finished successfully before consumers publish results.
    Ok((match_info, Capture { subjects: capture.subjects, bodies: capture.bodies, rounds: capture.rounds, phase_starts: capture.phase_starts, moves: capture.moves }))
}

fn main() -> Result<(), Box<dyn Error>> {
    let mut args = env::args_os().skip(1);
    let action = args.next().ok_or("usage: openvaim-replay-importer inspect <file.vrf> | round <file.vrf> <round-index>")?;
    let path = PathBuf::from(args.next().ok_or("missing replay path")?);
    let (info, metadata) = capture(&path, None)?;
    match action.to_string_lossy().as_ref() {
        "inspect" if args.next().is_none() => println!("{}", serde_json::to_string(&info)?),
        "round" => {
            let ordinal: usize = args.next().ok_or("missing round index")?.to_string_lossy().parse()?;
            if args.next().is_some() { return Err("unexpected argument".into()); }
            let round = info.rounds.get(ordinal).ok_or("round not found")?.clone();
            let (_, capture) = capture(&path, Some((round.start_ms, round.end_ms)))?;
            let mut body_owner = BTreeMap::<u32, Option<u32>>::new();
            for (&state, bodies) in &metadata.bodies {
                for &body in bodies {
                    body_owner.entry(body).and_modify(|owner| *owner = None).or_insert(Some(state));
                }
            }
            let players: Vec<Player> = info.players.clone();
            let state_by_id: BTreeMap<String, u32> = info.players.iter().filter_map(|p| p.id.strip_prefix('p').and_then(|x| u32::from_str_radix(x, 16).ok()).map(|s| (p.id.clone(), s))).collect();
            let mut tracks = BTreeMap::<String, Vec<Sample>>::new();
            for (character, sample) in capture.moves {
                if sample.time_ms < round.start_ms || sample.time_ms >= round.end_ms { continue; }
                let Some(Some(state)) = body_owner.get(&character) else { continue; };
                let Some(player) = info.players.iter().find(|p| state_by_id.get(&p.id) == Some(state)) else { continue; };
                tracks.entry(player.id.clone()).or_default().push(sample);
            }
            for samples in tracks.values_mut() { samples.sort_by_key(|sample| sample.time_ms); }
            println!("{}", serde_json::to_string(&RoundData { round, players, tracks })?);
        }
        _ => return Err("usage: openvaim-replay-importer inspect <file.vrf> | round <file.vrf> <round-index>".into()),
    }
    Ok(())
}
