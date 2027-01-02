//! The per-audio-unit note sequencer (TS `NoteSequencer`): a `NoteEventSource` that, per block, reads
//! its note regions from a `NoteContentSource`, resolves region looping with `locate_loops`, and emits
//! note-on events with globally-positioned `Event::NoteStart`. Notes that outlast the block are held in
//! one retainer (one per unit, so ids never collide across the unit's regions) and emit `NoteComplete`
//! when their span completes, or immediately on a transport stop / discontinuity (e.g. a loop wrap).
//!
//! RAW notes (live MIDI / on-screen keys, TS `pushRawNoteOn/Off`) and AUDITION notes (fixed-duration
//! previews, TS `auditionNote`) are emitted BEFORE the transport gate, so they sound while stopped too
//! (the paused render keeps the pulse range advancing).

use alloc::boxed::Box;
use alloc::rc::Rc;
use alloc::vec::Vec;
use core::cell::{Cell, RefCell};
use core::ops::Range;
use math::clamp;
use crate::host_random::HostRandom;
use value::event::{EventCollection, EventSpan};
use value::note::NoteEvent;
use value::note::{curve_func, inverse_curve_func, velocity_gain};
use value::region::locate_loops;
use value::retainer::EventSpanRetainer;
use crate::block_flags::BlockFlags;
use crate::event::Event;
use crate::clip_sequencer::{ClipInfo, ClipKey, ClipSequencer, Section};
use crate::note_event_source::NoteEventSource;
use crate::note_content_source::{NoteContentSource, NoteTrackAccess};

// A note held across blocks: its GLOBAL span (start + duration, truncated at the cycle / region end
// only in truncate mode), the id matching its note-on, and its pitch (for the note-off).
#[derive(Clone, Copy)]
struct RetainedNote {
    position: f64,
    duration: f64,
    id: u64,
    pitch: u8
}

impl value::event::Event for RetainedNote {
    fn position(&self) -> f64 {
        self.position
    }
}

impl EventSpan for RetainedNote {
    fn duration(&self) -> f64 {
        self.duration
    }
}

// A live (raw) note: gated by the physical key, `running` carries the emitted note-on's id once started
// (mirrors TS `RawNote`).
struct RawNote {
    pitch: u8,
    velocity: f32,
    gate: bool,
    running: Option<u64>
}

// A queued audition note (TS `ScheduledNote`), started at the next block with its fixed duration.
struct ScheduledNote {
    pitch: u8,
    duration: f64,
    velocity: f32
}

/// How a sequencer reads its tracks' launched clips: `Advance` drives the clip machine itself (a leaf unit,
/// a Playfield slot), `Shared` reads pure while `advance_clips` drives it once per block (composite layers).
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum ClipRead {
    Advance,
    Shared
}

/// The ONE clip advance per block for a source whose sequencers read `ClipRead::Shared`.
pub fn advance_clips(source: &dyn NoteContentSource, clips: &mut ClipSequencer, p0: f64, p1: f64, discontinuous: bool) {
    source.for_each_track(&mut |track, access| clips.advance(track, p0, p1, discontinuous, &LiveClipInfo {access}));
}

pub struct NoteSequencer {
    source: Box<dyn NoteContentSource>,
    clips: Rc<RefCell<ClipSequencer>>,
    clip_read: ClipRead,
    retainer: EventSpanRetainer<RetainedNote>,
    raw_notes: Vec<RawNote>,
    audition_queue: Vec<ScheduledNote>,
    audition_retainer: EventSpanRetainer<RetainedNote>,
    random: Decisions,
    next_id: u64,
    truncate_at_region_end: Rc<Cell<bool>>,
    pass: u32, // backward jumps since playback started (loop area, marker repeats), new chance rolls in every pass
    last_to: f64,
    chase_notes: Rc<Cell<bool>>,
    chase_on_loop_wrap: Rc<Cell<bool>>,
    was_reading: bool
}

impl NoteSequencer {
    pub fn new(source: Box<dyn NoteContentSource>, clips: Rc<RefCell<ClipSequencer>>) -> Self {
        Self {
            source,
            clips,
            clip_read: ClipRead::Advance,
            retainer: EventSpanRetainer::new(),
            raw_notes: Vec::new(),
            audition_queue: Vec::new(),
            audition_retainer: EventSpanRetainer::new(),
            random: Decisions {random: HostRandom::new(), winners: Vec::with_capacity(256), members: Vec::with_capacity(256)},
            next_id: 0,
            truncate_at_region_end: Rc::new(Cell::new(false)),
            pass: 0,
            last_to: f64::NAN,
            chase_notes: Rc::new(Cell::new(true)),
            chase_on_loop_wrap: Rc::new(Cell::new(true)),
            was_reading: false
        }
    }

