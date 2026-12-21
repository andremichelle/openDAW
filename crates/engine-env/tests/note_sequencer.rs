//! NoteSequencer parity with TS `NoteSequencer.ts`: a note that completes inside the SAME block emits
//! its note-off in that block (the TS re-drain after region processing, "in case they complete in the
//! same block"), and durations follow the `truncateNotesAtRegionEnd` preference (TS default FALSE: a
//! note rings past its region end; TRUE: truncated at the loop-cycle / region end).

use std::cell::RefCell;
use std::rc::Rc;
use engine_env::block_flags::BlockFlags;
use engine_env::clip_sequencer::ClipSequencer;
use engine_env::event::Event;
use engine_env::note_event_source::NoteEventSource;
use engine_env::note_region::NoteRegion;
use engine_env::note_content_source::{NoteContentSource, NoteTrackAccess};
use engine_env::note_sequencer::NoteSequencer;
use value::event::EventCollection;
use std::cell::Cell;
use engine_env::host_random::hash_unit;
use value::note::{NoteEvent, NoteGroup};

const PINNED: [f64; 2] = [0.09899374104691572, 0.7709830454521617];

const TRACK: [u8; 16] = [1; 16];
const GROOVE: [u8; 16] = [7; 16];
const STRETCH: [u8; 16] = [8; 16];
const EARLIER: [u8; 16] = [6; 16];

struct OneRegion {
    region: NoteRegion,
    notes: EventCollection<NoteEvent>
}

impl NoteTrackAccess for OneRegion {
    fn for_each_region(&self, from: f64, to: f64, visit: &mut dyn FnMut(&NoteRegion, &EventCollection<NoteEvent>)) {
        if self.region.position < to && self.region.complete() > from {
            visit(&self.region, &self.notes)
        }
    }
    fn clip_info(&self, _clip: &[u8; 16]) -> Option<(f64, bool)> {
        None
    }
    fn clip_events(&self, _clip: &[u8; 16], _visit: &mut dyn FnMut(&EventCollection<NoteEvent>)) {}
    // GROOVE moves every position 30 later, EARLIER 10 earlier, STRETCH doubles the distance from its origin
    fn warp(&self, groove: &[u8; 16], position: f64) -> f64 {
        if groove == &GROOVE {position + 30.0} else if groove == &EARLIER {position - 10.0} else if groove == &STRETCH {position * 2.0} else {position}
    }
    fn unwarp(&self, groove: &[u8; 16], position: f64) -> f64 {
        if groove == &GROOVE {position - 30.0} else if groove == &EARLIER {position + 10.0} else if groove == &STRETCH {position * 0.5} else {position}
    }
}

impl NoteContentSource for OneRegion {
    fn for_each_track(&self, visit: &mut dyn FnMut(&[u8; 16], &dyn NoteTrackAccess)) {
        visit(&TRACK, self)
    }
}

fn sequencer(region: NoteRegion, notes: &[NoteEvent]) -> NoteSequencer {
    let mut collection = EventCollection::new();
    for note in notes {
        collection.add(*note);
    }
    NoteSequencer::new(Box::new(OneRegion {region, notes: collection}), Rc::new(RefCell::new(ClipSequencer::new())))
}

fn pull(sequencer: &mut NoteSequencer, from: f64, to: f64) -> Vec<Event> {
    pull_with(sequencer, from, to, READ)
}

const READ: u32 = BlockFlags::TRANSPORTING | BlockFlags::PLAYING;
const JUMP: u32 = READ | BlockFlags::DISCONTINUOUS;
const PAUSED: u32 = 0;

fn pull_with(sequencer: &mut NoteSequencer, from: f64, to: f64, flags: u32) -> Vec<Event> {
    let mut events = Vec::new();
    sequencer.process_notes(from, to, BlockFlags(flags), &mut |event| events.push(event));
    events
}

#[test]
fn a_note_completing_inside_the_block_emits_its_off_in_the_same_block() {
    let region = NoteRegion {position: 0.0, duration: 960.0, loop_offset: 0.0, loop_duration: 960.0, mute: false, groove: None};
    let mut sequencer = sequencer(region, &[NoteEvent::new(0.0, 10.0, 60, 0.0, 1.0)]);
    let events = pull(&mut sequencer, 0.0, 480.0);
    assert!(matches!(events.first(), Some(Event::NoteStart {position, ..}) if *position == 0.0), "note-on first: {events:?}");
    assert!(events.iter().any(|event| matches!(event, Event::NoteComplete {position, ..} if *position == 10.0)),
        "the note-off must land in the SAME block at pulse 10 (TS re-drain), got: {events:?}");
}

#[test]
fn by_default_a_note_rings_past_the_region_end() {
    // TS `truncateNotesAtRegionEnd` defaults to FALSE: the note keeps its full duration.
    let region = NoteRegion {position: 0.0, duration: 100.0, loop_offset: 0.0, loop_duration: 100.0, mute: false, groove: None};
    let mut sequencer = sequencer(region, &[NoteEvent::new(50.0, 200.0, 60, 0.0, 1.0)]);
    let first = pull(&mut sequencer, 0.0, 100.0);
    assert!(matches!(first.first(), Some(Event::NoteStart {duration, ..}) if *duration == 200.0),
        "the note-on carries the FULL duration: {first:?}");
    let second = pull(&mut sequencer, 100.0, 200.0);
    assert!(second.is_empty(), "no off at the region end: {second:?}");
    let third = pull(&mut sequencer, 200.0, 300.0);
    assert!(third.iter().any(|event| matches!(event, Event::NoteComplete {position, ..} if *position == 250.0)),
        "the off lands at start + duration (250): {third:?}");
}

#[test]
fn truncate_mode_cuts_notes_at_the_loop_cycle_end() {
    // TS truncate mode: `end = min(rawEnd, region.complete)`, so a note near the cycle end is cut there.
    let region = NoteRegion {position: 0.0, duration: 200.0, loop_offset: 0.0, loop_duration: 100.0, mute: false, groove: None};
    let mut sequencer = sequencer(region, &[NoteEvent::new(90.0, 50.0, 60, 0.0, 1.0)]);
    sequencer.set_truncate_at_region_end(true);
    let first = pull(&mut sequencer, 0.0, 100.0);
    assert!(matches!(first.first(), Some(Event::NoteStart {position, duration, ..}) if *position == 90.0 && *duration == 10.0),
        "cycle 1 note-on truncated to the cycle end (duration 10): {first:?}");
    // `complete == to` is NOT released in the same block (TS strict `complete < position`), it drains
    // at the start of the next block, still positioned at the cycle end.
    let second = pull(&mut sequencer, 100.0, 200.0);
    assert!(second.iter().any(|event| matches!(event, Event::NoteComplete {position, ..} if *position == 100.0)),
        "cycle 1 off drained at the next block start, positioned at the cycle end: {second:?}");
    assert!(second.iter().any(|event| matches!(event, Event::NoteStart {position, duration, ..} if *position == 190.0 && *duration == 10.0)),
        "cycle 2 re-trigger at 190, again truncated: {second:?}");
    let third = pull(&mut sequencer, 200.0, 300.0);
    assert!(third.iter().any(|event| matches!(event, Event::NoteComplete {position, ..} if *position == 200.0)),
        "cycle 2 off at the region end: {third:?}");
}

