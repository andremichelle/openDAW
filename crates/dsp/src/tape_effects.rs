//! What comes after the voices of a synthesizer: an ensemble, a phaser and an echo on tape.

/// Close to tanh, one from three on.
#[inline]
pub fn saturate(value: f32) -> f32 {
    let value = value.clamp(-3.0, 3.0);
    let square = value * value;
    value * (27.0 + square) / (27.0 + 9.0 * square)
}

/// Several slowly bent copies of the sound, as a chain of buckets makes them.
pub struct Ensemble {
    lines: [[f32; Self::SIZE]; 2],
    position: usize,
    phase: f32
}

impl Ensemble {
    const SIZE: usize = 4096;

    pub fn process(&mut self, left: &mut [f32], right: &mut [f32], amount: f32, rate: f32, sample_rate: f32) {
        let step = rate / sample_rate;
        for (left, right) in left.iter_mut().zip(right.iter_mut()) {
            self.lines[0][self.position] = *left;
            self.lines[1][self.position] = *right;
            if amount > 0.0 {
                let tap = |line: usize, turn: f32, milliseconds: f32| {
                    let bend = crate::fast_math::fast_sin_tau((self.phase + turn) as f64) as f32;
                    read(&self.lines[line], self.position, (milliseconds + bend * 1.9) * 0.001 * sample_rate)
                };
                // each side hears a little of the other
                let wet_left = tap(0, 0.0, 7.0) + tap(0, 0.37, 11.5) + tap(1, 0.71, 15.0) * 0.6;
                let wet_right = tap(1, 0.5, 7.6) + tap(1, 0.87, 12.3) + tap(0, 0.21, 16.1) * 0.6;
                let dry = 1.0 - amount * 0.4;
                *left = *left * dry + wet_left * amount * 0.42;
                *right = *right * dry + wet_right * amount * 0.42;
            }
            self.phase += step;
            if self.phase >= 1.0 {self.phase -= 1.0;}
            self.position = (self.position + 1) % Self::SIZE;
        }
    }

    pub fn clear(&mut self) {for line in self.lines.iter_mut() {line.fill(0.0);}}
}

/// Notches that wander through the sound, a little apart on both sides.
pub struct Phaser {
    stages: [[f32; Self::STAGES]; 2],
    last: [f32; 2],
    phase: f32
}

impl Phaser {
    const STAGES: usize = 6;

    pub fn process(&mut self, left: &mut [f32], right: &mut [f32], amount: f32, rate: f32, sample_rate: f32) {
        if amount == 0.0 {return;}
        let step = rate / sample_rate;
        for (left, right) in left.iter_mut().zip(right.iter_mut()) {
            self.phase += step;
            if self.phase >= 1.0 {self.phase -= 1.0;}
            for (side, sample) in [left, right].into_iter().enumerate() {
                let bend = crate::fast_math::fast_sin_tau((self.phase + side as f32 * 0.2) as f64) as f32;
                // from 250 Hz to 3 kHz
                let angle = core::f32::consts::PI * 866.0 * crate::fast_math::fast_exp2(bend as f64 * 1.8) as f32 / sample_rate;
                let factor = (angle - 1.0) / (angle + 1.0);
                let mut value = *sample + saturate(self.last[side]) * amount * 0.6;
                for state in self.stages[side].iter_mut() {
                    let output = factor * value + *state;
                    *state = value - factor * output;
                    value = output;
                }
                self.last[side] = value;
                *sample += (value - *sample) * amount * 0.5;
            }
        }
    }

    pub fn clear(&mut self) {
        self.stages = Default::default();
        self.last = [0.0; 2];
    }
}

/// Repeats that wander from side to side and get darker, a new time slides in as tape does.
pub struct Echo {
    lines: [[f32; Self::SIZE]; 2],
    position: usize,
    delay: f32,
    dark: [f32; 2],
    low: [f32; 2],
    phase: f32
}

impl Echo {
    const SIZE: usize = 1 << 17;

    /// `delay` in samples.
    pub fn process(&mut self, left: &mut [f32], right: &mut [f32], amount: f32, delay: f32, feedback: f32, sample_rate: f32) {
        let delay = delay.min(Self::SIZE as f32 * 0.98);
        if self.delay == 0.0 {self.delay = delay;}
        let slide = 1.0 - libm::expf(-1.0 / (0.12 * sample_rate));
        let darken = 1.0 - libm::expf(-core::f32::consts::TAU * 3800.0 / sample_rate);
        let thin = 1.0 - libm::expf(-core::f32::consts::TAU * 130.0 / sample_rate);
        for (left, right) in left.iter_mut().zip(right.iter_mut()) {
            self.delay += (delay - self.delay) * slide;
            self.phase += 0.6 / sample_rate;
            if self.phase >= 1.0 {self.phase -= 1.0;}
            let flutter = crate::fast_math::fast_sin_tau(self.phase as f64) as f32 * 0.00025 * sample_rate;
            let mut wet = [0.0; 2];
            for side in 0..2 {
                let heard = read(&self.lines[side], self.position, self.delay + flutter + 16.0);
                self.dark[side] += (heard - self.dark[side]) * darken;
                self.low[side] += (self.dark[side] - self.low[side]) * thin;
                wet[side] = self.dark[side] - self.low[side];
            }
            // the first repeat comes from the left
            self.lines[0][self.position] = saturate((*left + *right) * 0.5 + wet[1] * feedback);
            self.lines[1][self.position] = saturate(wet[0] * (0.35 + feedback * 0.65));
            *left += wet[0] * amount;
            *right += wet[1] * amount;
            self.position = (self.position + 1) % Self::SIZE;
        }
    }

    pub fn clear(&mut self) {
        for line in self.lines.iter_mut() {line.fill(0.0);}
        self.dark = [0.0; 2];
        self.low = [0.0; 2];
    }
}

/// The value `delay` samples ago between two of them
#[inline]
pub fn read(line: &[f32], position: usize, delay: f32) -> f32 {
    let whole = delay as usize;
    let part = delay - whole as f32;
    let at = |back: usize| line[(position + line.len() - back) % line.len()];
    at(whole) + (at(whole + 1) - at(whole)) * part
}
