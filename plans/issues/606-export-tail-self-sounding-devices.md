# Exports end on time with devices that make sound on their own (#606)

**Goal:** a song export no longer runs 30 s past the end because a device hums, hisses, holds an offset or plays its own sequencer.
Measured on silent input: Neural Amp about -65 dB (constant offset), TapElectric -52 dB RMS. The silence limit is -72 dB.

## The rule
1. A device reports "I make sound without input". Devices that report nothing export exactly as today.
2. It only applies in exports with a tail, and only after the last region. Playback, loop and fixed-length exports never change.
3. An effect is idle when its audio input is below -72 dB, an instrument when it holds no notes and gets no new ones.
4. A flagged device fades out over 1 s once it was idle for 2 s and everything not fed by a flagged device was silent for 2 s.
5. Devices behind a flagged one, also on a shared bus, never block the fade. They are not faded and ring out in full.
6. Each flagged device waits for its own input, so a chain fades in order: TapElectric, then the reverb rings out, then Neural Amp.
7. If input returns, for example a late echo, the device fades in again.
8. The existing silence check ends the file. The 30 s limit stays for whatever never rings out.
9. A project without any region keeps today's behaviour, 30 s with a fade-out.

## Steps
1. **Failing tests first**, headless in `packages/studio/core-wasm/test`: Neural Amp, Cubed, reverb behind a flagged device, reverb on a shared bus, second flagged device behind that reverb, late echo, another track still ringing.
2. **Tests that must stay green:** project without regions, project without flagged devices (bit-identical), loop area export, stems.
3. **The flag:** a call in `crates/abi` modelled on `set_latency`, so a device can also change it while running. Stored per device in the engine.
4. **The fade:** in the engine, on the output of flagged effects and instruments. The offline worker tells the engine where the song ends.
5. **Callers:** mixdown, stems and the last marker section use `render`. The video export has its own loop and needs the same song end. Check that freeze and bounce stay unchanged.
6. **Set the flag** for Neural Amp and Cubed. Check the other stock devices and scripts for built-in sound sources.
7. **Checks:** type-check, tests of the touched packages, `test:rust`, then one Neural Amp and one Cubed export in the browser.
8. **Docs:** plugin manual in open-odplugs and the 1.2 changelog.

## Afterwards, in other repositories
1. ProTracker (odPlug): set the flag and rebuild.
2. TapElectric (WebCLAP): needs our own small extension, the standard tail report is 0 there. Then rebuild and replace the bundle.

## Known limits
1. A flagged device's own tail is cut if it rings longer than about 2 s after its input ends.
2. A built-in sequencer plays about 3 s past the last region.
