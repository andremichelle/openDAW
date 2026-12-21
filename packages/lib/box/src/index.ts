const key = Symbol.for("@openDAW/lib-box")

if ((globalThis as any)[key]) {
    console.debug(`%c${key.description}%c is already available in ${globalThis.constructor.name}.`, "color: hsl(10, 83%, 60%)", "color: inherit")
} else {
    (globalThis as any)[key] = true
    console.debug(`%c${key.description}%c is now available in ${globalThis.constructor.name}.`, "color: hsl(200, 83%, 60%)", "color: inherit")
}

export * from "./address"
export * from "./array"
export * from "./box"
export * from "./bytes-splice"
export * from "./constraints"
export * from "./dispatchers"
export * from "./editing"
export * from "./field"
export * from "./graph"
export * from "./graph-bytes"
export * from "./graph-edges"
export * from "./graph-validation-error"
export * from "./indexed-box"
export * from "./object"
export * from "./pointer"
export * from "./placeholder-box"
export * from "./pointer-hub"
export * from "./primitive"
export * from "./schema"
export * from "./schema-box"
export * from "./device-fields"
export * from "./device-schema-box"
export * from "./device-placeholder-box"
export * from "./effect-device-schema-box"
export * from "./instrument-device-schema-box"
export * from "./effect-device-placeholder-box"
export * from "./instrument-device-placeholder-box"
export * from "./device-boxes"
export * from "./schema-encoding"
export * from "./schema-registry"
export * from "./schema-validation"
export * from "./sync"
export * from "./sync-source"
export * from "./sync-target"
export * from "./updates"
export * from "./vertex"