#[test]
fn the_chance_roll_stream_matches_the_ts_sequencer_seed() {
    // The first `nextDouble(0, 100)` values of lib-std `Mulberry32(0xFFF_F123)` (computed in node from the
    // TS source). The sequencer's rolls MUST consume this exact stream for TS-WASM parity.
    use math::random::Mulberry32;
    let expected = [
        74.664209992624819f64, 48.376012477092445, 95.600672857835889,
        75.700043095275760, 71.344265271909535, 89.466835046187043
    ];
    let mut random = Mulberry32::new(0xFFF_F123);
    for (index, want) in expected.iter().enumerate() {
        let got = random.next_double(0.0, 100.0);
        assert_eq!(got, *want, "roll {index}");
    }
}

#[test]
fn chance_100_always_plays_and_chance_0_never_plays() {
    let region = NoteRegion {position: 0.0, duration: 10000.0, loop_offset: 0.0, loop_duration: 100.0, mute: false, groove: None};
    let mut always = NoteEvent::new(10.0, 10.0, 60, 0.0, 1.0);
    always.key = 1;
    let mut never = NoteEvent::new(50.0, 10.0, 62, 0.0, 1.0);
    never.key = 2;
    never.chance = 0.0;
    let events = pull(&mut sequencer(region, &[always, never]), 0.0, 10000.0);
    assert_eq!(starts_of(&events, 60).len(), 100, "chance 100 plays in every pass");
    assert!(starts_of(&events, 62).is_empty(), "chance 0 never plays");
}

#[test]
fn chance_ignores_block_size_and_playback_start() {
    let (region, notes) = chance_region();
    let whole = kept_positions(&mut sequencer(region, &notes), 0.0);
    let (region, notes) = chance_region();
    let blocks = pull(&mut sequencer(region, &notes), 0.0, 9600.0).iter().filter_map(|event| match event {
        Event::NoteStart {position, ..} => Some(*position),
        _ => None
    }).collect::<Vec<_>>();
    assert!(whole.len() > 20 && whole.len() < 76, "chance 50 keeps about half: {}", whole.len());
    assert_eq!(whole, blocks, "64 pulse blocks and one block keep the same notes");
    let (region, notes) = chance_region();
    let mut later = sequencer(region, &notes);
    later.set_chase_notes(false);
    let later = pull(&mut later, 4800.0, 9600.0).iter().filter_map(|event| match event {
        Event::NoteStart {position, ..} => Some(*position),
        _ => None
    }).collect::<Vec<_>>();
    let tail: Vec<f64> = whole.iter().copied().filter(|position| *position >= 4800.0).collect();
    assert_eq!(later, tail, "starting playback later keeps the same notes");
}

#[test]
fn the_seed_changes_the_pattern() {
    let (region, notes) = chance_region();
    let zero = kept_positions(&mut sequencer(region, &notes), 0.0);
    let (region, notes) = chance_region();
    let mut seeded = sequencer(region, &notes);
    seeded.bind_seed(Rc::new(Cell::new(4711)));
    let other = kept_positions(&mut seeded, 0.0);
    assert_ne!(zero, other);
}

fn starts_of(events: &[Event], key: u8) -> Vec<f64> {
    events.iter().filter_map(|event| match event {
        Event::NoteStart {position, pitch, ..} if *pitch == key => Some(*position),
        _ => None
    }).collect()
}

fn group(chance: f32, play_one: bool) -> NoteGroup {
    NoteGroup {key: 99, chance, play_one}
}

fn grouped_notes(play_one: bool, chance: f32) -> Vec<NoteEvent> {
    // a chord on the downbeat and a member on the offbeat, all in one group
    [(0.0, 60), (0.0, 64), (50.0, 67)].iter().enumerate().map(|(rank, (position, pitch))| {
        let mut note = NoteEvent::new(*position, 10.0, *pitch, 0.0, 1.0);
        note.key = rank as u64 + 10;
        note.group = Some(group(chance, play_one));
        note
    }).collect()
}

#[test]
fn play_all_plays_every_member_or_none_in_each_pass() {
    let region = NoteRegion {position: 0.0, duration: 20000.0, loop_offset: 0.0, loop_duration: 100.0, mute: false, groove: None};
    let events = pull(&mut sequencer(region, &grouped_notes(false, 50.0)), 0.0, 20000.0);
    let mut played = 0;
    for pass in 0..200 {
        let from = pass as f64 * 100.0;
        let count = [60, 64, 67].iter()
            .filter(|pitch| starts_of(&events, **pitch).iter().any(|position| *position >= from && *position < from + 100.0))
            .count();
        assert!(count == 0 || count == 3, "pass {pass}: {count} of 3 members played");
        if count == 3 {played += 1}
    }
    assert!(played > 60 && played < 140, "chance 50 plays about half of the passes: {played}");
}

#[test]
fn play_one_plays_exactly_one_member_in_each_pass() {
    let region = NoteRegion {position: 0.0, duration: 20000.0, loop_offset: 0.0, loop_duration: 100.0, mute: false, groove: None};
    let events = pull(&mut sequencer(region, &grouped_notes(true, 100.0)), 0.0, 20000.0);
    let mut picked = [0; 3];
    for pass in 0..200 {
        let from = pass as f64 * 100.0;
        let members: Vec<usize> = [60, 64, 67].iter().enumerate()
            .filter(|(_, pitch)| starts_of(&events, **pitch).iter().any(|position| *position >= from && *position < from + 100.0))
            .map(|(index, _)| index)
            .collect();
        assert_eq!(members.len(), 1, "pass {pass}: {members:?}");
        picked[members[0]] += 1;
    }
    assert!(picked.iter().all(|count| *count > 30), "every member gets picked: {picked:?}");
}