    /// The TS preference `playback.truncateNotesAtRegionEnd` (default FALSE: a note rings past its
    /// region / loop-cycle end with its full duration).
    pub fn set_truncate_at_region_end(&mut self, value: bool) {
        self.truncate_at_region_end.set(value);
    }

    pub fn set_chase_notes(&mut self, value: bool) {
        self.chase_notes.set(value);
    }

    pub fn set_clip_read(&mut self, clip_read: ClipRead) {
        self.clip_read = clip_read;
    }

    /// Share the engine's `playback.truncateNotesAtRegionEnd` preference cell, so a live preference
    /// edit reaches every sequencer per block (TS reads `preferences.settings` inside `process`).
    pub fn bind_truncate_preference(&mut self, cell: Rc<Cell<bool>>) {
        self.truncate_at_region_end = cell;
    }

    pub fn bind_chase_preference(&mut self, cell: Rc<Cell<bool>>) {
        self.chase_notes = cell;
    }

    pub fn bind_loop_wrap_preference(&mut self, cell: Rc<Cell<bool>>) {
        self.chase_on_loop_wrap = cell;
    }

    pub fn bind_seed(&mut self, cell: Rc<Cell<u32>>) {
        self.random.random.bind_seed(cell);
    }
}

impl NoteEventSource for NoteSequencer {
    fn process_notes(&mut self, from: f64, to: f64, flags: BlockFlags, sink: &mut dyn FnMut(Event)) {
        let read = flags.has(BlockFlags::TRANSPORTING | BlockFlags::PLAYING);
        let discontinuous = flags.discontinuous();
        if !read || discontinuous {
            self.retainer.drain_all(|retained|
                sink(Event::NoteComplete {id: retained.id, position: from, pitch: retained.pitch}));
        } else {
            self.retainer.drain_linear_completed(to, |retained| {
                let position = clamp(retained.complete(), from, to);
                sink(Event::NoteComplete {id: retained.id, position, pitch: retained.pitch});
            });
        }
        let jump = discontinuous && (self.chase_on_loop_wrap.get() || !flags.has(BlockFlags::LOOP_WRAP));
        let chase = read && (jump || !self.was_reading) && self.chase_notes.get();
        self.was_reading = read;
        // AUDITION releases (TS: discontinuous -> stop all at `from`, else stop each at its clamped end).
        if discontinuous {
            self.audition_retainer.drain_all(|retained|
                sink(Event::NoteComplete {id: retained.id, position: from, pitch: retained.pitch}));
        } else {
            self.audition_retainer.drain_linear_completed(to, |retained| {
                let position = clamp(retained.complete(), from, to);
                sink(Event::NoteComplete {id: retained.id, position, pitch: retained.pitch});
            });
        }
        // RAW notes: start every note not yet running (infinite duration, released by its note-off), and
        // release + drop every gated-off note. Runs BEFORE the read gate, so live keys sound while stopped.
        let mut index = 0;
        while index < self.raw_notes.len() {
            if self.raw_notes[index].running.is_none() {
                let id = self.next_id;
                self.next_id += 1;
                let (pitch, velocity) = (self.raw_notes[index].pitch, self.raw_notes[index].velocity);
                sink(Event::NoteStart {id, position: from, duration: f64::INFINITY, pitch, cent: 0.0, velocity});
                self.raw_notes[index].running = Some(id);
            }
            if self.raw_notes[index].gate {
                index += 1;
            } else {
                let RawNote {pitch, running, ..} = self.raw_notes.remove(index);
                sink(Event::NoteComplete {id: running.expect("raw note never started"), position: from, pitch});
            }
        }
        // QUEUED auditions replace the currently retained ones (TS: stop all retained at `from`, then start
        // each queued with its fixed duration).
        if !self.audition_queue.is_empty() {
            self.audition_retainer.drain_all(|retained|
                sink(Event::NoteComplete {id: retained.id, position: from, pitch: retained.pitch}));
            for ScheduledNote {pitch, duration, velocity} in self.audition_queue.drain(..) {
                let id = self.next_id;
                self.next_id += 1;
                sink(Event::NoteStart {id, position: from, duration, pitch, cent: 0.0, velocity});
                self.audition_retainer.add_and_retain(RetainedNote {position: from, duration, id, pitch});
            }
        }
        if !read {
            self.pass = 0;
            self.last_to = f64::NAN;
            return;
        }
        if discontinuous && from < self.last_to {
            self.pass = self.pass.wrapping_add(1);
        }
        self.last_to = to;
        self.random.random.set_cycle(self.pass);
        let truncate = self.truncate_at_region_end.get();
        let Self {source, retainer, random, next_id, clips, clip_read, ..} = self;
        random.winners.clear();
        let shared = *clip_read == ClipRead::Shared;
        let mut clips = clips.borrow_mut();
        source.for_each_track(&mut |track, access| {
            let info = LiveClipInfo {access};
            let mut on_section = |section: Section| {
                match section.clip {
                    // Timeline: the track's regions within the section (TS `#processRegions`).
                    None => access.for_each_region(if chase {f64::NEG_INFINITY} else {section.from}, section.to, &mut |region, notes| {
                        if region.mute {
                            return; // TS `#processRegions`: `region.mute -> continue` — a muted region emits no notes
                        }
                        if let Some(groove) = region.groove {
                            // the groove runs on from where the region's loop starts
                            let origin = region.position - region.loop_offset;
                            let grooved = Grooved {access, groove, origin, length: region.loop_duration,
                                low: region.position - origin, high: region.complete() - origin, truncate};
                            process_grooved(notes, &grooved, section.from.max(region.position), section.to.min(region.complete()),
                                chase.then_some(grooved.low), retainer, random, next_id, sink);
                            return;
                        }
                        let reach = if chase {notes.max_duration()} else {0.0};
                        for cycle in locate_loops(region.position, region.complete(), region.loop_offset, region.loop_duration, section.from - reach, section.to) {
                            // TS: `end = truncateNotesAtRegionEnd ? min(rawEnd, region.complete) : Infinity` — by
                            // default a note keeps its FULL duration and rings past the region / cycle end.
                            let end = if truncate { cycle.raw_end.min(region.complete()) - cycle.raw_start } else { f64::INFINITY };
                            let local_from = cycle.result_start.max(section.from) - cycle.raw_start;
                            let local_to = cycle.result_end.max(section.from) - cycle.raw_start;
                            let audible = ((region.position - cycle.raw_start).max(0.0), (region.complete() - cycle.raw_start).min(region.loop_duration));
                            process_collection(notes, local_from, local_to, cycle.raw_start, end, audible, chase, retainer, random, next_id, sink);
                        }
                    }),
                    // A launched clip: its collection cycles at the CLIP duration (TS `#processClip`).
                    Some(clip) => {
                        let Some((clip_duration, _)) = access.clip_info(&clip) else { return };
                        let chase = chase && !section.started;
                        // the groove runs on the timeline grid the clip cycles on
                        let groove = access.clip_groove(&clip).map(|groove| Grooved {access, groove, origin: 0.0,
                            length: clip_duration, low: f64::NEG_INFINITY, high: f64::INFINITY, truncate});
                        access.clip_events(&clip, &mut |notes| {
                            let clip_start = quantize_floor(section.from, clip_duration);
                            if let Some(grooved) = &groove {
                                process_grooved(notes, grooved, section.from, section.to, chase.then_some(clip_start), retainer, random, next_id, sink);
                                return;
                            }
                            let clip_end = clip_start + clip_duration;
                            let truncate_end = if truncate { clip_duration } else { f64::INFINITY };
                            if section.to > clip_end {
                                process_collection(notes, section.from - clip_start, clip_duration, clip_start, truncate_end, (0.0, clip_duration), chase, retainer, random, next_id, sink);
                                process_collection(notes, 0.0, section.to - clip_end, clip_end, truncate_end, (0.0, clip_duration), chase, retainer, random, next_id, sink);
                            } else {
                                process_collection(notes, section.from - clip_start, section.to - clip_start, clip_start, truncate_end, (0.0, clip_duration), chase, retainer, random, next_id, sink);
                            }
                        });
                    }
                }
            };
            if shared {
                clips.sections_shared(track, from, to, &info, &mut on_section);
            } else {
                clips.iterate(track, from, to, &info, &mut on_section);
            }
        });
        drop(clips);
        // TS re-drains after region processing, "in case they complete in the same block".
        retainer.drain_linear_completed(to, |retained| {
            let position = clamp(retained.complete(), from, to);
            sink(Event::NoteComplete {id: retained.id, position, pitch: retained.pitch});
        });
    }

