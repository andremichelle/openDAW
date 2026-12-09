import {BoxGraph, DeviceFields, PointerField, SchemaBox, Vertex} from "@opendaw/lib-box"
import {BoxIO} from "@opendaw/studio-boxes"

// Only projects made before the groove list had a Zeitgeist without a groove by accident, since then it means None
export const migrateZeitgeistDeviceBox = (boxGraph: BoxGraph<BoxIO.TypeMap>,
                                          box: SchemaBox,
                                          grooveTarget: Vertex,
                                          beforeGrooveList: boolean): void => {
    const groove = DeviceFields.typed(box, "groove", PointerField)
    if (beforeGrooveList && groove.targetAddress.isEmpty()) {
        console.debug("Migrate 'ZeitgeistDeviceBox' to GrooveShuffleBox")
        boxGraph.beginTransaction()
        groove.refer(grooveTarget)
        boxGraph.endTransaction()
    }
}
