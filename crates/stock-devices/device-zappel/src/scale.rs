//! Turns the places of a scale into notes.

pub const COUNT: usize = 6;

/// The semitones of major, minor, dorian, pentatonic, phrygian dominant and lydian.
// WASM CONTRACT: ZappelPattern.ts
const SCALES: [&[i32]; COUNT] = [
    &[0, 2, 4, 5, 7, 9, 11], &[0, 2, 3, 5, 7, 8, 10], &[0, 2, 3, 5, 7, 9, 10], &[0, 3, 5, 7, 10], &[0, 1, 4, 5, 7, 8, 10], &[0, 2, 4, 6, 7, 9, 11]
];

#[derive(Clone, Copy, Default)]
pub struct Scale {
    pub root: i32,
    pub kind: usize
}

impl Scale {
    /// The semitones from C to the place `degree`, 0 is the root, below it is negative.
    pub fn semitones(&self, degree: i32) -> i32 {
        let steps = SCALES[self.kind.min(COUNT - 1)];
        let count = steps.len() as i32;
        self.root + degree.div_euclid(count) * 12 + steps[degree.rem_euclid(count) as usize]
    }

    /// The place closest to `semitones`.
    pub fn degree(&self, semitones: i32) -> i32 {
        (-28..=28).min_by_key(|degree| (self.semitones(*degree) - semitones).abs()).unwrap_or(0)
    }

    /// Three tones on `degree`, all within an octave, so chords move little.
    pub fn chord(&self, degree: i32) -> [i32; 3] {
        [0, 2, 4].map(|step| (self.semitones(degree + step) + 5).rem_euclid(12) - 5)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn places_run_through_the_octaves_and_back() {
        let minor = Scale {root: 9, kind: 1};
        assert_eq!([-7, -1, 0, 2, 7].map(|degree| minor.semitones(degree)), [-3, 7, 9, 12, 21]);
        for kind in 0..COUNT {
            let scale = Scale {root: 2, kind};
            for degree in -14..=14 {assert_eq!(scale.degree(scale.semitones(degree)), degree);}
        }
    }

    #[test]
    fn chords_stay_close() {
        let major = Scale {root: 0, kind: 0};
        assert_eq!(major.chord(0), [0, 4, -5]);
        for degree in -7..=7 {assert!(major.chord(degree).iter().all(|tone| (-5..7).contains(tone)));}
    }
}
