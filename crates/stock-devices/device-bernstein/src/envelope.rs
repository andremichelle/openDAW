//! An envelope as a capacitor makes it: fast at first, then slower.

#[derive(Clone, Copy, Debug)]
pub struct Times {
    pub attack: f32,
    pub decay: f32,
    pub sustain: f32,
    pub release: f32
}

#[derive(Clone, Copy, PartialEq, Default)]
enum Stage {#[default] Idle, Attack, Decay, Release}

#[derive(Clone, Copy, Default)]
pub struct Envelope {
    stage: Stage,
    value: f32
}

impl Envelope {
    // where the attack would end, it is cut at one
    const PEAK: f32 = 1.3;

    pub fn start(&mut self) {*self = Self {stage: Stage::Attack, value: 0.0};}

    pub fn release(&mut self) {if self.stage != Stage::Idle {self.stage = Stage::Release;}}

    pub fn value(&self) -> f32 {self.value}

    pub fn is_idle(&self) -> bool {self.stage == Stage::Idle}

    /// The value after another `seconds`, `scale` stretches the times.
    pub fn advance(&mut self, seconds: f32, times: &Times, scale: f32) -> f32 {
        let towards = |value: f32, target: f32, time: f32| target + (value - target) * libm::expf(-seconds / (time * scale));
        match self.stage {
            Stage::Idle => self.value = 0.0,
            Stage::Attack => {
                self.value = towards(self.value, Self::PEAK, times.attack / 1.466);
                if self.value >= 1.0 {
                    self.value = 1.0;
                    self.stage = Stage::Decay;
                }
            }
            Stage::Decay => self.value = towards(self.value, times.sustain, times.decay * 0.25),
            Stage::Release => {
                self.value = towards(self.value, 0.0, times.release * 0.25);
                if self.value < 1.0e-4 {*self = Self::default();}
            }
        }
        self.value
    }
}