#[test]
fn play_one_only_picks_members_the_pass_plays() {
    let region = NoteRegion {position: 0.0, duration: 20000.0, loop_offset: 0.0, loop_duration: 100.0, mute: false, groove: None};
    let notes: Vec<NoteEvent> = [(0.0, 60), (50.0, 64), (150.0, 67)].iter().enumerate().map(|(index, (position, pitch))| {
        let mut note = NoteEvent::new(*position, 10.0, *pitch, 0.0, 1.0);
        note.key = index as u64 + 10;
        note.group = Some(group(100.0, true));
        note
    }).collect();
    let events = pull(&mut sequencer(region, &notes), 0.0, 20000.0);
    for pass in 0..200 {
        let from = pass as f64 * 100.0;
        let count = [60, 64].iter()
            .filter(|pitch| starts_of(&events, **pitch).iter().any(|position| *position >= from && *position < from + 100.0))
            .count();
        assert_eq!(count, 1, "pass {pass}: the member beyond the loop never wins");
    }
}

#[test]
fn play_one_never_picks_a_member_the_region_trims_away() {
    let notes: Vec<NoteEvent> = [(0.0, 60), (50.0, 64)].iter().enumerate().map(|(index, (position, pitch))| {
        let mut note = NoteEvent::new(*position, 10.0, *pitch, 0.0, 1.0);
        note.key = index as u64 + 10;
        note.group = Some(group(100.0, true));
        note
    }).collect();
    for seed in 0..40 {
        // the end is trimmed: only the member at 0 sounds
        let region = NoteRegion {position: 0.0, duration: 40.0, loop_offset: 0.0, loop_duration: 100.0, mute: false, groove: None};
        let mut trimmed_end = sequencer(region, &notes);
        trimmed_end.bind_seed(Rc::new(Cell::new(seed)));
        let events = pull(&mut trimmed_end, 0.0, 100.0);
        assert_eq!(starts_of(&events, 60).len(), 1, "seed {seed}: the end trim leaves one member, it plays");
        // the start is trimmed: the first pass holds only the member at 50, the second only the member at 0
        let region = NoteRegion {position: 0.0, duration: 100.0, loop_offset: 30.0, loop_duration: 100.0, mute: false, groove: None};
        let mut trimmed_start = sequencer(region, &notes);
        trimmed_start.bind_seed(Rc::new(Cell::new(seed)));
        let events = pull(&mut trimmed_start, 0.0, 100.0);
        assert_eq!(starts_of(&events, 64), vec![20.0], "seed {seed}: the first pass plays its only member");
        assert_eq!(starts_of(&events, 60), vec![70.0], "seed {seed}: the second pass plays its only member");
    }
}

// the two halves of a region cut at 50, sharing one collection and one loop pass
struct CutHalves {
    notes: EventCollection<NoteEvent>
}

impl NoteTrackAccess for CutHalves {
    fn for_each_region(&self, from: f64, to: f64, visit: &mut dyn FnMut(&NoteRegion, &EventCollection<NoteEvent>)) {
        for region in [
            NoteRegion {position: 0.0, duration: 50.0, loop_offset: 0.0, loop_duration: 100.0, mute: false, groove: None},
            NoteRegion {position: 50.0, duration: 50.0, loop_offset: 50.0, loop_duration: 100.0, mute: false, groove: None}
        ] {
            if region.position < to && region.complete() > from {
                visit(&region, &self.notes)
            }
        }
    }
    fn clip_info(&self, _clip: &[u8; 16]) -> Option<(f64, bool)> {
        None
    }
    fn clip_events(&self, _clip: &[u8; 16], _visit: &mut dyn FnMut(&EventCollection<NoteEvent>)) {}
    fn warp(&self, _groove: &[u8; 16], position: f64) -> f64 {position}
    fn unwarp(&self, _groove: &[u8; 16], position: f64) -> f64 {position}
}

impl NoteContentSource for CutHalves {
    fn for_each_track(&self, visit: &mut dyn FnMut(&[u8; 16], &dyn NoteTrackAccess)) {
        visit(&TRACK, self)
    }
}

#[test]
fn play_one_picks_per_half_when_a_cut_region_shares_its_collection() {
    let mut collection = EventCollection::new();
    for (index, (position, pitch)) in [(10.0, 60), (60.0, 64)].iter().enumerate() {
        let mut note = NoteEvent::new(*position, 10.0, *pitch, 0.0, 1.0);
        note.key = index as u64 + 10;
        note.group = Some(group(100.0, true));
        collection.add(note);
    }
    let mut sequencer = NoteSequencer::new(Box::new(CutHalves {notes: collection}), Rc::new(RefCell::new(ClipSequencer::new())));
    let events = pull(&mut sequencer, 0.0, 100.0);
    assert_eq!(starts_of(&events, 60), vec![10.0], "the left half plays its only member");
    assert_eq!(starts_of(&events, 64), vec![60.0], "the right half plays its only member, also in the same block");
}

#[test]
fn play_one_keeps_a_ratchet_member_that_starts_before_the_region_but_repeats_inside() {
    let mut ratchet = NoteEvent::new(0.0, 100.0, 60, 0.0, 1.0);
    ratchet.key = 10;
    ratchet.play_count = 4;
    ratchet.group = Some(group(100.0, true));
    let mut other = NoteEvent::new(80.0, 10.0, 64, 0.0, 1.0);
    other.key = 11;
    other.group = Some(group(100.0, true));
    let mut ratchet_wins = 0;
    for seed in 0..40 {
        let region = NoteRegion {position: 30.0, duration: 70.0, loop_offset: 30.0, loop_duration: 100.0, mute: false, groove: None};
        let mut trimmed = sequencer(region, &[ratchet, other]);
        trimmed.bind_seed(Rc::new(Cell::new(seed)));
        let events = pull(&mut trimmed, 0.0, 100.0);
        let (parts, single) = (starts_of(&events, 60), starts_of(&events, 64));
        assert!(parts.is_empty() != single.is_empty(), "seed {seed}: exactly one member plays: {parts:?} {single:?}");
        if !parts.is_empty() {
            assert_eq!(parts, vec![50.0, 75.0], "seed {seed}: the repeats inside the region play");
            ratchet_wins += 1;
        }
    }
    assert!(ratchet_wins > 5 && ratchet_wins < 35, "both members win sometimes: {ratchet_wins}");
}

#[test]
fn play_one_never_picks_a_ratchet_whose_parts_all_start_before_the_region() {
    let mut ratchet = NoteEvent::new(0.0, 100.0, 60, 0.0, 1.0);
    ratchet.key = 10;
    ratchet.play_count = 4;
    ratchet.group = Some(group(100.0, true));
    let mut other = NoteEvent::new(85.0, 10.0, 64, 0.0, 1.0);
    other.key = 11;
    other.group = Some(group(100.0, true));
    for seed in 0..40 {
        // the parts start at 0, 25, 50 and 75, the region starts at 80
        let region = NoteRegion {position: 80.0, duration: 20.0, loop_offset: 80.0, loop_duration: 100.0, mute: false, groove: None};
        let mut trimmed = sequencer(region, &[ratchet, other]);
        trimmed.bind_seed(Rc::new(Cell::new(seed)));
        let events = pull(&mut trimmed, 0.0, 100.0);
        assert_eq!(starts_of(&events, 64), vec![85.0], "seed {seed}: the only member with a part inside plays");
    }
}

