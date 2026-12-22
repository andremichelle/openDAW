# All WebCLAP plugins as odPlugs

Starts when the community has launched. Until then nothing is built, coopiano keeps its pause when it is created.

## Goal
1. Every plugin we ported to WebCLAP (open-webclap and the commons) exists as an odPlug and is shared on the community.
2. Adding one while music plays causes no dropout. Measured today: coopiano stops the audio for 407 ms, Odin2 for 208 ms.
3. Old projects sound the same. WebCLAP hosting stays in the studio, a project keeps its WebCLAP until the user switches.

## What the format change does not solve by itself
1. An odPlug also starts on the audio thread. Heavy preparation has to move into the plugin's own worker, which odPlugs have and WebCLAPs do not.
2. The plugin kit builds Rust. Almost all ports are C++, so we need a C++ build without system calls and with its own memory handling.
3. An odPlug is linked into the engine: at most 16 MB fixed data and 256 KB stack, and a crash hits the engine, not just the plugin.
4. The JUCE plugins draw their own window. An odPlug editor is written with our controls, so each of them needs a new editor.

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
