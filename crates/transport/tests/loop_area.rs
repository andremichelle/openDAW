//! Loop-area handling in the block loop: disabled = no wrap; enabled = the quantum splits at the
//! loop end into a partial block, then position jumps back to the loop start and keeps filling the
//! quantum; and on a wrap the bpm is re-evaluated at the loop start (the discontinuity).

use engine_env::block_flags::BlockFlags;
use transport::transport::{Block, Transport, RENDER_QUANTUM};
use value::event::EventCollection;
use value::value::{Interpolation, ValueEvent};

fn render(transport: &mut Transport, tempo: Option<&EventCollection<ValueEvent>>) -> Vec<Block> {
    let mut blocks = Vec::new();
    transport.render_quantum(tempo, &[], false, |block| blocks.push(*block));
    blocks
}

#[test]
fn loop_disabled_advances_through_the_whole_quantum() {
    let mut transport = Transport::new(48_000.0, 120.0);
    transport.set_loop_enabled(false);
    transport.set_loop_from(0.0);
    transport.set_loop_to(3.0);
    transport.play();
    let blocks = render(&mut transport, None);
    assert_eq!(blocks.len(), 1, "no loop -> one block for the whole quantum");
    assert_eq!((blocks[0].s0, blocks[0].s1), (0, RENDER_QUANTUM));
    // 128 samples @ 120 bpm / 48k = 5.12 pulses: the whole quantum renders as one block, straight
    // past the loop end at 3.0 (no wrap).
    assert_eq!(transport.position(), 5.12);
}

#[test]
fn loop_wraps_within_a_quantum() {
    // 120 bpm @ 48k: a quantum spans 5.12 pulses, so a loop end at 3.0 falls inside one quantum.
    let mut transport = Transport::new(48_000.0, 120.0);
    transport.set_loop_enabled(true);
    transport.set_loop_from(0.0);
    transport.set_loop_to(3.0);
    transport.play();
    let blocks = render(&mut transport, None);
    assert_eq!(blocks.len(), 2, "the quantum splits at the loop end, then resumes from the loop start");
    // first block: from the start up to the loop end
    assert_eq!(blocks[0].p0, 0.0);
    assert_eq!(blocks[0].p1, 3.0);
    assert_eq!(blocks[0].s0, 0);
    assert_eq!(blocks[0].s1, 75); // pulses_to_samples(3.0, 120, 48000)
    // second block: resumes at the loop start, contiguous sample offsets filling the rest
    assert_eq!(blocks[1].p0, 0.0);
    assert_eq!(blocks[1].s0, 75);
    assert_eq!(blocks[1].s1, RENDER_QUANTUM);
    assert!(transport.position() > 0.0 && transport.position() < 3.0, "ended wrapped inside the loop");
}

#[test]
fn the_block_resuming_after_a_loop_wrap_is_flagged_discontinuous() {
    // same wrap-within-a-quantum setup; capture the discontinuity flag per emitted block.
    let mut transport = Transport::new(48_000.0, 120.0);
    transport.set_loop_enabled(true);
    transport.set_loop_from(0.0);
    transport.set_loop_to(3.0);
    transport.play();
    let mut flags = Vec::new();
    transport.render_quantum(None, &[], false, |block| flags.push(block.discontinuous));
    assert_eq!(flags, vec![false, true], "pre-wrap block continuous, the block resuming at the loop start discontinuous");
}

#[test]
fn loop_reevaluates_tempo_at_the_loop_start() {
    // linear bpm map: 30 @ pulse 0 .. 300 @ pulse 100. Start at pulse 2.0 (bpm ~35.4), loop end 2.5,
    // loop start 0 (bpm 30) -> after the wrap the live bpm must drop to ~30, not stay at ~35.
    let mut tempo = EventCollection::new();
    tempo.add(ValueEvent::new(0.0, 0, 30.0, Interpolation::Linear));
    tempo.add(ValueEvent::new(100.0, 0, 300.0, Interpolation::Linear));
    let mut transport = Transport::new(48_000.0, 120.0);
    transport.seek(2.0);
    transport.set_loop_enabled(true);
    transport.set_loop_from(0.0);
    transport.set_loop_to(2.5);
    transport.play();
    let blocks = render(&mut transport, Some(&tempo));
    assert!(blocks.len() >= 2, "splits at the loop end");
    assert_eq!(blocks[0].p0, 2.0);
    assert_eq!(blocks[0].p1, 2.5);
    assert!(transport.bpm() < 31.0, "bpm re-evaluated at the loop start (~30), was ~35 before the wrap: {}", transport.bpm());
}

