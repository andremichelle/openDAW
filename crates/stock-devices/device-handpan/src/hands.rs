//! Two hands that play by themselves: calm phrases that start on the lowest tone, wander and rest.

use math::random::Mulberry32;

/// The tones of the instrument, the lowest is in its middle.
pub const FIELDS: usize = 9;

/// What the hands strike next.
#[derive(Clone, Copy, Debug)]
pub struct Touch {pub field: usize, pub second: Option<usize>, pub velocity: f32}

pub struct Hands {
    random: Mulberry32,
    // seconds until the next touch
    waiting: f32,
    left: u32,
    length: u32,
    last: i32
}

impl Hands {
    pub fn init(&mut self) {
        self.random = Mulberry32::new(934);
        self.rest();
    }

    /// Starts over with a new phrase.
    pub fn rest(&mut self) {
        self.waiting = 0.0;
        self.left = 0;
        self.length = 1;
        self.last = 3;
    }

    /// Lets time pass, `pace` from 0 to 1 is from calm to lively.
    pub fn next(&mut self, seconds: f32, pace: f32) -> Option<Touch> {
        self.waiting -= seconds;
        if self.waiting > 0.0 {return None;}
        let gap = 2.4 * libm::powf(0.085, pace);
        // no hand is a clock
        let loose = 0.94 + 0.12 * self.random.uniform();
        if self.left == 0 {
            self.length = 4 + (self.random.uniform() * 5.0) as u32;
            self.left = self.length;
            self.waiting = gap * 1.5 * loose;
            return Some(Touch {field: 0, second: None, velocity: 0.62 + 0.14 * self.random.uniform()});
        }
        self.left -= 1;
        let step = [-2, -1, -1, 1, 1, 2, 3][(self.random.uniform() * 7.0) as usize % 7];
        let next = self.last + step;
        self.last = if next < 1 || next >= FIELDS as i32 {self.last - step} else {next}.clamp(1, FIELDS as i32 - 1);
        let field = self.last as usize;
        let rhythm = [1.0, 1.0, 1.0, 0.5, 0.5, 2.0][(self.random.uniform() * 6.0) as usize % 6];
        let end = self.left == 0;
        self.waiting = gap * loose * if end {3.2} else {rhythm};
        // a phrase swells and ends softly
        let done = 1.0 - self.left as f32 / self.length as f32;
        let arc = libm::sinf(core::f32::consts::PI * done.clamp(0.08, 0.94));
        // the last one is often two tones at once, a field and the one next but one below it
        let second = if end && field > 2 && self.random.uniform() < 0.6 {Some(field - 2)} else {None};
        Some(Touch {field, second, velocity: 0.34 + 0.3 * arc + 0.1 * self.random.uniform()})
    }
}
