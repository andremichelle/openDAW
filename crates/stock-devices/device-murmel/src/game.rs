//! The games: they take the held notes and play them in their own way.

use abi::EventRecord;
use math::random::Mulberry32;
use voicing::arpeggio::{Arpeggio, Order, Tick};
use crate::drum::{self, Forces, Marble};
use dsp::toy_tones::KNOBS;

pub const PIECES: usize = 12;
const SOUNDING: usize = 24;
/// Quarters between the notes of the caterpillar.
pub const STEPS: [f32; 8] = [0.25, 1.0 / 3.0, 0.5, 2.0 / 3.0, 0.75, 1.0, 1.5, 2.0];
/// The grids hits wait for, in quarters, the first is none.
const GRIDS: [f32; 4] = [0.0, 0.25, 0.5, 1.0];
/// How far each bounce climbs, in semitones.
const STAIRS: [i32; 9] = [-12, -7, -5, -2, 0, 2, 5, 7, 12];

#[derive(Clone, Copy, PartialEq, Debug, Default)]
pub enum Kind {#[default] Off, Drum, Ball, Caterpillar, Rain}

impl Kind {
    pub fn from_index(index: i32) -> Self {match index {1 => Self::Drum, 2 => Self::Ball, 3 => Self::Caterpillar, 4 => Self::Rain, _ => Self::Off}}
}

/// A held note and what stands for it in the game.
#[derive(Clone, Copy, Default)]
pub struct Piece {
    pub id: u32,
    pub pitch: u32,
    velocity: f32,
    cent: f32,
    pub marble: Marble,
    /// fades after it sounded
    pub flash: f32,
    // hit, but the grid is not there yet
    waiting: Option<f32>,
    // seconds since the last bounce, until the next, and how many there were
    since: f32,
    until: f32,
    bounces: i32
}

#[derive(Clone, Copy, Default)]
struct Sounding {id: u32, left: f32}

fn choose<T: Copy>(values: &[T], knob: f32) -> T {values[((knob * values.len() as f32) as usize).min(values.len() - 1)]}

#[derive(Default)]
pub struct Game {
    pub kind: Kind,
    pub knobs: [f32; KNOBS],
    pub hold: bool,
    pub pieces: [Piece; PIECES],
    pub count: usize,
    /// of the drum, in turns
    pub angle: f32,
    /// the last note and how many there were
    pub steps: u32,
    pub last_pitch: u32,
    arpeggio: Arpeggio,
    sounding: [Sounding; SOUNDING],
    ringing: usize,
    next_id: u32,
    random: Mulberry32,
    last_line: f64
}

impl Game {
    // apart from the ids of the host and of the arpeggio
    const FIRST_ID: u32 = 0x7E00_0000;

    pub fn is_on(&self) -> bool {self.kind != Kind::Off}

    pub fn press(&mut self, event: &EventRecord) {
        if self.hold {
            if let Some(index) = self.pieces[..self.count].iter().position(|piece| piece.pitch == event.pitch) {return self.remove(index);}
        }
        // a full box loses its oldest
        if self.count == PIECES {self.remove(0);}
        let place = (event.pitch % 12) as f32 / 5.5 - 1.0;
        self.pieces[self.count] = Piece {
            id: event.id, pitch: event.pitch, velocity: event.velocity, cent: event.cent, marble: Marble::new(place),
            waiting: (self.kind == Kind::Ball).then_some(1.0), until: self.first_bounce(), ..Piece::default()
        };
        self.count += 1;
        self.arpeggio.press(event);
    }

    pub fn release(&mut self, id: u32) {
        // a dropped ball bounces on without the hand
        if self.hold || self.kind == Kind::Ball {return;}
        if let Some(index) = self.pieces[..self.count].iter().position(|piece| piece.id == id) {self.remove(index);}
    }

    fn remove(&mut self, index: usize) {
        self.arpeggio.release(self.pieces[index].id);
        self.pieces.copy_within(index + 1..self.count, index);
        self.count -= 1;
    }

    /// Takes all pieces out, what sounds ends with the next step.
    pub fn clear(&mut self) {
        self.count = 0;
        self.arpeggio.clear();
        for sounding in self.sounding[..self.ringing].iter_mut() {sounding.left = 0.0;}
    }

    fn first_bounce(&self) -> f32 {0.15 + self.knobs[0] * 1.1}

