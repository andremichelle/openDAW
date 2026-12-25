# Recovering a slow Web Audio clock after page restore

## Design

On macOS a running AudioContext with an AudioWorklet can advance by about 690 ms per second after a page freeze. A native oscillator on that context breaks up too. A second context without a worklet keeps time. See [Chromium 575891839](https://issues.chromium.org/issues/575891839#comment3).

Keep this opt-in. The host owns the context and knows when it can briefly interrupt output. After a visible page return, or on an explicit restart request, call `await AudioContexts.recoverSlowClock(context, canReset)` from `@opendaw/studio-core`. Pass a live predicate covering playback, monitoring and recording. Reserve the output until the promise settles. Handle rejected device switches in the host's audio settings UI, especially a failure to restore the default sink.

## Plan

1. Compare audio time against elapsed wall time in two consecutive 500 ms windows. Require a positive rate below 0.85 in both. Reject interrupted or badly delayed samples and recheck the host predicate before switching.
2. On the default output only, switch to silence for 300 ms and switch back. Preserve any intervening explicit device selection. An immediate switch back stalled the clock in one trial.
3. Allow 500 ms to settle and measure again. Distinguish a verified recovery (within 5% of real time), persistent drift, an interrupted verification and a skipped check. Leave normal resume and transport paths alone.

## Acceptance test

Save the following as `clock.html` and serve it on localhost. Start the pair, wait for the baseline, click Away, wait four to six seconds and use the browser Back button. Keep the test visible while measuring. Count only runs with `freeze`, `resume` and `persisted=true`. A reload destroys the evidence.

```html
<button id="start">Start</button>
<a href="?away">Away</a>
<pre></pre>
<script type="module">
const log = line => document.querySelector("pre").append(line + "\n")
const delay = ms => new Promise(resolve => setTimeout(resolve, ms))
const pair = []
async function measure() {
    await delay(500)
    const start = performance.now()
    const times = pair.map(context => context.currentTime)
    await delay(2000)
    const elapsed = performance.now() - start
    pair.forEach((context, index) => log([index, context.state, (context.currentTime - times[index]) * 1000 / elapsed]))
}
document.querySelector("#start").onclick = async event => {
    event.target.disabled = true
    for (let index = 0; index < 2; index++) pair.push(new AudioContext({sampleRate: 48000, latencyHint: "interactive"}))
    await Promise.all(pair.map(context => context.resume()))
    const [worklet, control] = pair
    const source = 'registerProcessor("silent", class extends AudioWorkletProcessor {process() {return true}})'
    const url = URL.createObjectURL(new Blob([source], {type: "text/javascript"}))
    await worklet.audioWorklet.addModule(url)
    URL.revokeObjectURL(url)
    for (const node of [new AudioWorkletNode(worklet, "silent"), control.createGain()]) {
        const input = new ConstantSourceNode(node.context, {offset: 0})
        input.connect(node).connect(node.context.destination)
        input.start()
    }
    await measure()
}
for (const type of ["freeze", "resume"]) document.addEventListener(type, () => log(type))
window.addEventListener("pageshow", event => {
    log("persisted=" + event.persisted)
    if (event.persisted) measure()
})
</script>
```

On one Apple silicon Mac, Dia 1.62.2 (159.0.8154.113) gave 0.688 and 0.685 for context 0 after restore. Context 1 stayed at 1.000. A delayed sink reset restored 1.002 and 1.000. Chrome Beta 161.0.8219.4 gave 0.999, 0.998 and 0.998 on the same machine. Leaving the Dia test hidden for 401 seconds without a freeze did not reproduce the slowdown.

In a host test, request recovery on the same context after measuring. Check that output resumes at full speed and a two-second 1 kHz tone plays without gaps. Repeat on a healthy clock and with an explicit output. Neither should switch devices. The unit tests also cover an interrupted verification observed when Dia hid the test during the reset.
