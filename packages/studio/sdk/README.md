# openDAW SDK

`npm install @opendaw/studio-sdk`

Coming from 0.0.192 or earlier: since 0.1.0 the stock devices are plugins, [MIGRATION.md](./MIGRATION.md) lists what changed.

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
* `@opendaw/stock-plugins`

## Runtime files

The SDK runs code that cannot be bundled into your app: the worker of `@opendaw/studio-core`, the audio engine of
`@opendaw/studio-core-wasm` (a worklet, an offline worker and wasm binaries) and the stock devices of
`@opendaw/stock-plugins` (their DSP modules, editors, workers and `catalogue.json`) and the Neural Amp Modeler's
`nam.wasm`. Your app serves them under one
folder, `/opendaw` by default, and installs them with one call before it creates or loads a project:

```ts
import {SdkAssets} from "@opendaw/studio-sdk"

await SdkAssets.install() // or SdkAssets.install("/my/folder")
```

The page must be cross-origin isolated (`Cross-Origin-Opener-Policy: same-origin`,
`Cross-Origin-Embedder-Policy: require-corp`), the engine needs a SharedArrayBuffer.

Your build tool puts the files in place, always from the installed SDK version:

* **Vite**: `import {openDAW} from "@opendaw/studio-sdk/vite"`, add `openDAW()` to `plugins`. It serves the files and
  sets the headers in `vite` and `vite preview`, and writes them into the build.
* **webpack 5**: `import {OpenDAWWebpackPlugin} from "@opendaw/studio-sdk/webpack"`, add `new OpenDAWWebpackPlugin()`
  to `plugins`. It emits the files and sets the headers of `webpack serve`.
* **Next.js** (webpack and Turbopack): `import {withOpenDAW} from "@opendaw/studio-sdk/next"`, export
  `withOpenDAW(nextConfig)`. It copies the files into `public/opendaw` and adds the headers to every page.
* **Any other tool**: `npx opendaw-sdk copy <folder>` (for example `public/opendaw` or `dist/opendaw`) as a step before
  the build. It copies only when the SDK changed and never overwrites a folder it did not create.
  Parcel also needs `"@parcel/resolver-default": {"packageExports": true}` in `package.json`, and zod 4 aliased to a
  file that re-exports `node_modules/zod/v4/classic/external.js` as `z`.

Pass the same folder to the wrapper (`openDAW({base: "/my/folder"})`) and to `SdkAssets.install`. A worker of your own
that decodes projects installs the plugin catalogue too: send it `PluginCatalogue.json()` and call
`PluginCatalogue.install(JSON.parse(json))` there, and for plugins installed from a file `PluginCatalogue.addedJson()`
with `PluginCatalogue.installAdded(json)`. Add the copied folder (`public/opendaw`) to `.gitignore`.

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

## Dual-Licensing Model

openDAW is available **under two alternative license terms**:

| Option                    | When to choose it                                                                                                    | Obligations                                                                                                                                                                                                                                                       |
|---------------------------|----------------------------------------------------------------------------------------------------------------------|-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| **A. AGPL v3 (or later)** | You are happy for the entire work that includes openDAW to be released under AGPL-compatible open-source terms.      | – Must distribute complete corresponding source code under AGPL.<br>– Must keep copyright & licence notices.<br>– Applies both to distribution **and** to public use via network/SaaS (§13).<br>– May run openDAW privately in any software, open or closed (§0). |
| **B. Commercial Licence** | You wish to incorporate openDAW into **closed-source** or otherwise licence-incompatible software or SaaS offerings. | – Pay the agreed fee.<br>– No copyleft requirement for your own source code.<br>– Other terms as per the signed agreement.                                                                                                                                        |

> **How to obtain the Commercial License**  
> Email `andre.michelle@opendaw.org` with your company name, product description, and expected distribution volume.

If you redistribute or run modified versions of openDAW for public use **without** a commercial license, the AGPL v3
terms apply automatically.

## Components excluded from the Commercial License

The components below ship with openDAW but are **not** covered by Option B (Commercial License). Their upstream
licenses are copyleft, or they depend on a third-party service whose terms cannot be sublicensed by openDAW. A
commercial-license build must omit or replace each of them.

| Component                       | Location                                                                                              | Upstream                                                                              | Why excluded                                                                                                              |
|---------------------------------|-------------------------------------------------------------------------------------------------------|---------------------------------------------------------------------------------------|---------------------------------------------------------------------------------------------------------------------------|
| **Compressor**                  | `lib/dsp/src/ctagdrc/`<br>`studio/core-processors/.../CompressorDeviceProcessor.ts`                   | CTAGDRC (Phillip Lamp, 2020) + LookAhead by Daniel Rudrich, 2019 — **GPL v3.0**       | Upstream GPL cannot be sublicensed under non-copyleft terms. Replace with a permissively-licensed compressor for option B. |
| **Neural Amp / Tone3000**       | `app/studio/.../NeuralAmp/NamTone3000.*`<br>`Tone3000Dialog.tsx`<br>icons + manual references         | tone3000.com — third-party service and per-model licensing                            | Integration calls the Tone3000 API and loads models whose individual licenses are set by their authors on tone3000.com.    |
| **AI Tempo Detection**          | `lib/inference/src/tasks/TempoDetectionTask.ts`<br>`assets.opendaw.studio/models/tempo-cnn/`          | TempoCNN (Schreiber & Müller, hendriks73/tempo-cnn) — **AGPL v3.0**                   | Upstream AGPL cannot be sublicensed. The `lib-inference` package itself is not part of the SDK either.                     |

`lib-inference` (the rest of it — stem separation, audio-to-MIDI) and the assets it pulls from
`assets.opendaw.studio` are runtime-only and **not** part of the SDK distribution; they are listed here only because
they ship inside the open-source studio.

## License

[AGPL v3 (or later)](https://www.gnu.org/licenses/agpl-3.0.txt) © 2025 André Michelle