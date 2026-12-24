//! Plays the held notes one after the other.

use abi::EventRecord;
use math::random::Mulberry32;

const HELD: usize = 16;

#[derive(Clone, Copy, PartialEq, Debug, Default)]
pub enum Order {#[default] Off, Up, Down, UpDown, Random, Played}

impl Order {
    pub fn from_index(index: i32) -> Self {
        match index {1 => Self::Up, 2 => Self::Down, 3 => Self::UpDown, 4 => Self::Random, 5 => Self::Played, _ => Self::Off}
    }
}

/// What happens at a sample.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Tick {
    Start {id: u32, pitch: u32, velocity: f32, cent: f32},
    Stop {id: u32}
}

#[derive(Clone, Copy, Default)]
struct Held {id: u32, pitch: u32, velocity: f32, cent: f32}

/// Its first note starts with the first key, so it follows the hands and stays in time from there.
#[derive(Clone, Copy, Default)]
pub struct Arpeggio {
    pub order: Order,
    pub octaves: usize,
    /// the part of a step a note lasts
    pub length: f32,
    held: [Held; HELD],
    count: usize,
    step: usize,
    /// samples until the next note, and until the sounding one ends
    next: f64,
    end: Option<f64>,
    sounding: u32,
    random: Mulberry32
}

impl Arpeggio {
    // apart from the ids the host gives
    const FIRST_ID: u32 = 0x7F00_0000;

    pub fn is_on(&self) -> bool {self.order != Order::Off}

    pub fn press(&mut self, event: &EventRecord) {
        if self.count == HELD {return;}
        if self.count == 0 {
            self.step = 0;
            self.next = 0.0;
        }
        self.held[self.count] = Held {id: event.id, pitch: event.pitch, velocity: event.velocity, cent: event.cent};
        self.count += 1;
    }

    pub fn release(&mut self, id: u32) {
        let Some(index) = self.held[..self.count].iter().position(|held| held.id == id) else {return;};
        self.held.copy_within(index + 1..self.count, index);
        self.count -= 1;
    }

    /// Forgets the keys, what sounds ends at once.
    pub fn clear(&mut self) {
        self.count = 0;
        if self.end.is_some() {self.end = Some(0.0);}
    }

    /// Samples until something happens.
    pub fn wait(&self) -> usize {
        let next = if self.count > 0 && self.is_on() {self.next} else {f64::MAX};
        libm::ceil(next.min(self.end.unwrap_or(f64::MAX)).clamp(0.0, 1.0e9)) as usize
    }

    pub fn advance(&mut self, samples: usize) {
        self.next -= samples as f64;
        if let Some(end) = &mut self.end {*end -= samples as f64;}
    }

    /// What is due now, asked until nothing is. `duration` is a step in samples.
    pub fn tick(&mut self, duration: f64) -> Option<Tick> {
        let due = self.count > 0 && self.is_on() && self.next <= 0.0;
        if let Some(end) = self.end {
            if end <= 0.0 || due {
                self.end = None;
                return Some(Tick::Stop {id: self.sounding});
            }
        }
        if !due {return None;}
        self.next += duration;
        self.end = Some(self.next - duration * (1.0 - (self.length * 0.95 + 0.05)) as f64);
        let held = self.choose();
        self.sounding = Self::FIRST_ID | (self.sounding + 1) & 0xFFFF;
        self.step += 1;
        Some(Tick::Start {id: self.sounding, pitch: held.pitch, velocity: held.velocity, cent: held.cent})
    }

    fn choose(&mut self) -> Held {
        let mut notes = self.held;
        let notes = &mut notes[..self.count];
        if self.order != Order::Played {notes.sort_unstable_by_key(|held| held.pitch);}
        let all = self.count * self.octaves.max(1);
        let index = match self.order {
            Order::Down => all - 1 - self.step % all,
            Order::UpDown => {
                let round = (all * 2).saturating_sub(2).max(1);
                let at = self.step % round;
                if at < all {at} else {round - at}
            }
            Order::Random => (self.random.uniform() * all as f32) as usize % all,
            _ => self.step % all
        };
        let held = notes[index % self.count];
        Held {pitch: (held.pitch + (index / self.count) as u32 * 12).min(127), ..held}
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn play(order: Order, octaves: usize, steps: usize) -> Vec<u32> {
        let mut arpeggio = Arpeggio {order, octaves, length: 0.5, ..Arpeggio::default()};
        for pitch in [64, 60, 67] {
            arpeggio.press(&EventRecord {position: 0.0, offset: 0, kind: 0, id: pitch, pitch, velocity: 1.0, cent: 0.0, duration: 0.0});
        }
        let mut pitches = Vec::new();
        while pitches.len() < steps {
            while let Some(tick) = arpeggio.tick(1000.0) {
                if let Tick::Start {pitch, ..} = tick {pitches.push(pitch);}
            }
            let wait = arpeggio.wait();
            assert!(wait > 0);
            arpeggio.advance(wait);
        }
        pitches
    }

    #[test]
    fn walks_in_every_order() {
        assert_eq!(play(Order::Up, 1, 4), [60, 64, 67, 60]);
        assert_eq!(play(Order::Up, 2, 7), [60, 64, 67, 72, 76, 79, 60]);
        assert_eq!(play(Order::Down, 1, 4), [67, 64, 60, 67]);
        assert_eq!(play(Order::UpDown, 1, 6), [60, 64, 67, 64, 60, 64]);
        assert_eq!(play(Order::Played, 1, 4), [64, 60, 67, 64]);
        assert!(play(Order::Random, 1, 20).iter().all(|pitch| [60, 64, 67].contains(pitch)));
    }

    #[test]
    fn ends_what_it_started() {
        let mut arpeggio = Arpeggio {order: Order::Up, octaves: 1, length: 1.0, ..Arpeggio::default()};
        arpeggio.press(&EventRecord {position: 0.0, offset: 0, kind: 0, id: 5, pitch: 60, velocity: 1.0, cent: 0.0, duration: 0.0});
        let mut sounding = Vec::new();
        for round in 0..12 {
            if round == 9 {arpeggio.release(5);}
            while let Some(tick) = arpeggio.tick(700.5) {
                match tick {
                    Tick::Start {id, ..} => sounding.push(id),
                    Tick::Stop {id} => sounding.retain(|other| *other != id)
                }
                assert!(sounding.len() <= 1);
            }
            arpeggio.advance(arpeggio.wait().min(2000));
        }
        assert!(sounding.is_empty());
    }
}
