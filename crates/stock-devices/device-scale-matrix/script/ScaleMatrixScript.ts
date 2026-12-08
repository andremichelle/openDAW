import {panic} from "@opendaw/lib-std"
import type {PluginScriptContext} from "@opendaw/studio-adapters"

// Scale Matrix's script API (script.d.ts): setCustom writes the custom grid's offsets through its bound elements
export default (context: PluginScriptContext, facade: object): void => {
    Object.defineProperty(facade, "setCustom", {
        value: (offsets: unknown): void => {
            if (!Array.isArray(offsets)) {return panic(new TypeError("setCustom: expected an array"))}
            const custom: unknown = Reflect.get(facade, "custom")
            if (!Array.isArray(custom)) {return panic("Scale Matrix has no custom grid")}
            if (offsets.length > custom.length) {return panic(new RangeError(`setCustom: at most ${custom.length} offsets`))}
            context.edit(() => offsets.forEach((offset, index) => {custom[index] = offset}))
        }
    })
}