    /// Goes on by `samples`. `quarter` is where the song or the own clock is, `sound` gets the notes in their order.
    pub fn advance(&mut self, samples: usize, sample_rate: f32, bpm: f32, quarter: f64, sound: &mut dyn FnMut(Tick)) {
        let seconds = samples as f32 / sample_rate;
        let mut index = 0;
        while index < self.ringing {
            self.sounding[index].left -= seconds;
            if self.sounding[index].left > 0.0 {
                index += 1;
                continue;
            }
            sound(Tick::Stop {id: self.sounding[index].id});
            self.ringing -= 1;
            self.sounding[index] = self.sounding[self.ringing];
        }
        for piece in self.pieces[..self.count].iter_mut() {piece.flash *= 1.0 - (seconds * 6.0).min(1.0);}
        let grid = if matches!(self.kind, Kind::Drum | Kind::Ball | Kind::Rain) {choose(&GRIDS, self.knobs[3])} else {0.0};
        // true once at every line of the grid
        let line = if grid == 0.0 {0.0} else {libm::floor(quarter / grid as f64)};
        let on_line = grid == 0.0 || line != self.last_line;
        self.last_line = line;
        match self.kind {
            Kind::Off => {}
            Kind::Drum => self.turn(seconds),
            Kind::Ball => self.bounce(seconds),
            Kind::Caterpillar => self.crawl(samples, sample_rate, bpm, sound),
            Kind::Rain => self.rain(if grid == 0.0 {seconds * 8.0} else {1.0}, on_line)
        }
        if on_line {self.play_waiting(sound);}
    }

    fn turn(&mut self, seconds: f32) {
        let forces = Forces {gravity: 0.4 + self.knobs[0] * 9.0, turning: self.knobs[1] * self.knobs[1] * 1.2, bounce: 0.35 + self.knobs[2] * 0.62};
        self.angle = (self.angle + forces.turning * seconds) % 1.0;
        let pieces = &mut self.pieces[..self.count];
        for first in 0..pieces.len() {
            let (head, tail) = pieces.split_at_mut(first + 1);
            for other in tail {drum::collide(&mut head[first].marble, &mut other.marble);}
        }
        for piece in pieces {
            if let Some(hit) = drum::advance(&mut piece.marble, self.angle * core::f32::consts::TAU, seconds, &forces) {piece.waiting = Some(hit);}
        }
    }

    fn bounce(&mut self, seconds: f32) {
        let first = self.first_bounce();
        let keep = 0.5 + self.knobs[1] * 0.44;
        let mut index = 0;
        while index < self.count {
            let piece = &mut self.pieces[index];
            piece.since += seconds;
            if piece.since < piece.until {
                let turn = piece.since / piece.until;
                piece.marble.y = 4.0 * turn * (1.0 - turn) * (piece.until / first).min(1.0);
                index += 1;
                continue;
            }
            piece.since = 0.0;
            piece.until *= keep;
            piece.bounces += 1;
            let loud = libm::powf(keep, piece.bounces as f32 * 0.6);
            if piece.until > 0.035 && loud > 0.06 {
                piece.waiting = Some(loud);
                index += 1;
            } else if self.hold {
                // from the top again
                *piece = Piece {waiting: Some(1.0), until: first, since: 0.0, bounces: 0, ..*piece};
                index += 1;
            } else {
                self.remove(index);
            }
        }
    }

    fn crawl(&mut self, samples: usize, sample_rate: f32, bpm: f32, sound: &mut dyn FnMut(Tick)) {
        self.arpeggio.order = choose(&[Order::Up, Order::Down, Order::UpDown, Order::Random, Order::Played], self.knobs[1]);
        self.arpeggio.octaves = choose(&[1, 2, 3, 4], self.knobs[2]);
        self.arpeggio.length = self.knobs[3];
        let duration = (choose(&STEPS, self.knobs[0]) * 60.0 / bpm.max(1.0) * sample_rate) as f64;
        while let Some(tick) = self.arpeggio.tick(duration) {
            if let Tick::Start {pitch, ..} = tick {
                self.steps = self.steps.wrapping_add(1);
                self.last_pitch = pitch;
                for piece in self.pieces[..self.count].iter_mut() {if piece.pitch % 12 == pitch % 12 {piece.flash = 1.0;}}
            }
            sound(tick);
        }
        self.arpeggio.advance(samples);
    }

    // `share` is the part of the drops that may fall now
    fn rain(&mut self, share: f32, may_fall: bool) {
        if self.count == 0 || !may_fall {return;}
        if self.random.uniform() >= (0.05 + self.knobs[0] * 0.95) * share {return;}
        let index = (self.random.uniform() * self.count as f32) as usize % self.count;
        self.pieces[index].waiting = Some(0.35 + self.random.uniform() * 0.65);
        self.pieces[index].marble.x = self.random.uniform() * 2.0 - 1.0;
    }

