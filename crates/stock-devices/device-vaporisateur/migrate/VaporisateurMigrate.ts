import type {Field, SchemaBox} from "@opendaw/lib-box"
import type {PluginMigrationContext} from "@opendaw/studio-adapters"

// Vaporisateur's migration: version 0 lost 15 dB of its volume, version 1 had one oscillator in the device's own fields
export default (context: PluginMigrationContext, box: SchemaBox): void => {
    if (box.name !== "VaporisateurDeviceBox") {return}
    const version = context.field(box, "version")
    const own = (path: string): Field => box.field(path).unwrap(path)
    if (version.getValue() === 0) {
        console.debug("Migrate 'VaporisateurDeviceBox to zero db")
        const volume = context.field(box, "volume")
        const value = volume.getValue()
        if (typeof value === "number") {volume.writeDeprecated(value - 15.0)}
        version.setValue(1)
    }
    if (version.getValue() === 1) {
        console.debug("Migrate 'VaporisateurDeviceBox to extended osc")
        const movePointers = (oldTarget: Field, newTarget: Field) =>
            oldTarget.pointerHub.incoming().forEach(pointer => pointer.refer(newTarget))
        ;["waveform", "octave", "tune", "volume"].forEach(name => {
            movePointers(own(name), context.field(box, `oscillators.0.${name}`))
            context.field(box, `oscillators.0.${name}`).setValue(context.field(box, name).getValue())
        })
        context.field(box, "oscillators.1.volume").setValue(Number.NEGATIVE_INFINITY)
        version.setValue(2)
    }
}
