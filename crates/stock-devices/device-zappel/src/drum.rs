//! The four drums, played by the openDrum engines. Every drum has eight sounds and four knobs that bend what a sound asks for.

use dsp::tape_effects::saturate;
use dsp::toy_tones::KNOBS;
use opendrum::bell::{Bell, BellParams};
use opendrum::clap::{Clap, ClapParams};
use opendrum::cymbal::{Cymbal, CymbalParams};
use opendrum::hat::{Hat, HatParams};
use opendrum::kick::{Kick, KickParams};
use opendrum::perc::{Perc, PercParams};
use opendrum::rim::{Rim, RimParams};
use opendrum::shaker::{Shaker, ShakerParams};
use opendrum::snare::{Snare, SnareParams};
use opendrum::tom::{Tom, TomParams};

pub const DRUMS: usize = 4;
pub const SOUNDS: usize = 8;
/// The most samples rendered at once.
pub const CHUNK: usize = 32;
const VELOCITY: f32 = 0.85;

/// Evens out how loud the sounds are.
const LEVELS: [[f32; SOUNDS]; DRUMS] = [
    [0.55, 0.55, 0.48, 0.55, 0.55, 0.5, 0.58, 0.42],
    [0.68, 0.62, 0.85, 0.6, 0.85, 0.75, 0.5, 0.6],
    [0.8, 0.7, 1.0, 0.75, 0.8, 0.8, 0.7, 0.65],
    [0.65, 0.65, 0.8, 0.75, 0.6, 0.65, 0.75, 0.7]
];

/// What a drum sounds like now, a knob in the middle leaves the sound as it is.
#[derive(Clone, Copy, Default)]
pub struct DrumTone {
    pub sound: usize,
    pub knobs: [f32; KNOBS],
    pub attack: f32,
    pub decay: f32
}

impl DrumTone {
    fn semitones(&self) -> f32 {(self.knobs[0] - 0.5) * 24.0}
    fn fall(&self) -> f32 {self.knobs[1] * 2.0}
    fn bite(&self) -> f32 {self.knobs[2] * 2.0}
    fn drive(&self) -> f32 {self.knobs[3] * 24.0}
    fn long(&self) -> f32 {libm::exp2f((self.decay - 0.5) * 5.0)}

    fn kick(&self, bend: f32) -> KickParams {
        let base = KickParams {velocity: VELOCITY, ..KickParams::default()};
        let mut kick = match self.sound {
            // the first follow the kicks measured in opendrum-lab
            0 => KickParams {tune: 49.8, pitch: 26.8, sweep: 0.0027, drift: 5.0, decay: 0.62, click: 0.05, tone: 1100.0, skin: 0.18, ..base},
            1 => KickParams {tune: 49.0, pitch: 26.6, sweep: 0.0085, drift: 0.3, decay: 0.27, punch: 0.25, shape: 0.35, click: 0.5, tone: 1400.0, skin: 0.6, ..base},
            2 => KickParams {tune: 44.0, pitch: 26.0, sweep: 0.003, drift: 5.0, decay: 2.2, punch: -0.1, click: 0.04, tone: 900.0, drive: 3.0, ..base},
            4 => KickParams {tune: 47.5, pitch: 27.5, sweep: 0.0115, drift: 1.0, decay: 0.34, punch: 0.3, shape: 0.33, click: 0.35, tone: 3200.0, skin: 0.3, drive: 3.0, ..base},
            5 => KickParams {tune: 46.0, pitch: 24.0, sweep: 0.012, drift: 1.0, decay: 0.3, punch: 0.2, shape: 0.3, click: 0.3, tone: 2400.0, drive: 7.0, rumble: 0.35, bright: 0.2, ..base},
            6 => KickParams {tune: 52.0, pitch: 13.0, sweep: 0.016, drift: 2.0, decay: 0.42, click: 0.02, tone: 700.0, ..base},
            _ => KickParams {tune: 50.0, pitch: 24.0, sweep: 0.012, drift: 2.0, decay: 0.38, shape: 0.5, click: 0.4, tone: 2600.0, drive: 22.0, volume: -3.0, ..base}
        };
        kick.pitch = (kick.pitch * self.fall() + bend * 12.0).clamp(0.0, 48.0);
        kick.click *= self.bite();
        kick.drive += self.drive();
        kick.decay *= self.long();
        kick
    }