    fn play_waiting(&mut self, sound: &mut dyn FnMut(Tick)) {
        for index in 0..self.count {
            let Some(loud) = self.pieces[index].waiting.take() else {continue;};
            let piece = self.pieces[index];
            let (shift, length) = match self.kind {
                Kind::Ball => (piece.bounces * choose(&STAIRS, self.knobs[2]), (piece.until * 0.7).max(0.04)),
                Kind::Rain => {
                    let octaves = choose(&[0, 1, 2], self.knobs[1]);
                    let shift = (self.random.uniform() * (octaves * 2 + 1) as f32) as i32 - octaves;
                    (shift * 12, 0.04 * libm::exp2f(self.knobs[2] * 6.0))
                }
                _ => (0, 0.12)
            };
            self.pieces[index].flash = loud;
            let pitch = piece.pitch as i32 + shift;
            // stairs end where hearing does
            if !(12..=120).contains(&pitch) || self.ringing == SOUNDING {continue;}
            self.next_id = self.next_id + 1 & 0xFFFF;
            let id = Self::FIRST_ID | self.next_id;
            self.sounding[self.ringing] = Sounding {id, left: length};
            self.ringing += 1;
            self.steps = self.steps.wrapping_add(1);
            self.last_pitch = pitch as u32;
            sound(Tick::Start {id, pitch: pitch as u32, velocity: piece.velocity * loud, cent: piece.cent});
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const RATE: f32 = 48_000.0;

    fn note(pitch: u32) -> EventRecord {EventRecord {position: 0.0, offset: 0, kind: 0, id: pitch, pitch, velocity: 1.0, cent: 0.0, duration: 0.0}}

    // when the notes start and what they are, all of them have to end
    fn play(game: &mut Game, seconds: f32, release: bool) -> Vec<(f32, u32)> {
        let mut starts = Vec::new();
        let mut open = std::collections::HashSet::new();
        // notes of an earlier call may still end
        let carried = game.steps > 0;
        let mut run = |game: &mut Game, from: f32, seconds: f32| for step in 0..(seconds * RATE / 32.0) as usize {
            let time = from + step as f32 * 32.0 / RATE;
            game.advance(32, RATE, 120.0, time as f64 * 2.0, &mut |tick| match tick {
                Tick::Start {id, pitch, ..} => {
                    assert!(open.insert(id));
                    starts.push((time, pitch));
                }
                Tick::Stop {id} => assert!(open.remove(&id) || carried)
            });
        };
        run(game, 0.0, seconds);
        if release {
            game.clear();
            run(game, seconds, 0.01);
            assert!(open.is_empty());
        }
        starts
    }

    #[test]
    fn marbles_in_a_turning_drum_go_on_and_stay_inside() {
        for bounce in [0.0, 0.5, 1.0] {
            let mut game = Game {kind: Kind::Drum, knobs: [0.5, 0.55, bounce, 0.0], ..Game::default()};
            for pitch in [60, 64, 67, 71] {game.press(&note(pitch));}
            let starts = play(&mut game, 20.0, false);
            let late = starts.iter().filter(|(time, _)| *time > 15.0).count();
            assert!((3..250).contains(&late), "{bounce} {late}");
            for piece in &game.pieces[..game.count] {assert!(libm::hypotf(piece.marble.x, piece.marble.y) < 1.2);}
            assert!(starts.iter().all(|(_, pitch)| [60, 64, 67, 71].contains(pitch)));
            play(&mut game, 0.1, true);
        }
    }

    #[test]
    fn hits_wait_for_the_grid() {
        let mut game = Game {kind: Kind::Drum, knobs: [0.5, 0.6, 0.9, 0.6], ..Game::default()};
        for pitch in [60, 64] {game.press(&note(pitch));}
        let starts = play(&mut game, 8.0, true);
        assert!(starts.len() > 4);
        // eighths at 120 are a quarter of a second
        for (time, _) in starts {assert!((time / 0.25 - (time / 0.25).round()).abs() < 0.01, "{time}");}
    }

    #[test]
    fn a_ball_bounces_faster_up_the_stairs_and_ends() {
        let mut game = Game {kind: Kind::Ball, knobs: [0.5, 0.6, 0.6, 0.0], ..Game::default()};
        game.press(&note(60));
        game.release(60);
        let starts = play(&mut game, 6.0, true);
        assert!(starts.len() > 4);
        assert_eq!(game.count, 0);
        assert!(starts[2].0 - starts[1].0 < starts[1].0 - starts[0].0);
        assert_eq!(starts[1].1, 62);
    }

    #[test]
    fn hold_keeps_until_played_again() {
        for kind in [Kind::Drum, Kind::Ball, Kind::Caterpillar, Kind::Rain] {
            let mut game = Game {kind, hold: true, knobs: [0.5; KNOBS], ..Game::default()};
            game.press(&note(60));
            game.release(60);
            assert_eq!(game.count, 1);
            assert!(play(&mut game, 5.0, false).iter().any(|(time, _)| *time > 3.0), "{kind:?}");
            game.press(&note(60));
            assert_eq!(game.count, 0);
            play(&mut game, 0.1, true);
        }
    }
}