#[test]
fn play_one_decides_like_the_sequencer_plays_when_a_region_starts_on_a_part() {
    for curve in [0.0f32, -3.0, 1.0] {
        let mut ratchet = NoteEvent::new(0.0, 240.0, 60, 0.0, 1.0);
        ratchet.key = 10;
        ratchet.play_count = 3;
        ratchet.play_curve = curve;
        ratchet.group = Some(group(100.0, true));
        let mut other = NoteEvent::new(200.0, 10.0, 64, 0.0, 1.0);
        other.key = 11;
        other.group = Some(group(100.0, true));
        let start = value::note::curve_func(1.0 / 3.0, curve as f64) * 240.0;
        for seed in 0..40 {
            let region = NoteRegion {position: start, duration: 240.0 - start, loop_offset: start, loop_duration: 240.0, mute: false, groove: None};
            let mut trimmed = sequencer(region, &[ratchet, other]);
            trimmed.bind_seed(Rc::new(Cell::new(seed)));
            let mut events = Vec::new();
            let mut from = 0.0;
            while from < 240.0 {
                events.extend(pull(&mut trimmed, from, from + 32.0));
                from += 32.0;
            }
            let (parts, single) = (starts_of(&events, 60), starts_of(&events, 64));
            assert!(parts.is_empty() != single.is_empty(), "curve {curve}, seed {seed}: exactly one member plays: {parts:?} {single:?}");
        }
    }
}

#[test]
fn repeat_length_and_velocity_fade_shape_the_parts() {
    let region = NoteRegion {position: 0.0, duration: 960.0, loop_offset: 0.0, loop_duration: 960.0, mute: false, groove: None};
    let mut note = NoteEvent::new(0.0, 160.0, 60, 0.0, 0.9);
    note.play_count = 4;
    note.repeat_length = 0.5;
    note.velocity_fade = -1.0;
    let parts: Vec<(f64, f64, f32)> = pull(&mut sequencer(region, &[note]), 0.0, 960.0).iter().filter_map(|event| match event {
        Event::NoteStart {position, duration, velocity, ..} => Some((*position, *duration, *velocity)),
        _ => None
    }).collect();
    assert_eq!(parts.iter().map(|(position, _, _)| *position).collect::<Vec<_>>(), vec![0.0, 40.0, 80.0, 120.0]);
    assert!(parts.iter().all(|(_, duration, _)| *duration == 20.0), "half of each 40 pulse part: {parts:?}");
    let velocities: Vec<f32> = parts.iter().map(|(_, _, velocity)| *velocity).collect();
    let expected = [0.9, 0.6, 0.3, 0.0];
    velocities.iter().zip(expected).for_each(|(got, want)| assert!((got - want).abs() < 1e-6, "{velocities:?}"));
}

#[test]
fn the_hash_is_pinned() {
    // Changing these values changes which notes play in every project.
    assert_eq!(hash_unit(0, 0.0, 0, 0), PINNED[0]);
    assert_eq!(hash_unit(4711, 960.0, 12345, 1), PINNED[1]);
}

#[test]
fn play_count_ratchets_the_note_linearly() {
    // playCount 4, curve 0 (linear): a 40-pulse note at 10 ratchets every 10 pulses, nothing plays before the note
    let region = NoteRegion {position: 0.0, duration: 100.0, loop_offset: 0.0, loop_duration: 100.0, mute: false, groove: None};
    let mut note = NoteEvent::new(10.0, 40.0, 60, 0.0, 1.0);
    note.play_count = 4;
    let mut sequencer = sequencer(region, &[note]);
    let events = pull(&mut sequencer, 0.0, 100.0);
    let starts: Vec<(f64, f64)> = events.iter().filter_map(|event| match event {
        Event::NoteStart {position, duration, ..} => Some((*position, *duration)),
        _ => None
    }).collect();
    assert_eq!(starts.len(), 4, "four repeats, none before the note: {starts:?}");
    for (index, (position, duration)) in starts.iter().enumerate() {
        assert!((position - (10.0 + index as f64 * 10.0)).abs() < 1.0e-9, "repeat {index} at {position}");
        assert!((duration - 10.0).abs() < 1.0e-9, "repeat {index} duration {duration}");
    }
}

#[test]
fn a_negative_curve_plays_every_part_also_when_a_block_starts_before_the_note() {
    let region = NoteRegion {position: 0.0, duration: 200.0, loop_offset: 0.0, loop_duration: 200.0, mute: false, groove: None};
    let mut note = NoteEvent::new(10.0, 100.0, 60, 0.0, 1.0);
    note.play_count = 4;
    note.play_curve = -1.0;
    let mut sequencer = sequencer(region, &[note]);
    let mut events = Vec::new();
    let mut from = 0.0;
    while from < 200.0 {
        events.extend(pull(&mut sequencer, from, from + 32.0));
        from += 32.0;
    }
    assert_eq!(starts_of(&events, 60), vec![10.0, 16.25, 35.0, 66.25]);
}

#[test]
fn a_ratchet_spanning_blocks_retriggers_via_the_lookback() {
    // The note STARTS before the second block's window; the max-duration lookback must still find it so
    // the repeats inside the window fire (TS iterates from `localStart - collection.maxDuration`).
    let region = NoteRegion {position: 0.0, duration: 200.0, loop_offset: 0.0, loop_duration: 200.0, mute: false, groove: None};
    let mut note = NoteEvent::new(0.0, 160.0, 60, 0.0, 1.0);
    note.play_count = 4; // repeats at 0, 40, 80, 120
    let mut sequencer = sequencer(region, &[note]);
    let first = pull(&mut sequencer, 0.0, 50.0);
    assert_eq!(first.iter().filter(|event| matches!(event, Event::NoteStart {..})).count(), 2, "repeats 0 + 40: {first:?}");
    let second = pull(&mut sequencer, 50.0, 130.0);
    let starts: Vec<f64> = second.iter().filter_map(|event| match event {
        Event::NoteStart {position, ..} => Some(*position),
        _ => None
    }).collect();
    assert_eq!(starts, vec![80.0, 120.0], "the lookback finds the running ratchet: {second:?}");
}

struct TrackWithClip {
    region: NoteRegion,
    region_notes: EventCollection<NoteEvent>,
    clip_notes: EventCollection<NoteEvent>,
    clip: [u8; 16]
}

