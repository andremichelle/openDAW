//! What makes the tone of a voice and of a lip driven tube: folds that open and close and let air through in pulses.
//! The mouth after them is made of filters. Valid when zeroed.

use crate::fast_math::fast_sin_tau;

/// The air that gets through and how fast it changes, the first is round and low, the second has the bright harmonics.
#[derive(Clone, Copy, Default, Debug)]
pub struct Airflow {
    pub flow: f32,
    pub edge: f32,
    /// a new cycle began, whoever wants unrest changes something now
    pub began: bool
}

#[derive(Clone, Copy, Default, Debug)]
pub struct VocalFolds {
    phase: f32,
    last: f32,
    odd: bool
}

impl VocalFolds {
    /// Folds that are somewhere in their cycle, so several never start as one.
    pub fn at(phase: f32) -> Self {Self {phase, ..Self::default()}}

    /// The flow in the middle of all, to take off so nothing pushes the speaker out.
    pub fn mean(open: f32, close: f32, rough: f32) -> f32 {
        open * ((1.0 - close) * 0.5 + close * core::f32::consts::FRAC_2_PI) * (1.0 - 0.5 * rough)
    }

    /// `step` is the frequency by the sample rate, `open` the part of a cycle they let air through and `close`
    /// the part of that they need to shut, a third is a relaxed voice and less a pressed one. `rough` from 0 to 1
    /// weakens every second pulse until the tone sounds an octave lower.
    #[inline]
    pub fn next(&mut self, step: f32, open: f32, close: f32, rough: f32) -> Airflow {
        self.phase += step;
        let began = self.phase >= 1.0;
        if began {
            self.phase -= 1.0;
            self.odd = !self.odd;
        }
        let fall = open * close;
        let rise = open - fall;
        let flow = if self.phase < rise {
            0.5 - 0.5 * fast_sin_tau((0.25 + 0.5 * self.phase / rise) as f64) as f32
        } else if self.phase < open {
            fast_sin_tau((0.25 + 0.25 * (self.phase - rise) / fall) as f64) as f32
        } else {
            0.0
        } * if self.odd {1.0 - rough} else {1.0};
        // the difference of a smooth flow aliases far less than its slope would
        let edge = (flow - self.last) / step.max(1.0e-6) * open * 0.2;
        self.last = flow;
        Airflow {flow, edge, began}
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const RATE: f32 = 48_000.0;

    fn at(samples: &[f32], frequency: f32) -> f32 {
        let (cosine, sine) = samples.iter().enumerate().fold((0.0f64, 0.0f64), |(cosine, sine), (index, value)| {
            let angle = core::f64::consts::TAU * frequency as f64 * index as f64 / RATE as f64;
            (cosine + *value as f64 * libm::cos(angle), sine + *value as f64 * libm::sin(angle))
        });
        (libm::hypot(cosine, sine) / samples.len() as f64 * 2.0) as f32
    }

    #[test]
    fn has_harmonics_far_up_and_stays_bounded() {
        let mut folds = VocalFolds::default();
        let edges: Vec<f32> = (0..48_000).map(|_| folds.next(100.0 / RATE, 0.6, 0.33, 0.0).edge).collect();
        assert!(edges.iter().all(|edge| edge.abs() < 1.5));
        assert!(at(&edges, 100.0) > 0.1);
        assert!(at(&edges, 1500.0) > at(&edges, 100.0) * 0.01);
        assert!(at(&edges, 1550.0) < at(&edges, 1500.0) * 0.02);
    }

    #[test]
    fn knows_its_mean() {
        let mut folds = VocalFolds::default();
        let sum: f32 = (0..48_000).map(|_| folds.next(100.0 / RATE, 0.6, 0.33, 0.5).flow).sum();
        assert!((sum / 48_000.0 - VocalFolds::mean(0.6, 0.33, 0.5)).abs() < 0.002);
    }

    #[test]
    fn rough_folds_sound_an_octave_lower() {
        let [clean, rough] = [0.0, 0.7].map(|rough| {
            let mut folds = VocalFolds::default();
            let edges: Vec<f32> = (0..48_000).map(|_| folds.next(100.0 / RATE, 0.6, 0.33, rough).edge).collect();
            at(&edges, 50.0)
        });
        assert!(clean < 0.001 && rough > 0.05, "{clean} {rough}");
    }
}
