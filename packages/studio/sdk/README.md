# openDAW SDK

`npm install @opendaw/studio-sdk`

* `@opendaw/lib-std`
* `@opendaw/lib-dom`
* `@opendaw/lib-jsx`
* `@opendaw/lib-box`
* `@opendaw/lib-dsp`
* `@opendaw/lib-xml`
* `@opendaw/lib-midi`
* `@opendaw/lib-runtime`
* `@opendaw/lib-fusion`
* `@opendaw/lib-dawproject`
* `@opendaw/studio-enums`
* `@opendaw/studio-boxes`
* `@opendaw/studio-adapters`
* `@opendaw/studio-core`
* `@opendaw/studio-core-wasm`

## WASM engine

`@opendaw/studio-core-wasm` ships the Rust audio engine as prebuilt artifacts: the realtime worklet module
(`dist/wasm-processor.js`), the offline render worker (`dist/wasm-offline-worker.js`) and the binaries
(`dist/wasm/engine.wasm`, `dist/wasm/plugins/*.wasm`). Serve the package's `dist/` from your host (the page
must be cross-origin isolated — COOP/COEP — for the SharedArrayBuffer the engine memory needs) and install
it before booting:

```ts
import {WasmEngine} from "@opendaw/studio-core-wasm"

WasmEngine.install({
    processorUrl: "/opendaw-wasm/wasm-processor.js",
    offlineWorkerUrl: "/opendaw-wasm/wasm-offline-worker.js",
    wasmUrl: "/opendaw-wasm"
})
if (WasmEngine.isEnabled() && !await WasmEngine.ensureReady(audioContext)) {
    console.warn("WASM engine unavailable — TypeScript engine active")
}
```

With a bundler that resolves package assets (e.g. vite), the two module URLs can come straight from the
package: `import wasmProcessorUrl from "@opendaw/studio-core-wasm/wasm-processor.js?url"`. The engine is
enabled by default; `WasmEngine.setEnabled(false)` persists an opt-out to the TypeScript engine. Offline
renders (mixdown, stems, freeze) follow automatically via `OfflineEngineRenderer`.

## Latency calibration

A recorded audio take is shifted by the time the sound needs from the engine to the speakers and back into the
input. Browsers report only the output part, often wrongly (Bluetooth), and never the input part. A measurement
replaces both with the real round trip of the user's setup.

The measurement plays three short noise bursts and listens for them on the track's input, so the input must hear
the output while it runs: laptop speakers and the built-in microphone work as they are, headphones must be held to
the microphone, an interface needs a cable from an output to the input. The transport must be stopped.

```ts
import {CaptureAudio, RoundTrip} from "@opendaw/studio-core"

// the capture of an audio track, keyed by its audio unit
const capture: CaptureAudio = project.captureDevices.audio(audioUnitBox.address.uuid).unwrap()

// arms the input, plays the bursts and stores the result when it is steady
const result: RoundTrip.Result = await capture.measureRoundTrip()
switch (result.verdict) {
    case "ok": // result.seconds is the round trip, every later take of these devices uses it
        break
    case "unsteady": // the bursts disagreed by result.spreadSeconds, nothing was stored
        break
    case "no-signal": // the input did not hear the output, nothing was stored
        break
}

// the stored round trip of the output and input device in use
capture.roundTrip.ifSome(({seconds, measuredAt}) => console.log(`${seconds * 1000} ms`))

// measure without storing, then keep the result only if your app accepts it (refused when not "ok")
const checked = await capture.measureRoundTrip({store: false})
if (checked.verdict === "ok" && checked.seconds < 0.5) {capture.storeRoundTrip(checked)}

// drop it, takes fall back to the latency the browser reports
capture.forgetRoundTrip()

// a round trip was stored or dropped, for any devices
const subscription = capture.subscribeRoundTrip(() => updateLabel(capture.roundTrip))
```

1. A result belongs to this browser and to the pair of output and input device at the current sample rate. It is
   kept in `localStorage`, not in the project. Measure again after a device or sample rate change.
2. `measureRoundTrip()` rejects while the transport plays or records.
3. A track's own input latency (`CaptureAudioBox.inputLatency`) takes priority over a measurement. Leave it on
   inherit to use the measurement.
4. MIDI recording is not affected.
5. One measurement runs at a time. A second call on the same capture gets the running measurement, a call on
   another capture rejects until it is done.
6. A silent input, such as a disabled track, gives "no-signal" and stores nothing.
7. A refused input (microphone permission denied) disarms the capture, reports it through the `RuntimeNotifier` and
   rejects with `Errors.AbortError`.

The end-user explanation is the manual page
[Latency Calibration](https://opendaw.studio/manuals/latency-calibration).

## Notifications

The SDK asks the user and reports through `RuntimeNotifier` from `@opendaw/lib-std`: a recording that could not be
stored, a refused microphone, a failed cloud upload. Install your own once at startup to show them:

```ts
import {RuntimeNotifier} from "@opendaw/lib-std"

RuntimeNotifier.install({
    info: ({headline, message}) => showMessage(headline, message), // resolves when the user closed it
    approve: ({headline, message, approveText, cancelText}) => askUser(headline, message), // resolves true or false
    progress: ({headline}) => showProgress(headline), // returns {message, terminate}
    notify: ({message}) => showToast(message)
})
```

Without one nobody is asked: `approve` answers yes, `info` and `notify` do nothing, and an offer to retry (download
an unsaved recording, retry an upload) makes one attempt and then gives up. `RuntimeNotifier.installed` tells
whether a notifier is installed.

## License

[AGPL v3 (or later)](https://www.gnu.org/licenses/agpl-3.0.txt) © 2025 André Michelle