impl NoteTrackAccess for TrackWithClip {
    fn for_each_region(&self, from: f64, to: f64, visit: &mut dyn FnMut(&NoteRegion, &EventCollection<NoteEvent>)) {
        if self.region.position < to && self.region.complete() > from {
            visit(&self.region, &self.region_notes)
        }
    }
    fn clip_info(&self, clip: &[u8; 16]) -> Option<(f64, bool)> {
        (clip == &self.clip).then_some((960.0, true))
    }
    fn clip_events(&self, clip: &[u8; 16], visit: &mut dyn FnMut(&EventCollection<NoteEvent>)) {
        if clip == &self.clip {
            visit(&self.clip_notes)
        }
    }
}

impl NoteContentSource for TrackWithClip {
    fn for_each_track(&self, visit: &mut dyn FnMut(&[u8; 16], &dyn NoteTrackAccess)) {
        visit(&TRACK, self)
    }
}

#[test]
fn a_launched_clip_replaces_the_timeline_at_the_handover() {
    const CLIP: [u8; 16] = [9; 16];
    let clips = Rc::new(RefCell::new(ClipSequencer::new()));
    let mut region_notes = EventCollection::new();
    region_notes.add(NoteEvent::new(3850.0, 10.0, 60, 0.0, 1.0));
    let mut clip_notes = EventCollection::new();
    clip_notes.add(NoteEvent::new(0.0, 10.0, 72, 0.0, 1.0));
    let source = TrackWithClip {
        region: NoteRegion {position: 0.0, duration: 7680.0, loop_offset: 0.0, loop_duration: 7680.0, mute: false, groove: None},
        region_notes,
        clip_notes,
        clip: CLIP
    };
    let mut sequencer = NoteSequencer::new(Box::new(source), clips.clone());
    clips.borrow_mut().schedule_play(TRACK, CLIP);
    // The handover lands on the bar (3840): the clip note plays there, the timeline note at 3850 does not.
    let events = pull(&mut sequencer, 3800.0, 3900.0);
    assert!(events.iter().any(|event| matches!(event, Event::NoteStart {pitch: 72, position, ..} if *position == 3840.0)),
        "the clip note starts at the bar: {events:?}");
    assert!(!events.iter().any(|event| matches!(event, Event::NoteStart {pitch: 60, ..})),
        "the timeline is suppressed while the clip plays: {events:?}");
    // The clip cycles at ITS duration (960): the next repetition starts at 4800.
    let events = pull(&mut sequencer, 4790.0, 4810.0);
    assert!(events.iter().any(|event| matches!(event, Event::NoteStart {pitch: 72, position, ..} if *position == 4800.0)),
        "the clip loops at its own duration: {events:?}");
}

fn chance_region() -> (NoteRegion, Vec<NoteEvent>) {
    let region = NoteRegion {position: 0.0, duration: 9600.0, loop_offset: 0.0, loop_duration: 9600.0, mute: false, groove: None};
    let notes = (0..96).map(|step| {
        let mut note = NoteEvent::new(step as f64 * 100.0, 300.0, 60, 0.0, 1.0);
        note.chance = 50.0;
        note
    }).collect();
    (region, notes)
}

fn kept_positions(sequencer: &mut NoteSequencer, shift: f64) -> Vec<f64> {
    let mut kept = Vec::new();
    let mut position = 0.0;
    while position < 9600.0 {
        for event in pull(sequencer, (position + shift).max(0.0), position + 64.0 + shift) {
            if let Event::NoteStart {position, ..} = event {
                kept.push(position)
            }
        }
        position += 64.0;
    }
    kept
}

#[test]
fn layers_pulling_identical_windows_resolve_chance_identically() {
    // Composite layers each own a sequencer with the SAME seed: identical keep / drop.
    let (region, notes) = chance_region();
    let first = kept_positions(&mut sequencer(region, &notes), 0.0);
    let (region, notes) = chance_region();
    let second = kept_positions(&mut sequencer(region, &notes), 0.0);
    assert!(first.len() > 20 && first.len() < 76, "chance 50 keeps about half: {}", first.len());
    assert_eq!(first, second);
}

#[test]
fn a_layer_with_shifted_windows_resolves_chance_identically() {
    // The decision hashes the note and its position, so a layer whose windows are shifted (its own
    // Zeitgeist) keeps and drops the same notes as its siblings.
    let (region, notes) = chance_region();
    let straight = kept_positions(&mut sequencer(region, &notes), 0.0);
    let (region, notes) = chance_region();
    let mut shifted = sequencer(region, &notes);
    shifted.set_chase_notes(false);
    let shifted = kept_positions(&mut shifted, 45.0);
    let covered: Vec<f64> = straight.into_iter().filter(|position| *position >= 45.0).collect();
    assert_eq!(covered, shifted, "the shifted windows start at 45");
}

fn starts(events: &[Event]) -> Vec<(f64, f64)> {
    events.iter().filter_map(|event| match event {
        Event::NoteStart {position, duration, ..} => Some((*position, *duration)),
        _ => None
    }).collect()
}

#[test]
fn a_grooved_region_moves_its_notes_and_keeps_their_length() {
    let region = NoteRegion {position: 0.0, duration: 100.0, loop_offset: 0.0, loop_duration: 100.0, mute: false, groove: Some(GROOVE)};
    let mut sequencer = sequencer(region, &[NoteEvent::new(10.0, 20.0, 60, 0.0, 1.0)]);
    assert!(starts(&pull(&mut sequencer, 0.0, 30.0)).is_empty(), "nothing before the grooved start");
    let events = pull(&mut sequencer, 30.0, 60.0);
    assert_eq!(starts(&events), vec![(40.0, 20.0)]);
    assert!(events.iter().any(|event| matches!(event, Event::NoteComplete {position, ..} if *position == 60.0)) ||
        pull(&mut sequencer, 60.0, 90.0).iter().any(|event| matches!(event, Event::NoteComplete {position, ..} if *position == 60.0)),
        "released at 60");
}

#[test]
fn an_offset_groove_moves_every_cycle_alike() {
    let region = NoteRegion {position: 0.0, duration: 300.0, loop_offset: 0.0, loop_duration: 100.0, mute: false, groove: Some(GROOVE)};
    let mut sequencer = sequencer(region, &[NoteEvent::new(0.0, 10.0, 60, 0.0, 1.0), NoteEvent::new(50.0, 10.0, 62, 0.0, 1.0)]);
    let mut all = Vec::new();
    for block in 0..30 {
        all.extend(starts(&pull(&mut sequencer, block as f64 * 10.0, (block + 1) as f64 * 10.0)));
    }
    assert_eq!(all.iter().map(|start| start.0).collect::<Vec<_>>(), vec![30.0, 80.0, 130.0, 180.0, 230.0, 280.0]);
}

