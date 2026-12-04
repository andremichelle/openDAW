import {BoxGraph, DeviceFields, PointerField, SchemaBox, StringField} from "@opendaw/lib-box"
import {asInstanceOf, UUID} from "@opendaw/lib-std"
import {BoxIO, NeuralAmpModelBox} from "@opendaw/studio-boxes"

// A NeuralAmp from before the shared models held its model as JSON, it now points to the content-addressed model box
export const migrateNeuralAmpDeviceBox = async (boxGraph: BoxGraph<BoxIO.TypeMap>, box: SchemaBox): Promise<void> => {
    const oldJson = DeviceFields.typed(box, "modelJson", StringField).getValue()
    if (oldJson.length === 0) {return}
    const model = DeviceFields.typed(box, "model", PointerField)
    if (model.targetVertex.nonEmpty()) {return}
    const uuid = await UUID.sha256(new TextEncoder().encode(oldJson).buffer)
    boxGraph.beginTransaction()
    const modelBox = boxGraph.findBox(uuid).map(box => asInstanceOf(box, NeuralAmpModelBox)).unwrapOrElse(() => NeuralAmpModelBox.create(boxGraph, uuid, box => {
        box.label.setValue("Imported Model")
        box.model.setValue(oldJson)
    }))
    model.refer(modelBox)
    boxGraph.endTransaction()
    console.debug(`Migrated NeuralAmpDeviceBox to use NeuralAmpModelBox (${UUID.toString(uuid).slice(0, 8)})`)
}
