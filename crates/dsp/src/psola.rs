//! A real-time streaming TD-PSOLA (Time-Domain Pitch-Synchronous Overlap-Add) pitch shifter. Unlike a
//! granular/doppler resampling shifter (a swept delay line, which sounds like the tape speeding
//! up / down whenever the ratio moves), PSOLA copies whole WAVEFORM PERIODS
//! and overlap-adds them at a new spacing: pitch changes, duration and formants do not, and a moving ratio
//! produces no doppler. This is the quality path for the autotune device.
//!
//! It needs the input's PERIOD (fed from the pitch detector) to place analysis marks, plus the shift ratio.
//! Zero-allocation: all state is fixed arrays. A fixed lookahead latency of `2 * MAX_PERIOD` samples lets
//! every synthesis grain see its full extent before the output is read.

const MAX_PERIOD: i64 = 640; // longest input period handled (~75 Hz at 48k); grains span up to 2x this
const MIN_PERIOD: f64 = 40.0; // shortest (~1200 Hz)
const RING_SIZE: usize = 4096;
const RING_MASK: i64 = (RING_SIZE - 1) as i64;
const LATENCY: i64 = 2 * MAX_PERIOD; // output lags input so a grain's full ±P extent is buffered
pub const LATENCY_FRAMES: u32 = LATENCY as u32;
const MARKS: usize = 64; // recent analysis marks kept for nearest-mark lookup
const MIN_RATIO: f64 = 0.5; // clamp: below this, 2P grains leave gaps in the overlap-add
const MAX_RATIO: f64 = 2.0;
const MIN_HARMONY_RATIO: f64 = 0.35; // harmony voice spans ±12 st interval + ±6 st correction
const MAX_HARMONY_RATIO: f64 = 3.0;
const MIN_FORMANT_RATIO: f64 = 0.5; // ±12 st vocal-tract scaling
const MAX_FORMANT_RATIO: f64 = 2.0;
const FORMANT_UNITY_EPSILON: f64 = 1.0e-6;
const HARMONY_OFF_EPSILON: f32 = 1.0e-6;
const WINDOW_CACHE: usize = 2 * MAX_PERIOD as usize + 1; // one Hann window over ±MAX_PERIOD

struct PsolaVoice {
    output: [[f32; RING_SIZE]; 2],
    window_sum: [f32; RING_SIZE], // running Σ of grain windows, for amplitude normalisation
    next_synth: f64,
    ratio: f64,
}

impl PsolaVoice {
    fn reset(&mut self) {
        for channel in self.output.iter_mut() {channel.fill(0.0);}
        self.window_sum.fill(0.0);
        self.next_synth = MAX_PERIOD as f64;
    }

    #[inline]
    fn read_and_clear(&mut self, read_slot: usize, floor: f32) -> (f32, f32) {
        let sum = self.window_sum[read_slot];
        let denom = sum.max(floor);
        let gain = if denom > 1.0e-6 {1.0 / denom} else {0.0};
        let left = self.output[0][read_slot] * gain;
        let right = self.output[1][read_slot] * gain;
        self.output[0][read_slot] = 0.0;
        self.output[1][read_slot] = 0.0;
        self.window_sum[read_slot] = 0.0;
        (left, right)
    }
}

pub struct Psola {
    input: [[f32; RING_SIZE]; 2],
    lead: PsolaVoice,
    harmony: PsolaVoice,
    window_cache: [f32; WINDOW_CACHE], // the grain window for `window_half`, rebuilt only when the period or formant changes
    window_half: i64,
    marks: [i64; MARKS],
    mark_head: usize,
    mark_count: usize,
    write_pos: i64,
    next_analysis: f64,
    period: f64,
    formant_ratio: f64,
    harmony_mix: f32,
    harmony_active: bool,
}

impl Psola {
    /// Initialise in place (the state is a ~130KB engine-allocated block; a by-value constructor would put
    /// it on the device's small stack).
    pub fn prepare(&mut self, sample_rate: f32) {
        self.period = sample_rate as f64 / 220.0;
        self.lead.ratio = 1.0;
        self.harmony.ratio = 2.0;
        self.formant_ratio = 1.0;
        self.harmony_mix = 0.0;
        self.reset();
    }

    pub fn set_period(&mut self, period_samples: f32) {
        self.period = math::clamp(period_samples as f64, MIN_PERIOD, MAX_PERIOD as f64);
    }

    pub fn set_ratio_semitones(&mut self, semitones: f32) {
        self.lead.ratio = math::clamp(libm::exp2(semitones as f64 / 12.0), MIN_RATIO, MAX_RATIO);
    }