    fn push_raw_note_on(&mut self, pitch: u8, velocity: f32) {
        self.raw_notes.push(RawNote {pitch, velocity, gate: true, running: None});
    }

    // Gate off the FIRST held note of that pitch; a never-started one (pressed and released between
    // two blocks) is cancelled outright. Other pitches' pending notes are untouched — the TS original
    // dropped every never-started note it walked past, wiping simultaneous note-ons (a chord strum).
    fn push_raw_note_off(&mut self, pitch: u8) {
        let Some(index) = self.raw_notes.iter()
            .position(|note| note.pitch == pitch && note.gate) else {
            return;
        };
        if self.raw_notes[index].running.is_none() {
            self.raw_notes.remove(index);
        } else {
            self.raw_notes[index].gate = false;
        }
    }

    fn audition_note(&mut self, pitch: u8, duration: f64, velocity: f32) {
        self.audition_queue.push(ScheduledNote {pitch, duration, velocity});
    }
}

// Bridge the sequencer's live-clip lookups to the track access (duration / loop stay fresh on edits).
struct LiveClipInfo<'a> {
    access: &'a dyn NoteTrackAccess
}

impl ClipInfo for LiveClipInfo<'_> {
    fn resolve(&self, clip: &ClipKey) -> Option<(f64, bool)> {
        self.access.clip_info(clip)
    }
}

