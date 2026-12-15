//! The wet-path low cut and high cut: a 12 dB/oct high-pass and a 12 dB/oct
//! low-pass built on the kit's zero-delay-feedback SVF.
//!
//! Both filters have a fixed Butterworth Q, so they have no resonant peak. Their
//! cutoffs are smoothed in Hz and the coefficients are refreshed at control rate
//! while a cutoff moves. The open ends of the two ranges are an exact bypass: the
//! filter keeps running while bypassed, but a smoothed bypass gain of 0 blends the
//! input back in.

use dsp::svf::{Svf, SvfCoefficients};
use math::clamp;

/// The open end of Low Cut: 20 Hz. At or below this the high-pass is bypassed.
pub const LOW_CUT_MIN_HZ: f32 = 20.0;
/// The closed end of Low Cut: 2 kHz.
pub const LOW_CUT_MAX_HZ: f32 = 2000.0;
/// The closed end of High Cut: 1 kHz.
pub const HIGH_CUT_MIN_HZ: f32 = 1000.0;
/// The open end of High Cut: 20 kHz. At or above this the low-pass is bypassed.
pub const HIGH_CUT_MAX_HZ: f32 = 20000.0;

/// `1 / sqrt(2)`: maximally flat 2-pole response, i.e. 12 dB/oct with no peak.
const BUTTERWORTH_Q: f32 = core::f32::consts::FRAC_1_SQRT_2;

/// One-pole time constant for cutoff changes (seconds).
const CUTOFF_SMOOTH_SECONDS: f32 = 0.010;
/// One-pole time constant for the open-end bypass blend (seconds).
const BYPASS_SMOOTH_SECONDS: f32 = 0.005;
/// How often the SVF coefficients are recomputed while a cutoff moves.
const COEFF_INTERVAL: usize = 8;

/// Two SVFs (one per channel) sharing one coefficient set for a stereo filter,
/// plus its smoothed cutoff and bypass state. Valid only after [`WetFilter::init`].
#[derive(Default)]
pub struct WetFilter {
    sample_rate: f32,
    low_target: f32,
    high_target: f32,
    low_hz: f32,
    high_hz: f32,
    low_active_target: f32,
    high_active_target: f32,
    low_active: f32,
    high_active: f32,
    low_coeff: SvfCoefficients,
    high_coeff: SvfCoefficients,
    low_l: Svf,
    low_r: Svf,
    high_l: Svf,
    high_r: Svf,
    cutoff_smooth: f32,
    bypass_smooth: f32,
    counter: usize
}

fn low_active_target(low_hz: f32) -> f32 {
    if low_hz <= LOW_CUT_MIN_HZ {0.0} else {1.0}
}

fn high_active_target(high_hz: f32) -> f32 {
    if high_hz >= HIGH_CUT_MAX_HZ {0.0} else {1.0}
}

impl WetFilter {
    /// Prepare the filter on an already-zeroed instance. `low_hz` and `high_hz` are
    /// the initial targets; the smoothed values start at them, so a fresh preset
    /// does not fade in.
    pub fn init(&mut self, sample_rate: f32, low_hz: f32, high_hz: f32) {
        let rate = if sample_rate.is_finite() && sample_rate > 0.0 {sample_rate} else {48000.0};
        self.sample_rate = rate;
        self.cutoff_smooth = smoother(rate, CUTOFF_SMOOTH_SECONDS);
        self.bypass_smooth = smoother(rate, BYPASS_SMOOTH_SECONDS);
        self.low_target = sanitize_cutoff(low_hz, LOW_CUT_MIN_HZ, LOW_CUT_MAX_HZ);
        self.high_target = sanitize_cutoff(high_hz, HIGH_CUT_MIN_HZ, HIGH_CUT_MAX_HZ);
        self.low_active_target = low_active_target(self.low_target);
        self.high_active_target = high_active_target(self.high_target);
        self.low_hz = self.low_target;
        self.high_hz = self.high_target;
        self.low_active = self.low_active_target;
        self.high_active = self.high_active_target;
        self.low_l.reset();
        self.low_r.reset();
        self.high_l.reset();
        self.high_r.reset();
        self.counter = 0;
        self.update_coefficients();
    }

    /// Set the targets the smoothed cutoffs move toward. The filter state is kept,
    /// so a sweeping cutoff (or the bypass at an open end) never clicks.
    pub fn set_cutoffs(&mut self, low_hz: f32, high_hz: f32) {
        self.low_target = sanitize_cutoff(low_hz, LOW_CUT_MIN_HZ, LOW_CUT_MAX_HZ);
        self.high_target = sanitize_cutoff(high_hz, HIGH_CUT_MIN_HZ, HIGH_CUT_MAX_HZ);
        self.low_active_target = low_active_target(self.low_target);
        self.high_active_target = high_active_target(self.high_target);
    }

