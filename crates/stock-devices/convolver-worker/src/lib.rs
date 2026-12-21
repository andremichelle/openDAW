//! The Convolver's worker: transforms an impulse response at full speed and writes it in the form the device takes
//! whole (`Convolver::export_ir`). Runs in a worker through lib-wasm-worker, never on the audio thread.

use dsp::convolution::ir_job::{FORMAT_F32, FORMAT_I16, HEADER_WORDS, VERSION};
use dsp::convolution::{Convolver, IR_FLOATS};

const BAD_INPUT: i32 = -1;
const TOO_SMALL: i32 = -3;

// the worker keeps one convolver, it is megabytes and built in place
fn convolver() -> &'static mut Convolver {
    static mut CONVOLVER: *mut Convolver = core::ptr::null_mut();
    unsafe {
        if CONVOLVER.is_null() {
            let layout = std::alloc::Layout::new::<Convolver>();
            CONVOLVER = std::alloc::alloc_zeroed(layout).cast::<Convolver>();
            if CONVOLVER.is_null() {std::alloc::handle_alloc_error(layout)}
        }
        &mut *CONVOLVER
    }
}

fn plane<T>(bytes: &[u8], frames: usize, index: usize) -> &[T] {
    let size = core::mem::size_of::<T>();
    let start = HEADER_WORDS * 4 + index * frames * size;
    unsafe { core::slice::from_raw_parts(bytes[start..start + frames * size].as_ptr().cast::<T>(), frames) }
}

/// Transforms the impulse response in `input` into `output`, returns the floats written or a negative error.
pub fn transform_into(input: &[u8], output: &mut [f32]) -> i32 {
    if input.len() < HEADER_WORDS * 4 || input.as_ptr().align_offset(4) != 0 {return BAD_INPUT;}
    let words = unsafe { core::slice::from_raw_parts(input.as_ptr().cast::<u32>(), HEADER_WORDS) };
    let [version, frames, channels, format, normalize, reverse, ratio, _] = [words[0], words[1], words[2], words[3],
        words[4], words[5], words[6], words[7]];
    let (frames, ratio) = (frames as usize, f32::from_bits(ratio));
    let size = match format {
        FORMAT_F32 => 4,
        FORMAT_I16 => 2,
        _ => return BAD_INPUT
    };
    let expected = frames.checked_mul(size).and_then(|bytes| bytes.checked_mul(channels as usize))
        .and_then(|bytes| bytes.checked_add(HEADER_WORDS * 4));
    if version != VERSION || !(1..=2).contains(&channels) || !(ratio > 0.0 && ratio.is_finite())
        || expected != Some(input.len()) {return BAD_INPUT;}
    if output.len() < IR_FLOATS {return TOO_SMALL;}
    let (stereo, right) = (channels == 2, if channels == 2 { 1 } else { 0 });
    let convolver = convolver();
    convolver.init();
    if format == FORMAT_F32 {
        convolver.load_now(plane::<f32>(input, frames, 0), plane::<f32>(input, frames, right), stereo, normalize != 0, reverse != 0, ratio);
    } else {
        convolver.load_now(plane::<i16>(input, frames, 0), plane::<i16>(input, frames, right), stereo, normalize != 0, reverse != 0, ratio);
    }
    convolver.export_ir(output) as i32
}

/// Returns an 8 byte aligned area of `length` bytes, the worker keeps and reuses it.
#[no_mangle]
pub extern "C" fn alloc(length: usize) -> *mut u8 {
    let mut buffer = Vec::<u64>::with_capacity(length.div_ceil(8).max(1));
    let pointer = buffer.as_mut_ptr().cast::<u8>();
    core::mem::forget(buffer);
    pointer
}

/// lib-wasm-worker call: the input as above, the output the device's staging, returns the bytes written.
#[no_mangle]
pub extern "C" fn transform(input: *const u8, length: usize, output: *mut u8, capacity: usize) -> i32 {
    let input = unsafe { core::slice::from_raw_parts(input, length) };
    let output = unsafe { core::slice::from_raw_parts_mut(output.cast::<f32>(), capacity / 4) };
    let written = transform_into(input, output);
    if written < 0 { written } else { written * 4 }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn refuses_a_header_whose_length_overflows() {
        let mut input = vec![0u32; HEADER_WORDS];
        input[0] = VERSION;
        input[1] = u32::MAX;
        input[2] = 2;
        input[3] = FORMAT_F32;
        input[6] = 1.0f32.to_bits();
        let bytes = unsafe { core::slice::from_raw_parts(input.as_ptr().cast::<u8>(), HEADER_WORDS * 4) };
        let mut output = vec![0.0f32; 1];
        assert_eq!(transform_into(bytes, &mut output), BAD_INPUT);
    }
}