#[test]
fn a_note_the_groove_moves_into_the_next_cycle_sounds_there_one_moved_past_the_region_end_does_not() {
    let region = NoteRegion {position: 0.0, duration: 200.0, loop_offset: 0.0, loop_duration: 100.0, mute: false, groove: Some(GROOVE)};
    let mut sequencer = sequencer(region, &[NoteEvent::new(20.0, 10.0, 60, 0.0, 1.0), NoteEvent::new(80.0, 10.0, 62, 0.0, 1.0)]);
    let mut all = Vec::new();
    for block in 0..20 {
        all.extend(starts(&pull(&mut sequencer, block as f64 * 10.0, (block + 1) as f64 * 10.0)));
    }
    assert_eq!(all.iter().map(|start| start.0).collect::<Vec<_>>(), vec![50.0, 110.0, 150.0]);
}

#[test]
fn a_note_moved_past_the_region_end_stays_silent_also_when_a_block_spans_the_end() {
    let region = NoteRegion {position: 0.0, duration: 200.0, loop_offset: 0.0, loop_duration: 100.0, mute: false, groove: Some(GROOVE)};
    let mut sequencer = sequencer(region, &[NoteEvent::new(20.0, 10.0, 60, 0.0, 1.0), NoteEvent::new(80.0, 10.0, 62, 0.0, 1.0)]);
    let mut all = Vec::new();
    for block in 0..12 {
        all.extend(starts(&pull(&mut sequencer, block as f64 * 20.0 - 5.0, block as f64 * 20.0 + 15.0)));
    }
    assert_eq!(all.iter().map(|start| start.0).collect::<Vec<_>>(), vec![50.0, 110.0, 150.0]);
}

#[test]
fn a_grooved_region_starts_its_groove_where_its_loop_starts() {
    // the region starts 40 into its content, the groove still counts from the content start
    let region = NoteRegion {position: 1000.0, duration: 60.0, loop_offset: 40.0, loop_duration: 100.0, mute: false, groove: Some(GROOVE)};
    let mut sequencer = sequencer(region, &[NoteEvent::new(50.0, 10.0, 60, 0.0, 1.0)]);
    let mut all = Vec::new();
    for block in 0..20 {
        let from = 1000.0 + block as f64 * 5.0;
        all.extend(starts(&pull(&mut sequencer, from, from + 5.0)));
    }
    assert_eq!(all.iter().map(|start| start.0).collect::<Vec<_>>(), vec![1040.0]);
}

#[test]
fn the_groove_runs_on_across_loop_cycles_instead_of_restarting() {
    // a 100 loop played 4 times, the groove doubles every distance from the loop start: cycle k's note at 10 sounds at
    // 2 * (100k + 10), the ones past the region end (400) do not
    let region = NoteRegion {position: 0.0, duration: 400.0, loop_offset: 0.0, loop_duration: 100.0, mute: false, groove: Some(STRETCH)};
    let mut sequencer = sequencer(region, &[NoteEvent::new(10.0, 5.0, 60, 0.0, 1.0)]);
    let mut all = Vec::new();
    for block in 0..80 {
        all.extend(starts(&pull(&mut sequencer, block as f64 * 10.0, (block + 1) as f64 * 10.0)));
    }
    assert_eq!(all, vec![(20.0, 10.0), (220.0, 10.0)]);
}

// note chasing: a reading block after a non-reading or discontinuous one starts the plain notes still sounding

fn long_region() -> NoteRegion {
    NoteRegion {position: 0.0, duration: 1000.0, loop_offset: 0.0, loop_duration: 1000.0, mute: false, groove: None}
}

// (position, duration, pitch) of every note-on
fn note_ons(events: &[Event]) -> Vec<(f64, f64, u8)> {
    events.iter().filter_map(|event| match event {
        Event::NoteStart {position, duration, pitch, ..} => Some((*position, *duration, *pitch)),
        _ => None
    }).collect()
}

#[test]
fn play_from_stop_inside_a_note_starts_it_at_the_playhead() {
    let mut sequencer = sequencer(long_region(), &[NoteEvent::new(0.0, 400.0, 60, 0.0, 1.0)]);
    let events = pull(&mut sequencer, 200.0, 210.0);
    assert_eq!(note_ons(&events), vec![(200.0, 200.0, 60)], "{events:?}");
    let Event::NoteStart {id, ..} = events[0] else {unreachable!()};
    let rest = pull(&mut sequencer, 210.0, 500.0);
    assert_eq!(rest, vec![Event::NoteComplete {id, position: 400.0, pitch: 60}], "completes at its original end");
}

#[test]
fn play_from_pause_inside_a_note_chases_without_a_discontinuous_flag() {
    let mut sequencer = sequencer(long_region(), &[NoteEvent::new(0.0, 400.0, 60, 0.0, 1.0)]);
    assert_eq!(note_ons(&pull(&mut sequencer, 0.0, 100.0)), vec![(0.0, 400.0, 60)]);
    let paused = pull_with(&mut sequencer, 100.0, 110.0, PAUSED);
    assert!(matches!(paused[..], [Event::NoteComplete {position, ..}] if position == 100.0), "{paused:?}");
    assert_eq!(note_ons(&pull(&mut sequencer, 100.0, 110.0)), vec![(100.0, 300.0, 60)]);
}

#[test]
fn a_seek_into_a_note_completes_the_held_note_before_chasing_it() {
    let mut sequencer = sequencer(long_region(), &[NoteEvent::new(0.0, 400.0, 60, 0.0, 1.0)]);
    let Event::NoteStart {id: held, ..} = pull(&mut sequencer, 0.0, 100.0)[0] else {panic!("expected a note-on")};
    let events = pull_with(&mut sequencer, 200.0, 210.0, JUMP);
    assert_eq!(events.len(), 2, "{events:?}");
    assert_eq!(events[0], Event::NoteComplete {id: held, position: 200.0, pitch: 60});
    assert!(matches!(events[1], Event::NoteStart {id, position, duration, ..} if id != held && position == 200.0 && duration == 200.0),
        "{events:?}");
}

#[test]
fn continuous_blocks_after_a_chase_start_the_note_only_once() {
    let mut sequencer = sequencer(long_region(), &[NoteEvent::new(0.0, 400.0, 60, 0.0, 1.0)]);
    assert_eq!(note_ons(&pull(&mut sequencer, 200.0, 210.0)).len(), 1);
    for block in 0..20 {
        let from = 210.0 + block as f64 * 10.0;
        assert!(note_ons(&pull(&mut sequencer, from, from + 10.0)).is_empty(), "block at {from}");
    }
}

#[test]
fn a_note_starting_at_the_chase_point_starts_once_and_one_ending_there_is_not_chased() {
    let notes = [NoteEvent::new(200.0, 100.0, 60, 0.0, 1.0), NoteEvent::new(100.0, 100.0, 62, 0.0, 1.0)];
    let mut sequencer = sequencer(long_region(), &notes);
    assert_eq!(note_ons(&pull(&mut sequencer, 200.0, 210.0)), vec![(200.0, 100.0, 60)]);
}

