# All WebCLAP plugins as odPlugs

Starts when the community has launched. The WebCLAPs move to the Community as they are (@opendaw, 2026-12-29), so a port is
a later version of what is there, not a condition for it. Until then nothing is built, coopiano keeps its pause when it is created.

## Whose ports
Only the WebCLAPs we ported ourselves become odPlugs. For those that others ported we make no odPlug and upload none to the
Community (founder, 2026-12-29): Spectral Stretch (Kanaris), Polarity SC Dark (Igor Polynets), OXO Synth 2 (Björn Þór
Jónsson). They are not gone after the update: the first two stay listed in the studio as WebCLAPs. OXO Synth 2 was never in
the studio's library, it stays on webclap.opendaw.studio.

## Goal
1. Every plugin we ported to WebCLAP ourselves (open-webclap and the commons) exists as an odPlug and is shared on the community.
2. Adding one while music plays causes no dropout. Measured today: coopiano stops the audio for 407 ms, Odin2 for 208 ms.
3. Old projects sound the same. WebCLAP hosting stays in the studio, a project keeps its WebCLAP until the user switches.

## What the format change does not solve by itself
1. An odPlug also starts on the audio thread. Heavy preparation has to move into the plugin's own worker, which odPlugs have and WebCLAPs do not.
2. The plugin kit builds Rust. Almost all ports are C++, so we need a C++ build without system calls and with its own memory handling.
3. An odPlug is linked into the engine: at most 16 MB fixed data and 256 KB stack, and a crash hits the engine, not just the plugin.
4. The JUCE plugins draw their own window. An odPlug editor is written with our controls, so each of them needs a new editor.

## Measured 2026-12-29: who holds up the audio thread
All 34 plugins of the move, their `module.wasm` alone in Node on an M-series Mac, 48 kHz, blocks of 128 (2.7 ms). A lightly loaded
AudioWorklet can be several times slower (coopiano: 1.2 ms per block in Chrome, 0.16 ms in Node). Once running, no plugin came
near the limit: the slowest block of 1500 took 0.3 ms, and no parameter change made one wait. What is left is the start and loading a state.

| Plugin | Start | Loading a state | Licence, base | What a worker would do |
|---|---|---|---|---|
| Odin2 | 203 ms | 208 ms, every patch | AGPL, JUCE | the drawn wavetables (`createSpecdrawTable`), today on each load |
| OB-Xf | 145 ms | 1 ms | AGPL, JUCE | nearly all is static initialisation, its cause is not looked into |
| Surge XT | 41 ms | 9 ms, some factory patches 44 ms | AGPL, JUCE | read patches and wavetables |
| Six Sines | 33 ms | 10 ms | AGPL, JUCE | not looked into |
| Spectral Stretch | 25 ms | 1 ms | AGPL, JUCE | skipped, ported by Kanaris |
| ProTracker | 18 ms | 18 ms | MIT | not looked into |
| Helm | 18 ms | under 1 ms | GPL, no JUCE | the wavetables |
| OpenSpatialDelay, ZL Spectrum Equalizer | 11 ms | 2 to 4 ms | AGPL, JUCE | OpenSpatialDelay: reading HRTF sets, not measured |
| the others | under 10 ms | under 2 ms | | nothing worth a port |

Polarity SC Dark is fast (5 ms) but lost a function: the automatic Match Curve runs on a background thread in the original and is
missing in the WebCLAP. A worker brings it back. It is Rust, GPL and has no JUCE, so it is also the easiest port.

Order by gain for the work: SC Dark, then ProTracker, Xenon and Radar (own code; Xenon and Radar gain the studio's samples more than
a worker), Helm. Odin2 gains most but needs a new editor: first try to spread the drawn wavetables over blocks in the WebCLAP.
OB-Xf, Six Sines and Surge XT stay WebCLAPs until that is tried.

## Phase 0: the list
1. One line per plugin: language, JUCE or not, licence, size, start-up time, samples, window, who made it.
2. Check for each licence (GPL, AGPL, MIT) whether the plugin may be linked into the engine.
3. Sort into: port, rewrite in Rust, already covered by a stock device, stays WebCLAP. You decide on the list.

## Phase 1: prove it with coopiano (MIT, no JUCE)
1. C++ build and template in the plugin kit. Strings and soundboard are computed in the worker, the piano is silent until they arrive.
2. Done when: same sound as the WebCLAP in a test render, no audio block over 2.7 ms while it is added, the load while playing is not higher.
3. If the C++ build does not work out, we stop here and decide between Rust rewrites and starting WebCLAPs in a background worker.

## Phase 2: switching old projects
1. A button on the WebCLAP device, "Switch to the odPlug", takes over sound, automation, modulation and MIDI mappings in one undo step.
2. It needs a reader for each plugin's saved state. Tested with saved projects before and after.

## Phase 3: the plugins without JUCE
1. Small ones first (WetChorus, Note Lab, Hive, Signalsmith Basics, Pearls, Glitchfest, Xenon), then Helm, OpenRB-338, Prism, SC Dark.
2. One plugin per change: sound test, start-up test, editor by our design rules, manual, upload to the community with credit to its author.

## Phase 4: the JUCE plugins
1. Effects first (ZL Audio, oXygen, TapElectric, OpenSpatialDelay), then OB-Xf, RipplerX, Six Sines, Odin2, Surge XT last.
2. Before each one: is the new editor worth it, or does the plugin stay a WebCLAP? Surge XT and Odin2 are the largest.

## Phase 5: finish
1. The device browser shows the odPlug instead of the WebCLAP where both exist. The published WebCLAP files stay online forever.
2. The plugin docs and the AI skill describe C++ plugins too.

## Questions for you
1. Should a plugin whose editor is too large to rebuild stay a WebCLAP? I recommend yes.
2. Plugins by other people: do we ask the authors before we publish an odPlug of theirs? I recommend yes.
