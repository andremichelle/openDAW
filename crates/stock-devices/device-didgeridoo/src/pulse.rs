//! The rhythms a player tongues into the drone, soft accents that open the mouth.

/// Where an accent lies in the cycle, how strong it is and how bright.
type Accent = (f32, f32, f32);

const THREES: &[Accent] = &[(0.0, 1.0, 0.9), (1.0 / 3.0, 0.55, 0.4), (2.0 / 3.0, 0.55, 0.4)];
const GALLOP: &[Accent] = &[(0.0, 1.0, 0.9), (0.5, 0.6, 0.35), (0.75, 0.8, 0.65)];
const HEART: &[Accent] = &[(0.0, 1.0, 0.35), (0.24, 0.7, 0.15)];
const DREAM: &[Accent] = &[
    (0.0, 1.0, 1.0), (3.0 / 16.0, 0.6, 0.4), (6.0 / 16.0, 0.8, 0.75), (10.0 / 16.0, 0.6, 0.3), (12.0 / 16.0, 0.9, 0.85),
    (14.0 / 16.0, 0.5, 0.3)
];

// WASM CONTRACT: the order of DidgeridooPage.ts
pub const PATTERNS: usize = 6;
pub const BEATS: [f32; 5] = [16.0, 8.0, 4.0, 2.0, 1.0];

/// How hard the player blows and how bright the mouth is, both from 0 to 1.
#[derive(Clone, Copy, Default, Debug, PartialEq)]
pub struct Push {
    pub level: f32,
    pub bright: f32
}

/// The push at a place from 0 to 1 of a cycle that lasts `seconds`.
pub fn push_at(pattern: usize, place: f32, seconds: f32) -> Push {
    let accents = match pattern {
        1 => {
            let wave = 0.5 - 0.5 * libm::cosf(core::f32::consts::TAU * place);
            return Push {level: 0.45 + 0.55 * wave, bright: wave};
        }
        2 => THREES,
        3 => GALLOP,
        4 => HEART,
        5 => DREAM,
        _ => return Push::default()
    };
    let decay = (seconds * 0.13).clamp(0.05, 0.7);
    accents.iter().fold(Push::default(), |sum, (at, level, bright)| {
        // the tail of an accent may reach into the next cycle
        let past = wrap(place - at) * seconds;
        let tail = libm::expf(-past / decay) * (1.0 - libm::expf(-past / 0.012));
        Push {level: sum.level.max(tail * level), bright: sum.bright.max(tail * bright)}
    })
}

fn wrap(place: f32) -> f32 {place - libm::floorf(place)}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_pattern_stays_in_range_and_moves() {
        for pattern in 1..PATTERNS {
            for beats in BEATS {
                let seconds = beats * 0.5;
                let pushes: Vec<Push> = (0..1000).map(|index| push_at(pattern, index as f32 / 1000.0, seconds)).collect();
                assert!(pushes.iter().all(|push| (0.0..=1.0).contains(&push.level) && (0.0..=1.0).contains(&push.bright)));
                let high = pushes.iter().fold(0.0f32, |high, push| high.max(push.level));
                let low = pushes.iter().fold(1.0f32, |low, push| low.min(push.level));
                assert!(high - low > 0.4, "{pattern} {beats} {low} {high}");
            }
        }
        assert_eq!(push_at(0, 0.3, 1.0), Push::default());
    }
}
