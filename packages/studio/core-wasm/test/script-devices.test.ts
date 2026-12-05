import {describe, expect, it} from "vitest"
import {isAbsent} from "@opendaw/lib-std"
import {PluginCatalogue} from "@opendaw/studio-adapters"
import {SCRIPT_DEVICES} from "../src/engine-modules"

describe("SCRIPT_DEVICES", () => {
    it("lists every stock plugin without a schema, whose module this package builds", () => {
        expect(SCRIPT_DEVICES.map(({url, boxType}) => [url, boxType])).toEqual(PluginCatalogue.stock
            .filter(({schema}) => isAbsent(schema)).map(({module, boxType}) => [`/wasm/plugins/${module}`, boxType]))
    })
})