    /// Jump the smoothed values to the current targets. Used on the first block
    /// after init/reset so stored project values and test settings apply at once.
    pub fn snap(&mut self) {
        self.low_hz = self.low_target;
        self.high_hz = self.high_target;
        self.low_active = self.low_active_target;
        self.high_active = self.high_active_target;
        self.counter = 0;
        self.update_coefficients();
    }

    /// Clear the filter histories and snap the controls to their targets.
    pub fn reset(&mut self) {
        self.low_l.reset();
        self.low_r.reset();
        self.high_l.reset();
        self.high_r.reset();
        self.snap();
    }

    fn update_coefficients(&mut self) {
        self.low_coeff = SvfCoefficients::new(self.low_hz, BUTTERWORTH_Q, self.sample_rate);
        self.high_coeff = SvfCoefficients::new(self.high_hz, BUTTERWORTH_Q, self.sample_rate);
    }

    /// Filter `left` and `right` over `from..to` in place. Low Cut runs first, then
    /// High Cut. Both are bypassed at their open ends.
    pub fn process(&mut self, left: &mut [f32], right: &mut [f32], from: usize, to: usize) {
        let rate = self.sample_rate;
        let cutoff_smooth = self.cutoff_smooth;
        let bypass_smooth = self.bypass_smooth;
        let low_target = self.low_target;
        let high_target = self.high_target;
        let low_active_target = self.low_active_target;
        let high_active_target = self.high_active_target;
        let mut low_hz = self.low_hz;
        let mut high_hz = self.high_hz;
        let mut low_active = self.low_active;
        let mut high_active = self.high_active;
        let mut low_coeff = self.low_coeff;
        let mut high_coeff = self.high_coeff;
        let mut counter = self.counter;
        for index in from..to {
            low_hz += (low_target - low_hz) * cutoff_smooth;
            high_hz += (high_target - high_hz) * cutoff_smooth;
            low_active += (low_active_target - low_active) * bypass_smooth;
            high_active += (high_active_target - high_active) * bypass_smooth;
            if counter == 0 {
                low_coeff = SvfCoefficients::new(low_hz, BUTTERWORTH_Q, rate);
                high_coeff = SvfCoefficients::new(high_hz, BUTTERWORTH_Q, rate);
                counter = COEFF_INTERVAL;
            }
            counter -= 1;
            let input_l = left[index];
            let input_r = right[index];
            let high_pass_l = self.low_l.process(input_l, &low_coeff).high;
            let high_pass_r = self.low_r.process(input_r, &low_coeff).high;
            // The bypass blend is exact at 0: x + 0 * (filtered - x) == x.
            let filtered_l = input_l + low_active * (high_pass_l - input_l);
            let filtered_r = input_r + low_active * (high_pass_r - input_r);
            let low_pass_l = self.high_l.process(filtered_l, &high_coeff).low;
            let low_pass_r = self.high_r.process(filtered_r, &high_coeff).low;
            left[index] = filtered_l + high_active * (low_pass_l - filtered_l);
            right[index] = filtered_r + high_active * (low_pass_r - filtered_r);
        }
        self.low_hz = low_hz;
        self.high_hz = high_hz;
        self.low_active = low_active;
        self.high_active = high_active;
        self.low_coeff = low_coeff;
        self.high_coeff = high_coeff;
        self.counter = counter;
    }
}

fn smoother(sample_rate: f32, seconds: f32) -> f32 {
    // 1 - exp(-1 / (tau * sr)), evaluated in f64 like the kit's other control math.
    (1.0 - math::exp(-1.0 / (seconds as f64 * sample_rate as f64))) as f32
}

fn sanitize_cutoff(value: f32, min: f32, max: f32) -> f32 {
    if value.is_finite() {clamp(value, min, max)} else {min}
}

#[cfg(test)]
mod tests {
    use super::*;

    const RATE: f32 = 48000.0;

    fn render_block(filter: &mut WetFilter, frequency: f32, phase: &mut usize) -> (Vec<f32>, Vec<f32>) {
        let mut left = Vec::with_capacity(128);
        let mut right = Vec::with_capacity(128);
        for _ in 0..128 {
            let sample = 0.5 * math::sin(core::f32::consts::TAU * frequency * *phase as f32 / RATE);
            left.push(sample);
            right.push(sample);
            *phase += 1;
        }
        filter.process(&mut left, &mut right, 0, 128);
        (left, right)
    }