#[test]
fn truncate_mode_caps_a_chased_note_at_the_cycle_end() {
    let region = NoteRegion {position: 0.0, duration: 600.0, loop_offset: 0.0, loop_duration: 300.0, mute: false, groove: None};
    let mut sequencer = sequencer(region, &[NoteEvent::new(50.0, 500.0, 60, 0.0, 1.0)]);
    sequencer.set_truncate_at_region_end(true);
    let events = pull(&mut sequencer, 290.0, 295.0);
    assert_eq!(note_ons(&events), vec![(290.0, 10.0, 60)]);
    let Event::NoteStart {id, ..} = events[0] else {unreachable!()};
    assert!(pull(&mut sequencer, 295.0, 300.0).is_empty());
    assert_eq!(pull(&mut sequencer, 300.0, 305.0), vec![Event::NoteComplete {id, position: 300.0, pitch: 60}]);
}

#[test]
fn a_note_before_the_trimmed_left_edge_is_not_chased() {
    // the region shows content from 100 on, so the note at 50 lies before its left edge
    let region = NoteRegion {position: 1000.0, duration: 500.0, loop_offset: 100.0, loop_duration: 2000.0, mute: false, groove: None};
    let notes = [NoteEvent::new(50.0, 400.0, 60, 0.0, 1.0), NoteEvent::new(150.0, 400.0, 62, 0.0, 1.0)];
    let mut sequencer = sequencer(region, &notes);
    assert_eq!(note_ons(&pull(&mut sequencer, 1200.0, 1210.0)), vec![(1200.0, 250.0, 62)]);
}

#[test]
fn a_loop_pass_chases_its_own_notes_and_one_ringing_on_from_the_pass_before() {
    // the note at 50 rings into the second pass (until 450), the note at 0 starts that pass at 300
    let region = NoteRegion {position: 0.0, duration: 600.0, loop_offset: 0.0, loop_duration: 300.0, mute: false, groove: None};
    let notes = [NoteEvent::new(0.0, 100.0, 60, 0.0, 1.0), NoteEvent::new(50.0, 400.0, 62, 0.0, 1.0)];
    let mut looping = sequencer(region, &notes);
    assert_eq!(note_ons(&pull(&mut looping, 320.0, 330.0)), vec![(320.0, 130.0, 62), (320.0, 80.0, 60)]);
    assert_eq!(note_ons(&pull(&mut looping, 330.0, 360.0)), vec![(350.0, 400.0, 62)], "the pass plays on as before");
    let mut truncated = sequencer(region, &notes);
    truncated.set_truncate_at_region_end(true);
    assert_eq!(note_ons(&pull(&mut truncated, 320.0, 330.0)), vec![(320.0, 80.0, 60)], "truncate mode ends the note at the pass end");
}

#[test]
fn a_note_ringing_past_the_region_end_is_chased_after_the_region() {
    let region = NoteRegion {position: 0.0, duration: 100.0, loop_offset: 0.0, loop_duration: 100.0, mute: false, groove: None};
    let notes = [NoteEvent::new(50.0, 200.0, 60, 0.0, 1.0)];
    assert_eq!(note_ons(&pull(&mut sequencer(region, &notes), 150.0, 160.0)), vec![(150.0, 100.0, 60)]);
    let mut truncated = sequencer(region, &notes);
    truncated.set_truncate_at_region_end(true);
    assert!(note_ons(&pull(&mut truncated, 150.0, 160.0)).is_empty());
}

#[test]
fn a_chase_starts_exactly_the_notes_playing_through_has_sounding_there() {
    // a trimmed region loops a 100 pass: notes ring into the next pass and past the region end, the last pass
    // hides the note at 95, the note at 120 lies past the loop end and never sounds, GROOVE moves the note at 60
    // of the last pass past the region end, EARLIER moves the note at 30 of the first pass before the region start
    let looped = NoteRegion {position: 1000.0, duration: 450.0, loop_offset: 30.0, loop_duration: 100.0, mute: false, groove: None};
    let notes = [NoteEvent::new(10.0, 60.0, 60, 0.0, 1.0), NoteEvent::new(30.0, 40.0, 61, 0.0, 1.0), NoteEvent::new(40.0, 150.0, 62, 0.0, 1.0),
        NoteEvent::new(60.0, 100.0, 63, 0.0, 1.0), NoteEvent::new(95.0, 230.0, 64, 0.0, 1.0), NoteEvent::new(120.0, 50.0, 65, 0.0, 1.0)];
    let by_end = |first: &(f64, u8), second: &(f64, u8)| first.0.total_cmp(&second.0).then(first.1.cmp(&second.1));
    for groove in [None, Some(GROOVE), Some(EARLIER)] {
        let region = NoteRegion {groove, ..looped};
        for truncate in [false, true] {
            let mut through = sequencer(region, &notes);
            through.set_truncate_at_region_end(truncate);
            let played: Vec<(f64, f64, u8)> = (0..100).flat_map(|block| {
                let from = 900.0 + block as f64 * 10.0;
                note_ons(&pull(&mut through, from, from + 10.0))
            }).collect();
            let mut chased_any = false;
            for step in 0..120 {
                let point = 950.5 + step as f64 * 7.0;
                let mut chasing = sequencer(region, &notes);
                chasing.set_truncate_at_region_end(truncate);
                let mut chased: Vec<(f64, u8)> = note_ons(&pull(&mut chasing, point, point + 0.25)).iter()
                    .map(|(position, duration, pitch)| (position + duration, *pitch)).collect();
                let mut sounding: Vec<(f64, u8)> = played.iter().filter(|(start, duration, _)| *start < point && start + duration > point)
                    .map(|(start, duration, pitch)| (start + duration, *pitch)).collect();
                chased.sort_by(by_end);
                sounding.sort_by(by_end);
                assert_eq!(chased, sounding, "groove {groove:?}, truncate {truncate}, point {point}");
                chased_any |= !chased.is_empty();
            }
            assert!(chased_any);
        }
    }
}

