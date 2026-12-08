//! A fixed-size delay line with a linearly interpolated read and in-place taps for the register vent.

pub const LINE: usize = 4096;
const MASK: usize = LINE - 1;

pub struct Line {
    data: [f32; LINE],
    write: usize
}

impl Line {
    pub fn clear(&mut self) {
        self.data.fill(0.0);
        self.write = 0;
    }

    #[inline]
    pub fn push(&mut self, value: f32) {
        self.data[self.write] = value;
        self.write = (self.write + 1) & MASK;
    }

    // `delay` samples after its push a value is read back, 1.0 is the newest sample
    #[inline]
    pub fn read(&self, delay: f32) -> f32 {
        let delay = delay.clamp(1.0, (LINE - 2) as f32);
        let whole = delay as usize;
        let frac = delay - whole as f32;
        let a = self.data[(self.write + LINE - whole) & MASK];
        let b = self.data[(self.write + LINE - whole - 1) & MASK];
        a + (b - a) * frac
    }

    #[inline]
    pub fn tap(&mut self, delay: usize) -> &mut f32 {
        let delay = delay.clamp(1, LINE - 2);
        &mut self.data[(self.write + LINE - delay) & MASK]
    }
}