    fn filter_gain(low: f32, high: f32, frequency: f32, rate: f32) -> f32 {
        let mut filter = WetFilter::default();
        filter.init(rate, low, high);
        let mut phase = 0usize;
        let blocks = ((rate * 0.3) as usize / 128).max(4);
        let mut output_energy = 0.0f64;
        let mut input_energy = 0.0f64;
        for block in 0..blocks {
            let mut left = Vec::with_capacity(128);
            let mut right = Vec::with_capacity(128);
            for _ in 0..128 {
                let sample = 0.5 * math::sin(core::f32::consts::TAU * frequency * phase as f32 / rate);
                left.push(sample);
                right.push(sample);
                if block >= blocks / 2 {
                    input_energy += sample as f64 * sample as f64;
                }
                phase += 1;
            }
            filter.process(&mut left, &mut right, 0, 128);
            if block >= blocks / 2 {
                output_energy += left.iter().map(|&sample| sample as f64 * sample as f64).sum::<f64>();
            }
        }
        if input_energy > 0.0 {(output_energy / input_energy).sqrt() as f32} else {0.0}
    }

    #[test]
    fn open_ends_are_exact_bypass() {
        let mut filter = WetFilter::default();
        filter.init(RATE, LOW_CUT_MIN_HZ, HIGH_CUT_MAX_HZ);
        let input: Vec<f32> = (0..128).map(|index| math::sin(index as f32 * 0.21) * 0.7).collect();
        let mut left = input.clone();
        let mut right = input.clone();
        filter.process(&mut left, &mut right, 0, 128);
        assert_eq!(left, input);
        assert_eq!(right, input);
    }

    #[test]
    fn filters_have_the_right_band_and_slope() {
        let low_blocked = filter_gain(500.0, 20000.0, 100.0, RATE);
        let low_passed = filter_gain(500.0, 20000.0, 2000.0, RATE);
        assert!(low_blocked < 0.1, "100 Hz through a 500 Hz low cut: {low_blocked}");
        assert!(low_passed > 0.9, "2 kHz through a 500 Hz low cut: {low_passed}");

        let high_passed = filter_gain(20.0, 5000.0, 1000.0, RATE);
        let high_blocked = filter_gain(20.0, 5000.0, 8000.0, RATE);
        assert!(high_passed > 0.9, "1 kHz through a 5 kHz high cut: {high_passed}");
        assert!(high_blocked < 0.5, "8 kHz through a 5 kHz high cut: {high_blocked}");

        let one_octave = filter_gain(500.0, 20000.0, 250.0, RATE);
        assert!(one_octave < 0.3, "250 Hz through a 500 Hz low cut: {one_octave}");
    }

    #[test]
    fn responses_hold_at_supported_rates_and_sweeps_stay_finite() {
        for rate in [44100.0, 48000.0, 96000.0] {
            assert!(filter_gain(500.0, 20000.0, 100.0, rate) < 0.1);
            assert!(filter_gain(500.0, 20000.0, 2000.0, rate) > 0.9);
            assert!(filter_gain(20.0, 5000.0, 1000.0, rate) > 0.9);
            assert!(filter_gain(20.0, 5000.0, 8000.0, rate) < 0.5);
        }
        let mut filter = WetFilter::default();
        filter.init(RATE, LOW_CUT_MIN_HZ, HIGH_CUT_MAX_HZ);
        let mut phase = 0usize;
        let mut max = 0.0f32;
        for block in 0..400 {
            let progress = block as f32 / 400.0;
            filter.set_cutoffs(20.0 + progress * 1980.0, 20000.0 - progress * 19000.0);
            let (left, right) = render_block(&mut filter, 440.0, &mut phase);
            for sample in left.iter().chain(right.iter()) {
                assert!(sample.is_finite(), "sweep produced a non-finite sample");
                max = max.max(sample.abs());
            }
        }
        assert!(max < 4.0, "sweep peak {max}");
    }

    #[test]
    fn nonlinear_values_are_sanitised_and_snapped() {
        let mut filter = WetFilter::default();
        filter.init(RATE, f32::NAN, f32::INFINITY);
        assert_eq!(filter.low_target, LOW_CUT_MIN_HZ);
        assert_eq!(filter.high_target, HIGH_CUT_MIN_HZ);
        filter.set_cutoffs(5000.0, 100.0);
        assert_eq!(filter.low_target, LOW_CUT_MAX_HZ);
        assert_eq!(filter.high_target, HIGH_CUT_MIN_HZ);
        filter.snap();
        assert_eq!(filter.low_hz, LOW_CUT_MAX_HZ);
        assert_eq!(filter.high_hz, HIGH_CUT_MIN_HZ);
    }

}