#[test]
fn a_grooved_region_chases_like_a_straight_one_with_the_moved_notes() {
    // GROOVE moves every note 30 later: the note at 0 ends exactly at the chase point, the note at 100 rings through it
    let grooved = NoteRegion {groove: Some(GROOVE), ..long_region()};
    let content = [NoteEvent::new(0.0, 270.0, 60, 0.0, 1.0), NoteEvent::new(100.0, 400.0, 62, 0.0, 1.0)];
    let moved = [NoteEvent::new(30.0, 270.0, 60, 0.0, 1.0), NoteEvent::new(130.0, 400.0, 62, 0.0, 1.0)];
    let mut grooved = sequencer(grooved, &content);
    let mut straight = sequencer(long_region(), &moved);
    for (from, flags) in [(300.0, READ), (310.0, READ), (320.0, PAUSED), (320.0, READ), (500.0, JUMP), (510.0, READ), (520.0, READ)] {
        assert_eq!(pull_with(&mut grooved, from, from + 10.0, flags), pull_with(&mut straight, from, from + 10.0, flags), "block at {from}");
    }
    assert_eq!(note_ons(&pull_with(&mut sequencer(NoteRegion {groove: Some(GROOVE), ..long_region()}, &content), 300.0, 310.0, READ)),
        vec![(300.0, 230.0, 62)]);
}

#[test]
fn a_note_the_groove_moves_before_the_region_start_is_never_chased() {
    // EARLIER moves the note at 0 to 990, before the region, so it never sounds; the note at 20 lands inside at 1010
    let region = NoteRegion {position: 1000.0, duration: 1000.0, loop_offset: 0.0, loop_duration: 1000.0, mute: false, groove: Some(EARLIER)};
    let notes = [NoteEvent::new(0.0, 400.0, 60, 0.0, 1.0), NoteEvent::new(20.0, 400.0, 62, 0.0, 1.0)];
    let mut through = sequencer(region, &notes);
    let played: Vec<(f64, f64, u8)> = (0..60).flat_map(|block| {
        let from = 900.0 + block as f64 * 10.0;
        note_ons(&pull(&mut through, from, from + 10.0))
    }).collect();
    assert_eq!(played, vec![(1010.0, 400.0, 62)], "playing through");
    assert!(note_ons(&pull(&mut sequencer(region, &notes), 1000.0, 1010.0)).is_empty(), "playing from the region start");
    assert_eq!(note_ons(&pull(&mut sequencer(region, &notes), 1200.0, 1210.0)), vec![(1200.0, 210.0, 62)], "playing from inside");
}

#[test]
fn a_chased_note_plays_exactly_when_it_plays_from_its_start() {
    let (region, notes) = chance_region();
    let whole = kept_positions(&mut sequencer(region, &notes), 0.0);
    let (region, notes) = chance_region();
    let mut sequencer = sequencer(region, &notes);
    let mut chased_any = false;
    for step in 0..250 {
        let point = step as f64 * 37.0 + 1.0;
        let chased: Vec<f64> = note_ons(&pull_with(&mut sequencer, point, point + 1.0, JUMP)).iter()
            .filter(|(position, _, _)| *position == point)
            .map(|(_, duration, _)| point + duration - 300.0).collect();
        let sounding: Vec<f64> = whole.iter().copied().filter(|start| *start <= point && start + 300.0 > point).collect();
        assert_eq!(chased, sounding, "chase point {point}");
        chased_any |= !chased.is_empty();
    }
    assert!(chased_any);
}

#[test]
fn a_play_one_group_chases_the_member_it_plays_from_the_start() {
    let region = NoteRegion {position: 0.0, duration: 20000.0, loop_offset: 0.0, loop_duration: 100.0, mute: false, groove: None};
    let notes: Vec<NoteEvent> = [(0.0, 90.0, 60), (0.0, 90.0, 64), (50.0, 45.0, 67)].iter().enumerate().map(|(rank, (position, duration, pitch))| {
        let mut note = NoteEvent::new(*position, *duration, *pitch, 0.0, 1.0);
        note.key = rank as u64 + 10;
        note.group = Some(group(50.0, true));
        note
    }).collect();
    let played = pull(&mut sequencer(region, &notes), 0.0, 20000.0);
    let mut chasing = sequencer(region, &notes);
    let mut chased_any = false;
    for pass in 0..200 {
        let point = pass as f64 * 100.0 + 60.0;
        let winner: Vec<u8> = note_ons(&played).iter()
            .filter(|(position, _, _)| *position >= point - 60.0 && *position < point - 60.0 + 100.0)
            .map(|(_, _, pitch)| *pitch).collect();
        let chased: Vec<u8> = note_ons(&pull_with(&mut chasing, point, point + 1.0, JUMP)).iter().map(|(_, _, pitch)| *pitch).collect();
        assert_eq!(chased, winner, "pass {pass}");
        chased_any |= !chased.is_empty();
    }
    assert!(chased_any);
}

#[test]
fn ratchet_notes_play_the_same_with_chasing_on_and_off() {
    let region = NoteRegion {position: 0.0, duration: 400.0, loop_offset: 0.0, loop_duration: 200.0, mute: false, groove: None};
    let mut note = NoteEvent::new(0.0, 160.0, 60, 0.0, 1.0);
    note.play_count = 4;
    let mut on = sequencer(region, &[note]);
    let mut off = sequencer(region, &[note]);
    off.set_chase_notes(false);
    for (from, flags) in [(50.0, READ), (60.0, READ), (100.0, PAUSED), (100.0, READ), (30.0, JUMP), (250.0, JUMP), (260.0, READ)] {
        assert_eq!(pull_with(&mut on, from, from + 10.0, flags), pull_with(&mut off, from, from + 10.0, flags), "block at {from}");
    }
}

#[test]
fn with_chasing_off_a_note_started_before_the_playhead_stays_silent() {
    let looped = NoteRegion {position: 0.0, duration: 600.0, loop_offset: 0.0, loop_duration: 300.0, mute: false, groove: None};
    let notes = [NoteEvent::new(0.0, 400.0, 60, 0.0, 1.0), NoteEvent::new(250.0, 100.0, 62, 0.0, 1.0)];
    for region in [long_region(), looped, NoteRegion {groove: Some(GROOVE), ..long_region()}] {
        let mut sequencer = sequencer(region, &notes);
        sequencer.set_chase_notes(false);
        for (from, flags) in [(200.0, READ), (210.0, PAUSED), (210.0, READ), (320.0, JUMP)] {
            let starts = note_ons(&pull_with(&mut sequencer, from, from + 1.0, flags));
            assert!(starts.is_empty(), "block at {from}: {starts:?}");
        }
    }
}

#[test]
fn the_preference_cell_is_read_live_per_block() {
    let cell = Rc::new(Cell::new(false));
    let mut sequencer = sequencer(long_region(), &[NoteEvent::new(0.0, 400.0, 60, 0.0, 1.0)]);
    sequencer.bind_chase_preference(cell.clone());
    assert!(pull_with(&mut sequencer, 100.0, 110.0, JUMP).is_empty());
    cell.set(true);
    assert_eq!(note_ons(&pull_with(&mut sequencer, 200.0, 210.0, JUMP)), vec![(200.0, 200.0, 60)]);
}