    pub fn set_formant_semitones(&mut self, semitones: f32) {
        self.formant_ratio = math::clamp(libm::exp2(semitones as f64 / 12.0), MIN_FORMANT_RATIO, MAX_FORMANT_RATIO);
    }

    pub fn set_harmony_mix(&mut self, mix: f32) {
        self.harmony_mix = math::clamp(mix, 0.0, 1.0);
    }

    pub fn set_harmony_ratio_semitones(&mut self, semitones: f32) {
        self.harmony.ratio = math::clamp(libm::exp2(semitones as f64 / 12.0), MIN_HARMONY_RATIO, MAX_HARMONY_RATIO);
    }

    pub fn reset(&mut self) {
        for channel in self.input.iter_mut() {channel.fill(0.0);}
        self.lead.reset();
        self.harmony.reset();
        self.window_half = 0;
        self.marks.fill(0);
        self.mark_head = 0;
        self.mark_count = 0;
        self.write_pos = 0;
        self.next_analysis = MAX_PERIOD as f64;
        self.harmony_active = false;
    }

    pub fn process(&mut self,
                   in_left: &[f32], in_right: &[f32],
                   out_left: &mut [f32], out_right: &mut [f32],
                   from: usize, to: usize) {
        let harmony_on = self.harmony_mix > HARMONY_OFF_EPSILON;
        if self.harmony_active && !harmony_on {
            self.harmony.reset();
        }
        self.harmony_active = harmony_on;
        let (lead_gain, harmony_gain) = if harmony_on {
            let angle = self.harmony_mix * core::f32::consts::FRAC_PI_2;
            (libm::cosf(angle), libm::sinf(angle))
        } else {
            (1.0, 0.0)
        };
        let half_out = self.ensure_window();
        let lead_synth_period = self.period / self.lead.ratio;
        let harmony_synth_period = self.period / self.harmony.ratio;
        // Guard tail normalisation only when positive formant shrinks grains below one period.
        let floor = if self.formant_ratio > 1.0 {1.0 - (1.0 / self.formant_ratio) as f32} else {0.0};
        for index in from..to {
            let write_slot = (self.write_pos & RING_MASK) as usize;
            self.input[0][write_slot] = in_left[index];
            self.input[1][write_slot] = in_right[index];
            self.write_pos += 1;
            // Place analysis marks — PITCH-SYNCHRONOUS: advance one period from the PREVIOUS mark, then
            // refine the position by cross-correlation with the previous grain so successive marks sit at
            // the SAME phase of the waveform every period. (The old "loudest sample" anchoring drifted in
            // phase on real vocals → the warble; correlation keeps grains in phase and self-corrects the
            // period estimate.)
            let corr_len = libm::round(self.period) as i64;
            let search = (self.period * 0.25) as i64;
            while self.next_analysis + (corr_len + search) as f64 <= self.write_pos as f64 {
                let expected = libm::round(self.next_analysis) as i64;
                let mark = if self.mark_count > 0 {
                    let prev = self.marks[(self.mark_head + MARKS - 1) % MARKS];
                    self.refine_by_correlation(prev, expected, corr_len, search)
                } else {
                    expected
                };
                self.marks[self.mark_head] = mark;
                self.mark_head = (self.mark_head + 1) % MARKS;
                if self.mark_count < MARKS {self.mark_count += 1;}
                self.next_analysis = mark as f64 + self.period;
            }
            // Place synthesis grains up to where their full extent is available.
            let synth_limit = (self.write_pos - MAX_PERIOD) as f64;
            while self.lead.next_synth <= synth_limit {
                let center = libm::round(self.lead.next_synth) as i64;
                let analysis = self.nearest_mark(center);
                Self::overlap_add(&self.input, &self.window_cache, half_out, self.formant_ratio, analysis, center, &mut self.lead);
                self.lead.next_synth += lead_synth_period;
            }
            if harmony_on {
                while self.harmony.next_synth <= synth_limit {
                    let center = libm::round(self.harmony.next_synth) as i64;
                    let analysis = self.nearest_mark(center);
                    Self::overlap_add(&self.input, &self.window_cache, half_out, self.formant_ratio, analysis, center, &mut self.harmony);
                    self.harmony.next_synth += harmony_synth_period;
                }
            } else {
                self.harmony.next_synth = self.lead.next_synth;
            }
            // Read (and clear) the finalised output `LATENCY` samples behind the input.
            let read_pos = self.write_pos - LATENCY;
            if read_pos >= 0 {
                let read_slot = (read_pos & RING_MASK) as usize;
                let (l0, r0) = self.lead.read_and_clear(read_slot, floor);
                if harmony_on {
                    let (l1, r1) = self.harmony.read_and_clear(read_slot, floor);
                    out_left[index] = l0 * lead_gain + l1 * harmony_gain;
                    out_right[index] = r0 * lead_gain + r1 * harmony_gain;
                } else {
                    out_left[index] = l0;
                    out_right[index] = r0;
                }
            } else {
                out_left[index] = 0.0;
                out_right[index] = 0.0;
            }
        }
    }

