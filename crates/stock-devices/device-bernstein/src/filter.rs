//! Four kinds of resonant filters, each driven in its own way. They run at twice the sample rate.

#[derive(Clone, Copy, PartialEq, Debug, Default)]
pub enum Model {
    /// four stages into a soft transistor, the bass gets thin with resonance
    #[default]
    Ladder,
    /// four clean stages that keep the bass
    Cascade,
    /// two stages with a feedback that clips and screams
    Bite,
    /// two gentle stages that turn from low over notch to high pass
    Wave
}

impl Model {
    pub fn from_index(index: i32) -> Self {
        match index {1 => Self::Cascade, 2 => Self::Bite, 3 => Self::Wave, _ => Self::Ladder}
    }
}

/// Close to tanh, one from three on.
#[inline]
pub fn saturate(value: f32) -> f32 {
    let value = value.clamp(-3.0, 3.0);
    let square = value * value;
    value * (27.0 + square) / (27.0 + 9.0 * square)
}

/// The settings a voice computes for a few samples.
#[derive(Clone, Copy)]
pub struct Setting {
    pub model: Model,
    pub resonance: f32,
    pub character: f32,
    /// into the filter and out of it
    pub drive: f32,
    pub makeup: f32
}

impl Setting {
    pub fn new(model: Model, resonance: f32, character: f32, drive: f32) -> Self {
        let gain = 0.35 * libm::powf(16.0, drive);
        Self {model, resonance, character, drive: gain, makeup: 0.8 / libm::powf(gain, 0.65)}
    }
}

#[derive(Clone, Copy, Default)]
pub struct Filter {
    states: [f32; 4]
}

impl Filter {
    /// `gain` is the tangent of the cutoff's angle.
    #[inline]
    pub fn process(&mut self, input: f32, gain: f32, setting: &Setting) -> f32 {
        let input = input * setting.drive;
        let output = match setting.model {
            Model::Ladder => {
                let resonance = setting.resonance * 4.3;
                self.stages(input * (1.0 + resonance * 0.2), gain, resonance, setting.character, 1.0)
            }
            Model::Cascade => {
                let resonance = setting.resonance * 4.15;
                self.stages(input * (1.0 + resonance * 0.6), gain, resonance, setting.character, 0.4)
            }
            Model::Bite => {
                let damping = 2.0 - setting.resonance * 2.2;
                let [low, _, high] = self.pair(saturate(input), gain, damping, 1.6);
                low + (high - low) * setting.character
            }
            Model::Wave => {
                let damping = 2.0 - setting.resonance * 1.86;
                let [low, _, high] = self.pair(input, gain, damping, 0.25);
                // both at once in the middle, they cancel at the cutoff
                low * (2.0 - setting.character * 2.0).min(1.0) + high * (setting.character * 2.0).min(1.0)
            }
        };
        output * setting.makeup
    }

    // four stages in a loop solved without a delay, `bend` is how early the input saturates
    #[inline]
    fn stages(&mut self, input: f32, gain: f32, resonance: f32, character: f32, bend: f32) -> f32 {
        let keep = 1.0 / (1.0 + gain);
        let pass = gain * keep;
        let [a, b, c, d] = self.states;
        let resting = keep * (((a * pass + b) * pass + c) * pass + d);
        let square = pass * pass;
        let mut value = (input - resonance * resting) / (1.0 + resonance * square * square);
        value = saturate(value * bend) / bend;
        let mut taps = [0.0; 4];
        for (state, tap) in self.states.iter_mut().zip(taps.iter_mut()) {
            let change = (value - *state) * pass;
            value = change + *state;
            *state = value + change;
            *tap = value;
        }
        // steep, half as steep, flat
        if character < 0.5 {taps[3] + (taps[1] - taps[3]) * character * 2.0} else {taps[1] + (taps[0] - taps[1]) * (character * 2.0 - 1.0)}
    }

    // two stages: low, band and high
    #[inline]
    fn pair(&mut self, input: f32, gain: f32, damping: f32, bend: f32) -> [f32; 3] {
        let [first, second, ..] = self.states;
        let high = (input - (damping + gain) * first - second) / (1.0 + gain * (damping + gain));
        let band = gain * high + first;
        let low = gain * band + second;
        self.states[0] = saturate((gain * high + band) * bend) / bend;
        self.states[1] = gain * band + low;
        [low, band, high]
    }
}

/// A single stage that takes the lows away.
#[derive(Clone, Copy, Default)]
pub struct HighPass {state: f32}

impl HighPass {
    #[inline]
    pub fn process(&mut self, input: f32, gain: f32) -> f32 {
        let change = (input - self.state) * gain / (1.0 + gain);
        let low = change + self.state;
        self.state = low + change;
        input - low
    }
}

/// Halves the sample rate and drops what the lower one can not hold: two chains of all passes.
#[derive(Clone, Copy, Default)]
pub struct Halver {
    even: [[f32; 2]; 6],
    odd: [[f32; 2]; 6]
}

impl Halver {
    const EVEN: [f32; 6] = [0.036681502, 0.27463176, 0.56109897, 0.76974183, 0.89226082, 0.96209455];
    const ODD: [f32; 6] = [0.13654762, 0.42313862, 0.67754005, 0.83988962, 0.93154196, 0.98781637];

    #[inline]
    pub fn process(&mut self, first: f32, second: f32) -> f32 {
        let chain = |stages: &mut [[f32; 2]; 6], factors: &[f32; 6], mut value: f32| {
            for (state, factor) in stages.iter_mut().zip(factors) {
                let output = state[0] + factor * (value - state[1]);
                *state = [value, output];
                value = output;
            }
            value
        };
        (chain(&mut self.even, &Self::EVEN, second) + chain(&mut self.odd, &Self::ODD, first)) * 0.5
    }
}
