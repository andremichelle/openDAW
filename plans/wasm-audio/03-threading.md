# 03 — Threading model

**Status (2026-12-11):** done. The DSP runs inline on the worklet thread. Plugin worker modules (`packages/studio/core-wasm/src/job-workers.ts`) run async jobs off the audio thread, they never render audio.

## Decision: single-threaded

All DSP runs inline in the AudioWorklet, on one thread. No worker fan-out.

## The real constraint

Two facts make real-time multithreading unworkable, regardless of how the graph is split:

- The worklet `process()` runs on the real-time audio thread and **cannot wait** for a worker — no
  blocking, no `await`, no `Atomics.wait`; it must return a quantum every callback.
- Workers **cannot be prioritized** (best-effort scheduled), so a worker's result may arrive *after*
  the worklet already needed it.

Independent **subgraphs** exist and would be cheap to parallelize — but that changes nothing: the
worklet still can't wait for the worker subgraph, and the worker can't be guaranteed to finish in
time. So everything is computed inline.

Bonus: single-threaded is deterministic, which keeps parity tests vs the TS engine reproducible.

## Notes

- Top runtime performance is **not** a goal — nothing pushes us toward MT anyway.
- Offline rendering is no longer out of scope, `packages/studio/core-wasm/src/offline-worker.ts` runs the same engine in a worker for exports and stems.