fn quantize_floor(value: f64, interval: f64) -> f64 {
    math::floor(value / interval) * interval
}

/// TS `#processCollection`: emit note-ons for `[local_from, local_to)` of a collection placed at
/// `delta`, truncating at the collection-LOCAL `end` (INFINITY = never). The query extends BACK by the
/// collection's longest duration (a ratchet note that started before the window still repeats inside
/// it). `delta` is also the start of the pass, so every member of a chance group decides alike.
#[allow(clippy::too_many_arguments)]
fn process_collection(notes: &EventCollection<NoteEvent>, local_from: f64, local_to: f64, delta: f64, end: f64, audible: (f64, f64), chase: bool,
                      retainer: &mut EventSpanRetainer<RetainedNote>, random: &mut Decisions, next_id: &mut u64,
                      sink: &mut dyn FnMut(Event)) {
    for note in notes.iterate_range(local_from - notes.max_duration(), local_to) {
        if !plays(random, notes, note, delta + note.position, delta, audible) {
            continue;
        }
        if note.play_count > 1 {
            ratchet_parts(note, local_from, local_to, &mut |index, a, b| {
                let position = delta + note.position + a;
                let ratchet = (b - a) * note.repeat_length as f64;
                let id = {
                    let value = *next_id;
                    *next_id += 1;
                    value
                };
                sink(Event::NoteStart {
                    id,
                    position,
                    duration: ratchet,
                    pitch: note.pitch,
                    cent: note.cent,
                    velocity: note.velocity * velocity_gain(note.velocity_fade, index, note.play_count)
                });
                retainer.add_and_retain(RetainedNote {position, duration: ratchet, id, pitch: note.pitch});
                true
            });
        } else {
            let length = note.duration.min(end - note.position);
            let (start, duration) = if local_from <= note.position && note.position < local_to {
                (note.position, length)
            } else if chase && audible.0 <= note.position && note.position < local_from.min(audible.1) && note.position + length > local_from {
                (local_from, note.position + length - local_from)
            } else {
                continue;
            };
            let global = delta + start;
            let id = {
                let value = *next_id;
                *next_id += 1;
                value
            };
            sink(Event::NoteStart {
                id,
                position: global,
                duration,
                pitch: note.pitch,
                cent: note.cent,
                velocity: note.velocity
            });
            retainer.add_and_retain(RetainedNote {position: global, duration, id, pitch: note.pitch});
        }
    }
}