#[test]
fn loop_wraps_when_its_end_coincides_with_a_tempo_grid() {
    // Regression: loop_to (80) is an exact multiple of the 80-pulse tempo grid, and the bpm changes
    // there. The loop must win that tie — otherwise the tempo split advances the position exactly onto
    // loop_to and the wrap (p0 < loop_to) never fires, so playback escapes the loop.
    let mut tempo = EventCollection::new();
    tempo.add(ValueEvent::new(0.0, 0, 100.0, Interpolation::Linear));
    tempo.add(ValueEvent::new(160.0, 0, 200.0, Interpolation::Linear));
    let mut transport = Transport::new(8_000.0, 100.0);
    transport.set_loop_enabled(true);
    transport.set_loop_from(0.0);
    transport.set_loop_to(80.0); // 80 = exactly one tempo grid
    transport.play();
    for _ in 0..30 {
        transport.render_quantum(Some(&tempo), &[], false, |_| {});
        assert!(transport.position() < 80.0, "stayed inside the loop; position={}", transport.position());
    }
}

#[test]
fn loop_pause_stops_at_the_loop_end_instead_of_wrapping() {
    // TS `pauseOnLoopDisabled` (BlockRenderer's loop action `if (pauseOnLoopDisabled) timeInfo.pause()`):
    // reaching the loop end PAUSES the transport exactly at `loop_to`, keeping the position.
    let mut transport = Transport::new(8_000.0, 120.0);
    transport.set_loop_enabled(true);
    transport.set_loop_pause(true);
    transport.set_loop_from(0.0);
    transport.set_loop_to(40.0);
    transport.play();
    let mut last_s1 = 0;
    for _ in 0..30 {
        if !transport.is_playing() {
            break;
        }
        transport.render_quantum(None, &[], false, |block| last_s1 = block.s1);
    }
    assert!(!transport.is_playing(), "the transport paused at the loop end");
    assert_eq!(transport.position(), 40.0, "the position is kept AT loop_to (pause, not stop)");
    assert!(last_s1 < 128, "the final quantum's playing blocks end mid-quantum at the loop end: {last_s1}");
    let tail = transport.render_paused_tail(128 - last_s1);
    assert_eq!(tail.s1, 128 - last_s1, "the caller renders the remainder as a free-running tail");
    assert!(tail.p1 > tail.p0, "the tail's pulse range advances (voices flush)");
}

// #533: renders `passes` loop passes and returns each pass's length in frames.
fn pass_lengths(sample_rate: f32, bpm: f32, loop_to: f64, passes: usize) -> Vec<usize> {
    let mut transport = Transport::new(sample_rate, bpm);
    transport.set_loop_enabled(true);
    transport.set_loop_from(0.0);
    transport.set_loop_to(loop_to);
    transport.play();
    let (mut lengths, mut frame, mut pass_start) = (Vec::new(), 0usize, 0usize);
    while lengths.len() < passes {
        for block in render(&mut transport, None) {
            if block.discontinuous && block.p0 == 0.0 && frame + block.s0 > 0 {
                lengths.push(frame + block.s0 - pass_start);
                pass_start = frame + block.s0;
            }
        }
        frame += RENDER_QUANTUM;
    }
    lengths
}