    fn snare(&self, bend: f32) -> SnareParams {
        let base = SnareParams {velocity: VELOCITY, ..SnareParams::default()};
        let mut snare = match self.sound {
            0 => SnareParams {tune: 188.0, ratio: 1.75, pitch: 9.0, sweep: 0.011, decay: 0.16, level: -5.0, wire_decay: 0.22, tone: 4600.0, click: 0.3, ..base},
            2 => SnareParams {tune: 165.0, balance: 0.2, pitch: 2.0, decay: 0.07, punch: -0.3, level: -4.0, wire_decay: 0.32, width: 0.8, curve: -0.5, click: 0.0, volume: -2.0, ..base},
            4 => SnareParams {tune: 172.0, ratio: 1.97, balance: 0.35, pitch: 3.0, sweep: 0.004, decay: 0.19, level: -11.0, wire_decay: 0.2, width: 0.7, click: 0.1, tone: 5200.0, ..base},
            6 => SnareParams {tune: 150.0, pitch: 11.0, sweep: 0.014, decay: 0.22, shape: 0.4, level: -4.0, wire_decay: 0.2, width: 0.4, click: 0.4, tone: 2600.0, drive: 16.0, volume: -3.0, ..base},
            _ => SnareParams {tune: 236.0, ratio: 1.6, pitch: 12.0, sweep: 0.006, decay: 0.08, punch: 0.3, level: -5.0, wire_decay: 0.09, click: 0.6, tone: 6500.0, ..base}
        };
        snare.pitch = (snare.pitch * self.fall() + bend * 12.0).clamp(0.0, 36.0);
        // from no wires at all to all of them
        snare.level = if self.bite() < 0.02 {opendrum::snare::LEVEL_OFF} else {(snare.level + 20.0 * libm::log10f(self.bite())).clamp(opendrum::snare::LEVEL_OFF, -1.0)};
        snare.drive += self.drive();
        (snare.decay, snare.wire_decay) = (snare.decay * self.long(), snare.wire_decay * self.long());
        snare
    }

    fn clap(&self) -> ClapParams {
        let base = ClapParams {velocity: VELOCITY * 0.6, volume: 3.0, ..ClapParams::default()};
        let mut clap = match self.sound {
            1 => ClapParams {snap: 0.3, tone: 1150.0, ..base},
            _ => ClapParams {hands: 6.0, gap: 0.013, spread: 0.5, tone: 900.0, resonance: 0.4, room: -1.0, room_decay: 0.6, tail: 0.5, ..base}
        };
        clap.gap *= self.fall();
        clap.snap = (clap.snap * self.bite()).min(1.0);
        clap.drive += self.drive();
        (clap.decay, clap.room_decay) = (clap.decay * self.long(), clap.room_decay * self.long());
        clap
    }

    fn rim(&self) -> RimParams {
        let base = RimParams {velocity: VELOCITY, ..RimParams::default()};
        let mut rim = match self.sound {
            7 => RimParams {tune: 920.0, ratio: 1.52, balance: 0.35, ring: 0.05, ring_high: 0.03, decay: 0.022, drive: 0.0, click: 0.1, cut: 400.0, ..base},
            _ => RimParams {tune: 480.0, drive: 4.0, ..base}
        };
        rim.high = (self.fall() - 1.0).max(0.0);
        rim.click = (rim.click * self.bite()).min(1.0);
        rim.drive += self.drive();
        (rim.decay, rim.ring) = (rim.decay * self.long(), rim.ring * self.long());
        rim
    }