// an ungrouped note decides at its own start, a group once at the pass start
fn plays(decisions: &mut Decisions, notes: &EventCollection<NoteEvent>, note: &NoteEvent, start: f64, pass: f64, audible: (f64, f64)) -> bool {
    match note.group {
        Some(group) => {
            if group.chance < 100.0 && decisions.random.value(pass, group.key, 0) * 100.0 >= group.chance as f64 {
                return false;
            }
            !group.play_one || decisions.winner(notes, group.key, pass, audible) == note.key
        }
        None => note.chance >= 100.0 || decisions.random.value(start, note.key, 0) * 100.0 < note.chance as f64
    }
}

// visits the repeated parts starting in [from, to) with their index and start and end offset, until visit returns false
fn ratchet_parts(note: &NoteEvent, from: f64, to: f64, visit: &mut dyn FnMut(i32, f64, f64) -> bool) {
    let duration = note.duration;
    if duration <= 0.0 {
        return;
    }
    let count = note.play_count as f64;
    let curve = note.play_curve as f64;
    let search_start = inverse_curve_func(((from - note.position) / duration).max(0.0), curve);
    let search_limit = inverse_curve_func(((to - note.position) / duration).max(0.0), curve);
    let mut search_index = math::floor(search_start * count);
    let mut search_position = search_index / count;
    while search_position < search_limit {
        if search_position >= search_start {
            let a = curve_func(search_position, curve) * duration;
            if a >= duration {
                return;
            }
            let b = curve_func(search_position + 1.0 / count, curve) * duration;
            if !visit(search_index as i32, a, b) {
                return;
            }
        }
        search_index += 1.0;
        search_position = search_index / count;
    }
}

// whether the note, or one of its repeated parts, starts inside the window, exactly as the sequencer plays them
fn sounds_in(note: &NoteEvent, audible: (f64, f64)) -> bool {
    if note.play_count <= 1 {
        return audible.0 <= note.position && note.position < audible.1;
    }
    let mut sounds = false;
    ratchet_parts(note, audible.0, audible.1, &mut |_, _, _| {
        sounds = true;
        false
    });
    sounds
}

struct Decisions {
    random: HostRandom,
    winners: Vec<(u64, u64, usize, (u64, u64), u64)>, // group, pass, collection, audible window, winner of the current block
    members: Vec<(f64, u8, u64)> // reused, no allocation once grown
}

impl Decisions {
    // the members the pass can play, ordered by position, pitch and key, the pick indexes into that order
    fn winner(&mut self, notes: &EventCollection<NoteEvent>, group: u64, pass: f64, audible: (f64, f64)) -> u64 {
        let pass_bits = pass.to_bits();
        let collection = notes.as_slice().as_ptr() as usize;
        let window = (audible.0.to_bits(), audible.1.to_bits());
        if let Some(entry) = self.winners.iter()
            .find(|entry| entry.0 == group && entry.1 == pass_bits && entry.2 == collection && entry.3 == window) {
            return entry.4;
        }
        self.members.clear();
        self.members.extend(notes.as_slice().iter()
            .filter(|member| member.group.is_some_and(|member_group| member_group.key == group)
                && sounds_in(member, audible))
            .map(|member| (member.position, member.pitch, member.key)));
        self.members.sort_unstable_by(|first, second|
            first.0.total_cmp(&second.0).then(first.1.cmp(&second.1)).then(first.2.cmp(&second.2)));
        let index = (self.random.value(pass, group, 1) * self.members.len() as f64) as usize;
        let winner = self.members.get(index).map_or(0, |member| member.2);
        self.winners.push((group, pass_bits, collection, window, winner));
        winner
    }
}

struct Grooved<'a> {
    access: &'a dyn NoteTrackAccess,
    groove: [u8; 16],
    origin: f64,
    length: f64,
    low: f64,
    high: f64,
    truncate: bool
}

