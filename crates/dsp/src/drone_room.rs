//! The room long tones stand in: a reverb that sleeps once it has died away and a limiter that does not bend them.

use crate::freeverb::FreeVerb;
use crate::slow_limiter::SlowLimiter;

const REVERB_SECONDS: f32 = 8.0;
const REVERB_GAIN: f32 = 5.0;
/// The most frames of one call.
const MAX_FRAMES: usize = 128;

pub struct DroneRoom {
    reverb: FreeVerb,
    limiter: SlowLimiter,
    sample_rate: f32,
    // samples until the room has died away
    left: usize
}

impl DroneRoom {
    /// Fills a zeroed one, it is too large to be moved.
    pub fn init(&mut self, sample_rate: f32) {
        self.reverb.init(sample_rate);
        self.reverb.room_size = 0.85;
        self.reverb.damp = 0.35;
        self.limiter = SlowLimiter::new(sample_rate);
        self.sample_rate = sample_rate;
        self.left = 0;
    }

    pub fn clear(&mut self) {
        if self.left > 0 {self.reverb.clear();}
        self.left = 0;
    }

    /// Adds `dry` to the output, `sounding` keeps the room awake.
    pub fn process(&mut self, dry: [&[f32]; 2], sounding: bool, mix: f32, gain: f32, output: [&mut [f32]; 2]) {
        let [left, right] = output;
        let frames = left.len();
        if sounding {self.left = (REVERB_SECONDS * self.sample_rate) as usize;}
        if self.left == 0 {return;}
        self.left = self.left.saturating_sub(frames);
        self.reverb.dry_gain = 1.0 - mix * 0.5;
        self.reverb.wet_gain = mix * REVERB_GAIN;
        let mut mixed = [[0.0f32; MAX_FRAMES]; 2];
        let [mixed_left, mixed_right] = &mut mixed;
        self.reverb.process(dry[0], dry[1], mixed_left, mixed_right, 0, frames);
        for index in 0..frames {
            let [limited_left, limited_right] = self.limiter.process(mixed_left[index], mixed_right[index]);
            left[index] += limited_left * gain;
            right[index] += limited_right * gain;
        }
    }
}