    fn hat(&self) -> HatParams {
        let base = HatParams {velocity: VELOCITY, ..HatParams::default()};
        let mut hat = match self.sound {
            0 => HatParams {color: 7800.0, decay: 0.07, ..base},
            1 => HatParams {color: 7200.0, hold: 0.03, decay: 0.5, ..base},
            4 => HatParams {color: 5200.0, decay: 0.055, ring: 0.8, reso: 0.35, ..base},
            5 => HatParams {tune: 0.86, color: 5600.0, decay: 0.12, curve: 0.5, ..base},
            _ => HatParams {tune: 1.5, color: 6500.0, hold: 0.012, decay: 0.2, spread: 0.5, ring: 0.7, reso: 0.5, ..base}
        };
        hat.spread = (hat.spread + self.fall() - 1.0).clamp(-1.0, 1.0);
        hat.color *= libm::exp2f((self.bite() - 1.0) * 1.2);
        (hat.decay, hat.hold) = (hat.decay * self.long(), hat.hold * self.long());
        hat
    }

    fn cymbal(&self) -> CymbalParams {
        let base = CymbalParams {velocity: VELOCITY, ..CymbalParams::default()};
        let mut cymbal = if self.sound == 6 {CymbalParams {tune: 0.92, tone: 0.55, decay: 2.2, ..base}} else {CymbalParams {tone: 0.2, decay: 1.1, ..base}};
        cymbal.tone = (cymbal.tone * self.bite()).clamp(0.0, 1.0);
        cymbal.tune *= libm::exp2f((self.fall() - 1.0) * 0.5);
        cymbal.decay *= self.long();
        cymbal
    }

    fn shaker(&self) -> ShakerParams {
        let base = ShakerParams {velocity: VELOCITY, ..ShakerParams::default()};
        ShakerParams {color: base.color * libm::exp2f((self.bite() - 1.0) * 1.2), attack: base.attack * self.fall(), decay: 0.03 * self.long(), ..base}
    }

    fn tom(&self, bend: f32) -> TomParams {
        let base = TomParams {velocity: VELOCITY, ..TomParams::default()};
        let mut tom = match self.sound {
            // a cardboard kick
            3 => TomParams {tune: 78.0, pitch: 11.0, sweep: 0.012, decay: 0.13, shape: 0.35, noise: -16.0, noise_decay: 0.04, color: 0.25, ..base},
            1 => TomParams {tune: 262.0, pitch: 2.0, sweep: 0.018, decay: 0.2, top: 0.3, length: 0.05, noise: -34.0, noise_decay: 0.03, ..base},
            4 => TomParams {tune: 82.0, pitch: 4.0, sweep: 0.04, drift: 1.5, decay: 0.75, sub: 0.2, noise: -26.0, ..base},
            _ => TomParams {tune: 124.0, pitch: 4.0, decay: 0.38, noise: -26.0, noise_decay: 0.12, ..base}
        };
        tom.pitch = (tom.pitch * self.fall() + bend * 12.0).clamp(0.0, 36.0);
        tom.noise = if self.bite() < 0.02 {-48.0} else {(tom.noise + 40.0 * libm::log10f(self.bite())).clamp(-48.0, -3.0)};
        tom.drive += self.drive();
        (tom.decay, tom.noise_decay) = (tom.decay * self.long(), tom.noise_decay * self.long());
        tom
    }