    #[inline]
    fn sample_linear(ring: &[f32; RING_SIZE], pos: f64) -> f32 {
        let i = libm::floor(pos) as i64;
        let t = (pos - i as f64) as f32;
        let y0 = ring[(i & RING_MASK) as usize];
        let y1 = ring[((i + 1) & RING_MASK) as usize];
        y0 + (y1 - y0) * t
    }

    fn ensure_window(&mut self) -> i64 {
        let half = math::clamp(libm::round(self.period / self.formant_ratio) as i64, 4, MAX_PERIOD);
        if self.window_half != half {
            for offset in -half..=half {
                let window = 0.5 + 0.5 * libm::cos(core::f64::consts::PI * offset as f64 / half as f64);
                self.window_cache[(offset + half) as usize] = window as f32;
            }
            self.window_half = half;
        }
        half
    }

    /// Refine a mark near `expected` (within ±search) to the lag whose `corr_len`-long segment best
    /// matches the previous grain in waveform SHAPE (correlation normalised by the candidate's energy).
    /// This locks successive marks to the same phase of the pitch period and self-corrects the period
    /// estimate, which is what keeps the overlap-add clean.
    fn refine_by_correlation(&self, prev: i64, expected: i64, corr_len: i64, search: i64) -> i64 {
        let mut best = expected;
        let mut best_score = f64::NEG_INFINITY;
        for lag in -search..=search {
            let cand = expected + lag;
            if cand < 0 {continue;}
            let mut dot = 0.0f64;
            let mut energy = 0.0f64;
            for k in 0..corr_len {
                let reference = self.input[0][((prev + k) & RING_MASK) as usize] as f64;
                let candidate = self.input[0][((cand + k) & RING_MASK) as usize] as f64;
                dot += reference * candidate;
                energy += candidate * candidate;
            }
            let score = if energy > 1.0e-9 {dot / libm::sqrt(energy)} else {0.0};
            if score > best_score {
                best_score = score;
                best = cand;
            }
        }
        best
    }

    fn nearest_mark(&self, center: i64) -> i64 {
        let mut best = center;
        let mut best_distance = i64::MAX;
        for index in 0..self.mark_count {
            let mark = self.marks[index];
            let distance = (mark - center).abs();
            if distance < best_distance {
                best_distance = distance;
                best = mark;
            }
        }
        best
    }

