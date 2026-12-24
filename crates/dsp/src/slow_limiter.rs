//! A limiter for long tones: it turns down fast and up again slowly, so a low tone is not bent by it.

/// Turns down what gets too loud and slowly up again, so long tones stay clean.
#[derive(Clone, Copy, Default)]
pub struct SlowLimiter {
    envelope: f32,
    attack: f32,
    release: f32
}

impl SlowLimiter {
    const CEILING: f32 = 0.7;

    pub fn new(sample_rate: f32) -> Self {
        Self {envelope: 0.0, attack: 1.0 - libm::expf(-1.0 / (0.002 * sample_rate)), release: libm::expf(-1.0 / (0.6 * sample_rate))}
    }

    pub fn process(&mut self, left: f32, right: f32) -> [f32; 2] {
        let peak = left.abs().max(right.abs());
        self.envelope = if peak > self.envelope {self.envelope + (peak - self.envelope) * self.attack} else {self.envelope * self.release};
        let gain = Self::CEILING / self.envelope.max(Self::CEILING);
        [limit(left * gain), limit(right * gain)]
    }
}

/// Leaves quiet sound alone and bends what gets too loud, never over one.
fn limit(value: f32) -> f32 {
    const KNEE: f32 = 0.8;
    let size = value.abs();
    if size <= KNEE {return value;}
    let over = (size - KNEE) / (1.0 - KNEE);
    libm::copysignf(KNEE + (1.0 - KNEE) * over / (1.0 + over), value)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn leaves_quiet_sound_alone_and_never_exceeds_one() {
        let mut limiter = SlowLimiter::new(48_000.0);
        assert_eq!(limiter.process(0.5, -0.3), [0.5, -0.3]);
        for index in 0..48_000 {
            let [left, right] = limiter.process(libm::sinf(index as f32 * 0.01) * 6.0, 4.0);
            assert!(left.abs() < 1.0 && right.abs() < 1.0);
        }
    }
}