#[allow(clippy::too_many_arguments)]
fn process_grooved(notes: &EventCollection<NoteEvent>, grooved: &Grooved, from: f64, to: f64, chase: Option<f64>,
                   retainer: &mut EventSpanRetainer<RetainedNote>, random: &mut Decisions, next_id: &mut u64,
                   sink: &mut dyn FnMut(Event)) {
    let Grooved {access, groove, origin, length, low, high, truncate} = grooved;
    let inside = |position: f64| clamp(position, *low, *high);
    let point = access.unwarp(groove, from - origin);
    let first = inside(point);
    let last = inside(access.unwarp(groove, to - origin));
    let begin = if chase.is_some() {inside(point - notes.max_duration())} else {first};
    let stop = first.max(last);
    if begin >= stop {
        return;
    }
    let length = if *length > 0.0 {*length} else {f64::INFINITY};
    let mut base = if length.is_finite() {math::floor(begin / length) * length} else {0.0};
    while base < stop {
        let local_from = if first > base {first - base} else {0.0};
        let local_to = if last < base + length {last - base} else {length};
        let (local_from, local_to) = if local_from < local_to {(local_from, local_to)} else {(point - base, point - base)};
        if local_from < local_to || chase.is_some() {
            let end = if *truncate {access.warp(groove, (base + length).min(*high))} else {f64::INFINITY};
            play_grooved(notes, &|position: f64| access.warp(groove, base + position), local_from, local_to, *origin,
                *origin + base, end, ((*low - base).max(0.0), (*high - base).min(length)), chase.map(|earliest| earliest..*high), retainer, random, next_id, sink);
        }
        base += length;
    }
}

// One content pass of `process_grooved`: `warp` maps a content position to its grooved position after the origin
#[allow(clippy::too_many_arguments)]
fn play_grooved(notes: &EventCollection<NoteEvent>, warp: &dyn Fn(f64) -> f64, from: f64, to: f64, delta: f64, pass: f64, end: f64, audible: (f64, f64),
                chase_span: Option<Range<f64>>, retainer: &mut EventSpanRetainer<RetainedNote>, random: &mut Decisions, next_id: &mut u64,
                sink: &mut dyn FnMut(Event)) {
    let mut start = |position: f64, stop: f64, note: &NoteEvent, velocity: f32| {
        let begin = warp(position);
        let finish = warp(stop);
        let finish = if finish < end {finish} else {end};
        let id = *next_id;
        *next_id += 1;
        let duration = if finish > begin {finish - begin} else {0.0};
        sink(Event::NoteStart {id, position: delta + begin, duration, pitch: note.pitch, cent: note.cent, velocity});
        retainer.add_and_retain(RetainedNote {position: delta + begin, duration, id, pitch: note.pitch});
    };
    for note in notes.iterate_range(from - notes.max_duration(), to) {
        if !plays(random, notes, note, pass + note.position, pass, audible) {
            continue;
        }
        if note.play_count > 1 {
            ratchet_parts(note, from, to, &mut |index, a, b| {
                let stop = note.position + a + (b - a) * note.repeat_length as f64;
                start(note.position + a, stop, note, note.velocity * velocity_gain(note.velocity_fade, index, note.play_count));
                true
            });
        } else if from <= note.position && note.position < to {
            start(note.position, note.position + note.duration, note, note.velocity);
        } else if audible.0 <= note.position && note.position < from.min(audible.1)
            && chase_span.as_ref().is_some_and(|span| span.contains(&warp(note.position)))
            && warp(note.position + note.duration).min(end) > warp(from) {
            start(from, note.position + note.duration, note, note.velocity);
        }
    }
}

#[cfg(test)]
mod tests {
    use alloc::vec::Vec;
    use super::*;

    struct NoRegions;

    impl NoteContentSource for NoRegions {
        fn for_each_track(&self, _visit: &mut dyn FnMut(&[u8; 16], &dyn NoteTrackAccess)) {}
    }

    fn sequencer() -> NoteSequencer {
        NoteSequencer::new(Box::new(NoRegions), Rc::new(RefCell::new(ClipSequencer::new())))
    }

    fn stopped() -> BlockFlags {
        BlockFlags::create(false, false, false, false)
    }

    fn playing() -> BlockFlags {
        BlockFlags::create(true, false, true, false)
    }

    fn collect(sequencer: &mut NoteSequencer, from: f64, to: f64, flags: BlockFlags) -> Vec<Event> {
        let mut events = Vec::new();
        sequencer.process_notes(from, to, flags, &mut |event| events.push(event));
        events
    }

