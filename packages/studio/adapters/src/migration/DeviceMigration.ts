import {BoxGraph} from "@opendaw/lib-box"
import {ArpeggioDeviceBox, BoxIO, BoxVisitor, PlayfieldDeviceBox} from "@opendaw/studio-boxes"
import {migrateArpeggioDeviceBox} from "./MigrateArpeggioDeviceBox"
import {migratePlayfieldDeviceBox} from "./MigratePlayfieldDeviceBox"
import {PluginMigrations} from "../plugins/PluginMigrations"

// Shared by the project migration and the preset decoder, so old presets never enter a project unmigrated.
export namespace DeviceMigration {
    export const visitor = (boxGraph: BoxGraph<BoxIO.TypeMap>): BoxVisitor => ({
        visitArpeggioDeviceBox: (box: ArpeggioDeviceBox) => migrateArpeggioDeviceBox(boxGraph, box),
        visitPlayfieldDeviceBox: (box: PlayfieldDeviceBox) => migratePlayfieldDeviceBox(boxGraph, box)
    })

    // the generated boxes' migrations, then those of the loaded plugins (safe to run twice)
    export const migrate = (boxGraph: BoxGraph<BoxIO.TypeMap>): void => {
        const visitor = DeviceMigration.visitor(boxGraph)
        boxGraph.boxes().slice().forEach(box => box.accept<BoxVisitor>(visitor))
        PluginMigrations.migrate(boxGraph)
    }
}