    /// Overlap-add a Hann-windowed grain centred on `analysis` into `voice` at `center`, accumulating
    /// the window into `window_sum` for later normalisation. At unity formant ratio this takes the exact
    /// integer-indexed path; otherwise each grain is resampled at `formant_ratio` inside the window.
    fn overlap_add(input: &[[f32; RING_SIZE]; 2], window_cache: &[f32; WINDOW_CACHE],
                   half: i64, formant_ratio: f64, analysis: i64, center: i64, voice: &mut PsolaVoice) {
        if libm::fabs(formant_ratio - 1.0) <= FORMANT_UNITY_EPSILON {
            for offset in -half..=half {
                let window = window_cache[(offset + half) as usize];
                let source = ((analysis + offset) & RING_MASK) as usize;
                let target = ((center + offset) & RING_MASK) as usize;
                voice.output[0][target] += input[0][source] * window;
                voice.output[1][target] += input[1][source] * window;
                voice.window_sum[target] += window;
            }
        } else {
            let base = analysis as f64;
            for offset in -half..=half {
                let window = window_cache[(offset + half) as usize];
                let source_pos = base + offset as f64 * formant_ratio;
                let target = ((center + offset) & RING_MASK) as usize;
                voice.output[0][target] += Self::sample_linear(&input[0], source_pos) * window;
                voice.output[1][target] += Self::sample_linear(&input[1], source_pos) * window;
                voice.window_sum[target] += window;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    extern crate alloc;
    use super::*;
    use math::PI;
    use alloc::boxed::Box;
    use alloc::vec;

    fn make(sample_rate: f32) -> Box<Psola> {
        let mut psola: Box<Psola> = unsafe { Box::new(core::mem::zeroed()) };
        psola.prepare(sample_rate);
        psola
    }

    // Zero-crossing frequency estimate on a steady tone.
    fn frequency(samples: &[f32], sample_rate: f32) -> f32 {
        let mut crossings = vec![];
        for index in 1..samples.len() {
            if samples[index - 1] <= 0.0 && samples[index] > 0.0 {crossings.push(index);}
        }
        assert!(crossings.len() > 8, "not enough crossings ({})", crossings.len());
        let spans: f32 = crossings.windows(2).map(|pair| (pair[1] - pair[0]) as f32).sum();
        let period = spans / (crossings.len() - 1) as f32;
        sample_rate / period
    }

    // A harmonic-rich (sawtooth-ish) tone — like real audio, and unlike a pure sine it does not
    // self-cancel under large PSOLA upshifts.
    fn rich(frequency_hz: f32, sample_rate: f32, frames: usize) -> alloc::vec::Vec<f32> {
        let mut phase = 0.0f32;
        (0..frames).map(|_| {
            phase += 2.0 * PI * frequency_hz / sample_rate;
            let mut sample = 0.0f32;
            for harmonic in 1..=6 {
                sample += libm::sinf(harmonic as f32 * phase) / harmonic as f32;
            }
            sample * 0.3
        }).collect()
    }

    fn run_input(psola: &mut Psola, input: &[f32]) -> alloc::vec::Vec<f32> {
        let frames = input.len();
        let (mut left, mut right) = (vec![0.0f32; frames], vec![0.0f32; frames]);
        let mut offset = 0usize;
        while offset < frames {
            let end = core::cmp::min(offset + 128, frames);
            psola.process(input, input, &mut left, &mut right, offset, end);
            offset = end;
        }
        left
    }

    fn run(psola: &mut Psola, frequency_hz: f32, sample_rate: f32, frames: usize) -> alloc::vec::Vec<f32> {
        let input: alloc::vec::Vec<f32> =
            (0..frames).map(|index| 0.5 * libm::sinf(2.0 * PI * frequency_hz * index as f32 / sample_rate)).collect();
        run_input(psola, &input)
    }

    #[test]
    fn octave_up_doubles_the_frequency_without_doppler() {
        let sample_rate = 48_000.0;
        let mut psola = make(sample_rate);
        psola.set_period(sample_rate / 220.0);
        psola.set_ratio_semitones(12.0);
        let input = rich(220.0, sample_rate, 48_000);
        let out = run_input(&mut psola, &input);
        let measured = frequency(&out[24_000..], sample_rate);
        assert!((measured - 440.0).abs() < 12.0, "expected ~440Hz steady, measured {measured}");
    }

    #[test]
    fn fifth_up_raises_by_the_right_ratio() {
        let sample_rate = 48_000.0;
        let mut psola = make(sample_rate);
        psola.set_period(sample_rate / 330.0);
        psola.set_ratio_semitones(7.0); // +7 st => x1.4983
        let out = run(&mut psola, 330.0, sample_rate, 48_000);
        let measured = frequency(&out[24_000..], sample_rate);
        let expected = 330.0 * libm::powf(2.0, 7.0 / 12.0);
        assert!((measured - expected).abs() < 15.0, "expected ~{expected}Hz, measured {measured}");
    }

    #[test]
    fn unity_ratio_preserves_the_pitch() {
        let sample_rate = 48_000.0;
        let mut psola = make(sample_rate);
        psola.set_period(sample_rate / 220.0);
        psola.set_ratio_semitones(0.0);
        let out = run(&mut psola, 220.0, sample_rate, 24_000);
        let measured = frequency(&out[12_000..], sample_rate);
        assert!((measured - 220.0).abs() < 6.0, "ratio 1 must keep 220Hz, measured {measured}");
    }

    #[test]
    fn output_stays_finite_and_bounded() {
        let sample_rate = 44_100.0;
        let mut psola = make(sample_rate);
        psola.set_period(sample_rate / 200.0);
        psola.set_ratio_semitones(-5.0);
        let out = run(&mut psola, 200.0, sample_rate, 22_050);
        for sample in &out {
            assert!(sample.is_finite() && sample.abs() < 2.0, "sample out of range: {sample}");
        }
    }

    fn goertzel(samples: &[f32], sample_rate: f32, hz: f64) -> f64 {
        let coeff = 2.0 * libm::cos(core::f64::consts::TAU * hz / sample_rate as f64);
        let (mut s1, mut s2) = (0.0f64, 0.0f64);
        for &sample in samples {
            let next = sample as f64 + coeff * s1 - s2;
            s2 = s1;
            s1 = next;
        }
        libm::sqrt((s1 * s1 + s2 * s2 - coeff * s1 * s2).max(0.0)) / samples.len() as f64
    }

    // Synthetic vowel: 160 Hz glottal pulse train shaped by a formant peak around 960 Hz (harmonic 6).
    fn vowel(f0_hz: f64, formant_hz: f64, sample_rate: f32, frames: usize) -> alloc::vec::Vec<f32> {
        let bw = 220.0;
        (0..frames).map(|index| {
            let t = index as f64 / sample_rate as f64;
            let mut sum = 0.0;
            for harmonic in 1..=20 {
                let freq = f0_hz * harmonic as f64;
                let diff = (freq - formant_hz) / bw;
                let env = 1.0 / (1.0 + diff * diff);
                sum += env * libm::sin(core::f64::consts::TAU * freq * t);
            }
            (sum * 0.25) as f32
        }).collect()
    }

    fn harmonic_centroid(samples: &[f32], sample_rate: f32, f0_hz: f64) -> f64 {
        let mut weighted = 0.0;
        let mut total = 0.0;
        for harmonic in 1..=24 {
            let freq = f0_hz * harmonic as f64;
            let amp = goertzel(samples, sample_rate, freq);
            weighted += freq * amp;
            total += amp;
        }
        weighted / total.max(1.0e-12)
    }

    #[test]
    fn formant_shifts_spectral_centroid_without_changing_pitch() {
        let sample_rate = 48_000.0;
        let f0 = 160.0;
        let input = vowel(f0, 960.0, sample_rate, 36_000);
        let run_formant = |formant_st: f32| -> (f64, f64) {
            let mut psola = make(sample_rate);
            psola.set_period(sample_rate / f0 as f32);
            psola.set_ratio_semitones(0.0);
            psola.set_formant_semitones(formant_st);
            let out = run_input(&mut psola, &input);
            for sample in &out {
                assert!(sample.is_finite() && sample.abs() < 2.0, "sample out of range at {formant_st}st: {sample}");
            }
            let steady = &out[18_000..];
            let centroid = harmonic_centroid(steady, sample_rate, f0);
            let fundamental = goertzel(steady, sample_rate, f0);
            (centroid, fundamental)
        };
        let (low_c, low_f0) = run_formant(-7.0);
        let (mid_c, mid_f0) = run_formant(0.0);
        let (high_c, high_f0) = run_formant(7.0);
        assert!(low_c < mid_c - 150.0, "negative formant must lower centroid (low {low_c:.0} vs mid {mid_c:.0})");
        assert!(high_c > mid_c + 200.0, "positive formant must raise centroid (high {high_c:.0} vs mid {mid_c:.0})");
        assert!(low_f0 > 0.005 && mid_f0 > 0.005 && high_f0 > 0.005, "fundamental at {f0}Hz must remain intact");
    }

    #[test]
    fn harmony_voice_blends_target_interval_with_lead() {
        let sample_rate = 48_000.0;
        let input = rich(220.0, sample_rate, 48_000);
        let mut dry = make(sample_rate);
        dry.set_period(sample_rate / 220.0);
        dry.set_ratio_semitones(0.0);
        dry.set_harmony_mix(0.0);
        let dry_out = run_input(&mut dry, &input);

        let mut duet = make(sample_rate);
        duet.set_period(sample_rate / 220.0);
        duet.set_ratio_semitones(0.0);
        duet.set_harmony_mix(0.5);
        duet.set_harmony_ratio_semitones(7.0); // +7 st = fifth (~329.6 Hz)
        let duet_out = run_input(&mut duet, &input);

        let fifth_hz = 220.0 * libm::pow(2.0, 7.0 / 12.0);
        let dry_fifth = goertzel(&dry_out[24_000..], sample_rate, fifth_hz);
        let duet_lead = goertzel(&duet_out[24_000..], sample_rate, 220.0);
        let duet_fifth = goertzel(&duet_out[24_000..], sample_rate, fifth_hz);
        assert!(duet_lead > 0.05, "lead voice must remain present (got {duet_lead:.4})");
        assert!(duet_fifth > dry_fifth * 5.0 + 0.03,
            "harmony voice must emit the fifth (duet {duet_fifth:.4} vs dry {dry_fifth:.4})");
        // Toggling harmony off and back on resets the harmony ring cleanly.
        duet.set_harmony_mix(0.0);
        let toggled_off = run_input(&mut duet, &input[..2048]);
        duet.set_harmony_mix(0.5);
        let toggled_on = run_input(&mut duet, &input[..2048]);
        assert!(toggled_off.iter().chain(toggled_on.iter()).all(|s| s.is_finite() && s.abs() < 2.0));
    }
}