    #[test]
    fn raw_note_sounds_while_stopped_and_releases_on_off() {
        let mut sequencer = sequencer();
        sequencer.push_raw_note_on(60, 0.8);
        let started = collect(&mut sequencer, 0.0, 5.0, stopped());
        assert_eq!(started.len(), 1);
        let id = match started[0] {
            Event::NoteStart {id, position, duration, pitch, velocity, ..} => {
                assert_eq!(position, 0.0);
                assert_eq!(duration, f64::INFINITY);
                assert_eq!(pitch, 60);
                assert_eq!(velocity, 0.8);
                id
            }
            _ => panic!("expected a note-start")
        };
        assert!(collect(&mut sequencer, 5.0, 10.0, stopped()).is_empty(), "a running raw note re-emits nothing");
        sequencer.push_raw_note_off(60);
        let released = collect(&mut sequencer, 10.0, 15.0, stopped());
        assert_eq!(released.len(), 1);
        assert!(matches!(released[0], Event::NoteComplete {id: complete, position, pitch: 60}
            if complete == id && position == 10.0));
        assert!(collect(&mut sequencer, 15.0, 20.0, stopped()).is_empty());
    }

    #[test]
    fn a_staccato_release_must_not_sweep_other_pending_notes() {
        // One event batch between two blocks: a fast melody key goes down and up while a 6-note
        // chord strum is also pending. Only the staccato note may be cancelled.
        let mut sequencer = sequencer();
        sequencer.push_raw_note_on(76, 0.8);
        for pitch in [40u8, 47, 52, 56, 59, 64] {
            sequencer.push_raw_note_on(pitch, 0.8);
        }
        sequencer.push_raw_note_off(76);
        let events = collect(&mut sequencer, 0.0, 5.0, stopped());
        let starts = events.iter().filter(|event| matches!(event, Event::NoteStart {..})).count();
        assert_eq!(starts, 6, "the chord must sound; only the staccato note is cancelled");
    }

    #[test]
    fn raw_note_off_before_first_block_never_sounds() {
        let mut sequencer = sequencer();
        sequencer.push_raw_note_on(60, 0.8);
        sequencer.push_raw_note_off(60);
        assert!(collect(&mut sequencer, 0.0, 5.0, stopped()).is_empty());
    }

    #[test]
    fn raw_note_works_while_playing_too() {
        let mut sequencer = sequencer();
        sequencer.push_raw_note_on(72, 1.0);
        let events = collect(&mut sequencer, 100.0, 105.0, playing());
        assert_eq!(events.len(), 1);
        assert!(matches!(events[0], Event::NoteStart {position, pitch: 72, ..} if position == 100.0));
    }

    #[test]
    fn audition_note_plays_for_its_duration() {
        let mut sequencer = sequencer();
        sequencer.audition_note(62, 8.0, 0.9);
        let started = collect(&mut sequencer, 0.0, 5.0, stopped());
        assert_eq!(started.len(), 1);
        let id = match started[0] {
            Event::NoteStart {id, position, duration, pitch, ..} => {
                assert_eq!(position, 0.0);
                assert_eq!(duration, 8.0);
                assert_eq!(pitch, 62);
                id
            }
            _ => panic!("expected a note-start")
        };
        let released = collect(&mut sequencer, 5.0, 10.0, stopped());
        assert_eq!(released.len(), 1);
        assert!(matches!(released[0], Event::NoteComplete {id: complete, position, pitch: 62}
            if complete == id && position == 8.0), "the audition stops at its own end position");
        assert!(collect(&mut sequencer, 10.0, 15.0, stopped()).is_empty());
    }

    #[test]
    fn new_audition_replaces_the_running_one() {
        let mut sequencer = sequencer();
        sequencer.audition_note(60, 100.0, 1.0);
        assert_eq!(collect(&mut sequencer, 0.0, 5.0, stopped()).len(), 1);
        sequencer.audition_note(64, 100.0, 1.0);
        let events = collect(&mut sequencer, 5.0, 10.0, stopped());
        assert_eq!(events.len(), 2);
        assert!(matches!(events[0], Event::NoteComplete {pitch: 60, position, ..} if position == 5.0));
        assert!(matches!(events[1], Event::NoteStart {pitch: 64, position, ..} if position == 5.0));
    }

    #[test]
    fn discontinuity_stops_the_running_audition() {
        let mut sequencer = sequencer();
        sequencer.audition_note(60, 100.0, 1.0);
        assert_eq!(collect(&mut sequencer, 0.0, 5.0, playing()).len(), 1);
        let events = collect(&mut sequencer, 200.0, 205.0, BlockFlags::create(true, true, true, false));
        assert_eq!(events.len(), 1);
        assert!(matches!(events[0], Event::NoteComplete {pitch: 60, position, ..} if position == 200.0));
    }
}