    fn perc(&self, bend: f32) -> PercParams {
        let base = PercParams {velocity: VELOCITY, ..PercParams::default()};
        let mut perc = match self.sound {
            5 => PercParams {tune: 2850.0, ratio: 1.42, index: 0.22, bite: 0.5, pitch: 0.0, decay: 1.4, volume: -6.0, ..base},
            6 => PercParams {tune: 130.0, ratio: 1.0, index: 0.25, bite: 0.08, pitch: 42.0, sweep: 0.06, decay: 0.26, volume: -4.0, ..base},
            _ => PercParams {tune: 720.0, ratio: 1.0, index: 0.04, bite: 0.03, pitch: -20.0, sweep: 0.035, decay: 0.12, ..base}
        };
        perc.pitch = (perc.pitch * self.fall() + bend * 12.0).clamp(-48.0, 48.0);
        perc.index = (perc.index * self.bite()).min(1.0);
        perc.drive += self.drive();
        perc.decay *= self.long();
        perc
    }

    fn bell(&self) -> BellParams {
        let base = BellParams {velocity: VELOCITY, ..BellParams::default()};
        BellParams {ratio: base.ratio + (self.fall() - 1.0) * 0.45, strike: (base.strike * self.bite()).min(1.0), decay: 0.4 * self.long(), ..base}
    }
}

/// Which engine a sound is played by.
#[derive(Clone, Copy, PartialEq)]
enum Engine {Kick, Snare, Clap, Rim, Hat, Shaker, Cymbal, Tom, Perc, Bell}

const ENGINES: [[Engine; SOUNDS]; DRUMS] = [
    [Engine::Kick, Engine::Kick, Engine::Kick, Engine::Tom, Engine::Kick, Engine::Kick, Engine::Kick, Engine::Kick],
    [Engine::Snare, Engine::Clap, Engine::Snare, Engine::Rim, Engine::Snare, Engine::Clap, Engine::Snare, Engine::Snare],
    [Engine::Hat, Engine::Hat, Engine::Shaker, Engine::Cymbal, Engine::Hat, Engine::Hat, Engine::Cymbal, Engine::Hat],
    [Engine::Tom, Engine::Tom, Engine::Bell, Engine::Rim, Engine::Tom, Engine::Perc, Engine::Perc, Engine::Perc]
];

/// All drums. A track that changes its sound lets the old one ring.
pub struct Drums {
    kick: Kick,
    box_kick: Tom,
    snare: Snare,
    clap: Clap,
    side_stick: Rim,
    hat: Hat,
    shaker: Shaker,
    cymbal: Cymbal,
    tom: Tom,
    wood: Rim,
    perc: Perc,
    bell: Bell,
    // the sound of the last hit, how far the magic bends it and the seconds since
    sounds: [usize; DRUMS],
    bends: [f32; DRUMS],
    ages: [f32; DRUMS]
}

impl Drums {
    /// Makes one drum after the other ready, all at once are too large for the stack.
    pub fn reset(&mut self, sample_rate: f32) {
        self.kick = Kick::new(sample_rate);
        self.box_kick = Tom::new(sample_rate);
        self.snare = Snare::new(sample_rate);
        self.clap = Clap::new(sample_rate);
        self.side_stick = Rim::new(sample_rate);
        self.hat = Hat::new(sample_rate);
        self.shaker = Shaker::new(sample_rate);
        self.cymbal = Cymbal::new(sample_rate);
        self.tom = Tom::new(sample_rate);
        self.wood = Rim::new(sample_rate);
        self.perc = Perc::new(sample_rate);
        self.bell = Bell::new(sample_rate);
        self.ages = [f32::INFINITY; DRUMS];
    }

    pub fn is_active(&self, drum: usize) -> bool {
        !match drum {
            0 => self.kick.is_silent() && self.box_kick.is_silent(),
            1 => self.snare.is_silent() && self.clap.is_silent() && self.side_stick.is_silent(),
            2 => self.hat.is_silent() && self.shaker.is_silent() && self.cymbal.is_silent(),
            _ => self.tom.is_silent() && self.wood.is_silent() && self.perc.is_silent() && self.bell.is_silent()
        }
    }

