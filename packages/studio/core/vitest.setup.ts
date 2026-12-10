import {beforeEach} from "vitest"

// tests that await only resolved promises never return to the event loop, so a long file starves the worker's
// rpc with vitest and it times out ("Timeout calling onTaskUpdate"), a macrotask before each test lets it answer
beforeEach(() => new Promise<void>(resolve => setTimeout(resolve, 0)))
