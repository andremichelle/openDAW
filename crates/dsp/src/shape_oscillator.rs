//! Band limited oscillators whose shape turns from a triangle into a saw, a square and a narrow pulse.

/// How much of each wave a shape has.
#[derive(Clone, Copy)]
pub struct Wave {
    pub triangle: f32,
    pub saw: f32,
    pub pulse: f32,
    /// the part of a turn the pulse is up
    pub width: f32
}

impl Wave {
    pub const SAW: Self = Self {triangle: 0.0, saw: 1.0, pulse: 0.0, width: 0.5};
    pub const SQUARE: Self = Self {triangle: 0.0, saw: 0.0, pulse: 1.0, width: 0.5};

    /// 0 is a triangle, 0.4 a saw, 0.7 a square, 1 a narrow pulse.
    pub fn from_shape(shape: f32) -> Self {
        let shape = shape.clamp(0.0, 1.0);
        if shape < 0.4 {
            let mix = shape / 0.4;
            Self {triangle: 1.0 - mix, saw: mix, ..Self::SAW}
        } else if shape < 0.7 {
            let mix = (shape - 0.4) / 0.3;
            Self {saw: 1.0 - mix, pulse: mix, ..Self::SAW}
        } else {
            Self {width: 0.5 - (shape - 0.7) / 0.3 * 0.42, ..Self::SQUARE}
        }
    }

    fn at(&self, phase: f32) -> f32 {
        let pulse = if phase < self.width {1.0} else {-1.0};
        // without the offset of a narrow pulse
        self.triangle * (1.0 - 4.0 * (phase - 0.5).abs()) + self.saw * (2.0 * phase - 1.0) + self.pulse * (pulse - 2.0 * self.width + 1.0)
    }
}

#[derive(Clone, Copy, Default)]
pub struct Oscillator {
    phase: f32,
    // the last sample, a step after it still bends it
    held: f32
}

impl Oscillator {
    pub fn new(phase: f32) -> Self {Self {phase, held: 0.0}}

    /// The next sample and, when it began a new turn, how far back in samples. `sync` begins one that far back.
    #[inline]
    pub fn next(&mut self, increment: f32, wave: &Wave, sync: Option<f32>) -> (f32, Option<f32>) {
        let (mut before, mut after) = (0.0, 0.0);
        let mut step = |height: f32, back: f32| {
            before += height * back * back * 0.5;
            after -= height * (1.0 - back) * (1.0 - back) * 0.5;
        };
        let last = self.phase;
        let mut turned = None;
        self.phase += increment;
        if last < wave.width && self.phase >= wave.width {step(-2.0 * wave.pulse, (self.phase - wave.width) / increment);}
        if self.phase >= 1.0 {
            self.phase -= 1.0;
            let back = self.phase / increment;
            step(2.0 * (wave.pulse - wave.saw), back);
            if self.phase >= wave.width {step(-2.0 * wave.pulse, (self.phase - wave.width) / increment);}
            turned = Some(back);
        }
        if let Some(back) = sync {
            let mut reached = self.phase - back * increment;
            if reached < 0.0 {reached += 1.0;}
            step(wave.at(0.0) - wave.at(reached), back);
            self.phase = back * increment;
        }
        let output = self.held + before;
        self.held = wave.at(self.phase) + after;
        (output, turned)
    }
}