    pub fn hit(&mut self, drum: usize, tone: &DrumTone, velocity: f32, semitones: f32, bend: f32) {
        let pitch = semitones + tone.semitones();
        let engine = ENGINES[drum][tone.sound.min(SOUNDS - 1)];
        (self.sounds[drum], self.bends[drum], self.ages[drum]) = (tone.sound, bend, 0.0);
        // what has no falling pitch begins beside its own
        let beside = pitch + bend * 6.0;
        // a closing hat ends an open one
        if drum == 2 {
            if engine != Engine::Hat {self.hat.choke();}
            if engine != Engine::Cymbal {self.cymbal.choke();}
        }
        match (engine, drum) {
            (Engine::Kick, _) => self.kick.note_on(0, velocity, pitch, &tone.kick(bend)),
            (Engine::Tom, 0) => self.box_kick.note_on(0, velocity, pitch, &tone.tom(bend)),
            (Engine::Tom, _) => self.tom.note_on(0, velocity, pitch, &tone.tom(bend)),
            (Engine::Snare, _) => self.snare.note_on(0, velocity, pitch, &tone.snare(bend)),
            (Engine::Clap, _) => self.clap.note_on(0, velocity, beside, &tone.clap()),
            (Engine::Rim, 1) => self.side_stick.note_on(0, velocity, beside, &tone.rim()),
            (Engine::Rim, _) => self.wood.note_on(0, velocity, beside, &tone.rim()),
            (Engine::Hat, _) => self.hat.note_on(0, velocity, beside, &tone.hat()),
            (Engine::Shaker, _) => self.shaker.note_on(0, velocity, beside, &tone.shaker()),
            (Engine::Cymbal, _) => self.cymbal.note_on(0, velocity, beside, &tone.cymbal()),
            (Engine::Perc, _) => self.perc.note_on(0, velocity, pitch, &tone.perc(bend)),
            (Engine::Bell, _) => self.bell.note_on(0, velocity, beside, &tone.bell())
        }
    }

    /// Writes up to `CHUNK` samples of a drum.
    pub fn render(&mut self, drum: usize, tone: &DrumTone, bpm: f32, sample_rate: f32, output: &mut [f32]) {
        output.fill(0.0);
        let mut chunk = [0.0f32; CHUNK];
        let chunk = &mut chunk[..output.len()];
        let bend = self.bends[drum];
        // the ringing drum keeps the sound it was hit with
        let tone = DrumTone {sound: self.sounds[drum], ..*tone};
        macro_rules! add {
            ($engine:ident, $params:expr $(, $bpm:expr)?) => {
                if !self.$engine.is_silent() {
                    self.$engine.process(&$params, $($bpm,)? chunk);
                    for (sum, value) in output.iter_mut().zip(chunk.iter()) {*sum += *value;}
                }
            };
        }
        match drum {
            0 => {
                add!(kick, tone.kick(bend), bpm);
                add!(box_kick, tone.tom(bend));
            }
            1 => {
                add!(snare, tone.snare(bend));
                add!(clap, tone.clap());
                add!(side_stick, tone.rim());
            }
            2 => {
                add!(hat, tone.hat());
                add!(shaker, tone.shaker());
                add!(cymbal, tone.cymbal());
            }
            _ => {
                add!(tom, tone.tom(bend));
                add!(wood, tone.rim());
                add!(perc, tone.perc(bend));
                add!(bell, tone.bell());
            }
        }
        // these have no drive of their own
        let plain = drum == 2 || ENGINES[drum][tone.sound.min(SOUNDS - 1)] == Engine::Bell;
        let push = 1.0 + tone.knobs[3] * tone.knobs[3] * 12.0;
        let level = LEVELS[drum][tone.sound.min(SOUNDS - 1)];
        let swell = tone.attack * tone.attack * 0.4;
        for value in output.iter_mut() {
            if plain && push > 1.01 {*value = saturate(*value * push) / libm::sqrtf(push);}
            *value *= level * if swell < 1.0e-3 {1.0} else {(self.ages[drum] / swell).min(1.0)};
            self.ages[drum] += 1.0 / sample_rate;
        }
    }
}
