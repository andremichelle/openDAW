//! A launched clip with a groove: its notes move by the groove on the timeline grid the clip cycles on, also
//! when the groove moves them further than one block, and keep their length in truncate mode.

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
use value::note::NoteEvent;

const TRACK: [u8; 16] = [1; 16];
const CLIP: [u8; 16] = [9; 16];
const GROOVE: [u8; 16] = [7; 16];
const LENGTH: f64 = 1_000.0;

struct Content {
    grooved: bool,
    notes: EventCollection<NoteEvent>
}

impl NoteTrackAccess for Content {
    fn for_each_region(&self, _from: f64, _to: f64, _visit: &mut dyn FnMut(&NoteRegion, &EventCollection<NoteEvent>)) {}
    fn clip_info(&self, clip: &[u8; 16]) -> Option<(f64, bool)> {(clip == &CLIP).then_some((LENGTH, true))}
    fn clip_events(&self, clip: &[u8; 16], visit: &mut dyn FnMut(&EventCollection<NoteEvent>)) {
        if clip == &CLIP {visit(&self.notes)}
    }
    fn clip_groove(&self, clip: &[u8; 16]) -> Option<[u8; 16]> {(self.grooved && clip == &CLIP).then_some(GROOVE)}
    // GROOVE moves every position 30 later, six blocks of 5
    fn warp(&self, groove: &[u8; 16], position: f64) -> f64 {if groove == &GROOVE {position + 30.0} else {position}}
    fn unwarp(&self, groove: &[u8; 16], position: f64) -> f64 {if groove == &GROOVE {position - 30.0} else {position}}
}

impl NoteContentSource for Content {
    fn for_each_track(&self, visit: &mut dyn FnMut(&[u8; 16], &dyn NoteTrackAccess)) {visit(&TRACK, self)}
}

// plays three clip cycles in blocks of 5 and returns every note-on with its duration
fn play(grooved: bool, truncate: bool) -> Vec<(f64, f64)> {
    play_notes(grooved, truncate, &(0..10).map(|step| step as f64 * 100.0).collect::<Vec<_>>())
}

fn play_notes(grooved: bool, truncate: bool, positions: &[f64]) -> Vec<(f64, f64)> {
    let mut notes = EventCollection::new();
    for position in positions {
        notes.add(NoteEvent::new(*position, 10.0, 60, 0.0, 1.0));
    }
    let clips = Rc::new(RefCell::new(ClipSequencer::new()));
    let mut sequencer = NoteSequencer::new(Box::new(Content {grooved, notes}), clips.clone());
    sequencer.set_truncate_at_region_end(truncate);
    clips.borrow_mut().schedule_play(TRACK, CLIP);
    let flags = BlockFlags(BlockFlags::TRANSPORTING | BlockFlags::PLAYING);
    let mut starts = Vec::new();
    for block in 0..600 {
        let from = block as f64 * 5.0;
        sequencer.process_notes(from, from + 5.0, flags, &mut |event| {
            if let Event::NoteStart {position, duration, ..} = event {starts.push((position, duration))}
        });
    }
    starts
}

#[test]
fn a_grooved_clip_moves_every_note_by_more_than_a_block() {
    let straight = play(false, false);
    let grooved = play(true, false);
    assert!(straight.len() > 20, "the clip plays: {straight:?}");
    let expected: Vec<(f64, f64)> = straight.iter().map(|(position, duration)| (position + 30.0, *duration))
        .filter(|(position, _)| *position < 3_000.0).collect();
    assert_eq!(grooved, expected);
}

#[test]
fn truncate_mode_keeps_the_length_of_grooved_clip_notes() {
    let grooved = play(true, true);
    assert!(!grooved.is_empty());
    assert!(grooved.iter().all(|(_, duration)| *duration == 10.0), "{grooved:?}");
}

#[test]
fn a_grooved_clip_plays_a_note_the_groove_pushes_past_its_launch() {
    // launched at 0, the note at 990 of the cycle before lands at 20
    let grooved = play_notes(true, false, &[990.0]);
    assert_eq!(grooved.iter().map(|(position, _)| *position).collect::<Vec<_>>(), vec![20.0, 1_020.0, 2_020.0]);
}

#[test]
fn a_grooved_clip_keeps_playing_after_the_playhead_jumped_back() {
    let mut notes = EventCollection::new();
    for step in 0..10 {
        notes.add(NoteEvent::new(step as f64 * 100.0, 10.0, 60, 0.0, 1.0));
    }
    let clips = Rc::new(RefCell::new(ClipSequencer::new()));
    let mut sequencer = NoteSequencer::new(Box::new(Content {grooved: true, notes}), clips.clone());
    let flags = BlockFlags(BlockFlags::TRANSPORTING | BlockFlags::PLAYING);
    let mut run = |from: f64, blocks: usize, first_flags: BlockFlags| {
        let mut starts = Vec::new();
        for block in 0..blocks {
            let position = from + block as f64 * 5.0;
            let flags = if block == 0 {first_flags} else {flags};
            sequencer.process_notes(position, position + 5.0, flags, &mut |event| {
                if let Event::NoteStart {position, ..} = event {starts.push(position)}
            });
        }
        starts
    };
    // launched during bar 2, the clip starts at bar 3 (7680)
    run(0.0, 800, flags);
    clips.borrow_mut().schedule_play(TRACK, CLIP);
    run(4_000.0, 1_000, flags);
    // the loop jumps back to 0 while the clip keeps playing
    let after = run(0.0, 200, BlockFlags(BlockFlags::TRANSPORTING | BlockFlags::PLAYING | BlockFlags::DISCONTINUOUS));
    assert!(after.len() >= 9, "the clip goes on playing after the jump: {after:?}");
}

#[test]
fn a_launched_clip_chases_only_notes_starting_in_its_current_pass_and_not_when_it_starts() {
    // launched from stop on the bar at 3840, inside the pass 3000 to 4000, then paused and resumed at 4050:
    // the note at 200 still rings at the launch, the note at 900 rings into the next pass, the note at 40 of that
    // pass is chased; GROOVE moves the grooved notes 30 later, onto the straight ones
    let run = |grooved: bool, shift: f64| {
        let mut notes = EventCollection::new();
        for (position, duration) in [(40.0, 300.0), (200.0, 700.0), (900.0, 700.0)] {
            notes.add(NoteEvent::new(position - shift, duration, 60, 0.0, 1.0));
        }
        let clips = Rc::new(RefCell::new(ClipSequencer::new()));
        let mut sequencer = NoteSequencer::new(Box::new(Content {grooved, notes}), clips.clone());
        clips.borrow_mut().schedule_play(TRACK, CLIP);
        let read = BlockFlags(BlockFlags::TRANSPORTING | BlockFlags::PLAYING);
        let mut events = Vec::new();
        for (from, flags) in (0..42).map(|block| (3_840.0 + block as f64 * 5.0, read))
            .chain([(4_050.0, BlockFlags(0)), (4_050.0, read), (4_055.0, read)]) {
            sequencer.process_notes(from, from + 5.0, flags, &mut |event| events.push(event));
        }
        events
    };
    let straight = run(false, 0.0);
    assert_eq!(run(true, 30.0), straight);
    let starts: Vec<(f64, f64)> = straight.iter().filter_map(|event| match event {
        Event::NoteStart {position, duration, ..} => Some((*position, *duration)),
        _ => None
    }).collect();
    assert_eq!(starts, vec![(3_900.0, 700.0), (4_040.0, 300.0), (4_050.0, 290.0)]);
}
