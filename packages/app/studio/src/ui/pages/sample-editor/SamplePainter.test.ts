import {describe, expect, test} from "vitest"
import {SamplePainter} from "./SamplePainter"

describe("SamplePainter.formatTime", () => {
    test("tenths", () => expect(SamplePainter.formatTime(83.25, 0.1)).toBe("1:23.3"))
    test("rounding up to the next minute", () => expect(SamplePainter.formatTime(59.97, 0.1)).toBe("1:00.0"))
    test("milliseconds below a minute", () => expect(SamplePainter.formatTime(59.9994)).toBe("0:59.999"))
    test("whole seconds", () => expect(SamplePainter.formatTime(119.6, 1)).toBe("2:00"))
})