#[test]
fn whole_frame_loop_passes_keep_their_length() {
    // 4 s loops: 8768 pulses at 137 bpm, 7680 pulses at 120 bpm
    for (sample_rate, bpm, loop_to) in [(48_000.0, 137.0, 8768.0), (44_100.0, 120.0, 7680.0), (44_100.0, 137.0, 8768.0),
                                        (48_000.0, 120.0, 7680.0), (44_100.0, 120.0, 3840.0), (48_000.0, 137.0, 4384.0)] {
        let expected = (4.0 * loop_to / 7680.0 * 120.0 / bpm as f64 * sample_rate as f64).round() as usize;
        assert_eq!(pass_lengths(sample_rate, bpm, loop_to, 8), vec![expected; 8], "{sample_rate} Hz, {bpm} bpm, {loop_to} pulses");
    }
}

#[test]
fn fractional_frame_loop_passes_drop_the_fraction_every_pass() {
    // 1000 pulses at 120 bpm / 44.1k = 22968.75 frames: each pass restarts on the loop start, so every pass is 22968
    assert_eq!(pass_lengths(44_100.0, 120.0, 1000.0, 6), vec![22968; 6]);
}

#[test]
fn a_wrap_on_the_quantum_boundary_flags_the_next_quantum_discontinuous() {
    // 128 frames @ 120 bpm / 48k = 5.12 pulses: the loop end falls exactly on the first quantum's end
    let mut transport = Transport::new(48_000.0, 120.0);
    transport.set_loop_enabled(true);
    transport.set_loop_from(0.0);
    transport.set_loop_to(5.12);
    transport.play();
    let first = render(&mut transport, None);
    assert_eq!(first.len(), 1);
    assert!(!first[0].discontinuous);
    let second = render(&mut transport, None);
    assert_eq!(second[0].p0, 0.0, "resumes at the loop start");
    assert!(second[0].discontinuous, "the block resuming at the loop start is discontinuous");
}

fn jump_flags(blocks: &[Block]) -> Vec<(bool, bool)> {
    blocks.iter().map(|block| BlockFlags(block.event_flags())).map(|flags| (flags.discontinuous(), flags.has(BlockFlags::LOOP_WRAP))).collect()
}

#[test]
fn only_the_block_a_loop_wrap_starts_carries_the_wrap_flag() {
    let mut transport = Transport::new(48_000.0, 120.0);
    transport.set_loop_enabled(true);
    transport.set_loop_from(0.0);
    transport.set_loop_to(3.0);
    transport.play();
    assert_eq!(jump_flags(&render(&mut transport, None)), vec![(false, false), (true, true)]);
    transport.seek(1.0);
    assert_eq!(jump_flags(&render(&mut transport, None)), vec![(true, false), (true, true), (true, true)], "the seek block is no wrap, the wraps after it are");
}

#[test]
fn a_seek_less_than_a_frame_before_the_loop_end_lands_on_the_wrap_block_without_the_wrap_flag() {
    let mut transport = Transport::new(48_000.0, 120.0);
    transport.set_loop_enabled(true);
    transport.set_loop_from(0.0);
    transport.set_loop_to(3.0);
    transport.play();
    transport.seek(2.99);
    let blocks = render(&mut transport, None);
    assert_eq!(blocks[0].p0, 0.0, "no block before the wrap");
    assert_eq!(jump_flags(&blocks), vec![(true, false), (true, true)], "the next wrap in the quantum is a wrap only");
}

#[test]
fn a_wrap_on_the_quantum_boundary_carries_the_wrap_flag_unless_a_seek_follows() {
    let next_flags = |seek: Option<f64>| {
        let mut transport = Transport::new(48_000.0, 120.0);
        transport.set_loop_enabled(true);
        transport.set_loop_from(0.0);
        transport.set_loop_to(5.12);
        transport.play();
        assert_eq!(jump_flags(&render(&mut transport, None)), vec![(false, false)]);
        if let Some(position) = seek {
            transport.seek(position);
        }
        jump_flags(&render(&mut transport, None))[0]
    };
    assert_eq!(next_flags(None), (true, true));
    assert_eq!(next_flags(Some(1.0)), (true, false));
}
