import {Exec, Provider} from "@opendaw/lib-std"
import type {ppqn} from "@opendaw/lib-dsp"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {HelpDialog} from "./HelpDialog"

/** the key that moves the steps of a machine into the piano roll */
export namespace PianoRollButton {
    export type Pattern = {
        readonly name: string
        readonly duration: ppqn
        readonly notes: ReadonlyArray<PluginEditorContext.Note>
        /** takes the notes out of the machine, inside an edit */
        readonly clear: Exec
    }

    export const Help: HelpDialog.Entries = [
        ["Piano Roll", "Holt die Schritte aus dem Gerät in die Piano Roll der Spur. Dort kannst du jeden Ton verschieben. Im Gerät ist der Speicher danach leer, sonst würde alles doppelt klingen. Rückgängig holt es zurück."],
        ["Direkt aufnehmen", "Einmal eine Taste am Gerät antippen, dann oben den großen Aufnahmeknopf von openDAW drücken und spielen. Es landet gleich in der Piano Roll."]
    ]

    export const create = (context: PluginEditorContext, read: Provider<Pattern>): HTMLElement =>
        DefaultFactory.of(context).button("Piano Roll", () => {
            const {name, duration, notes, clear} = read()
            if (notes.length === 0) {
                context.ui.notify("Hier sind noch keine Schritte. Erst welche setzen oder mit ● aufnehmen.", "Info")
                return
            }
            context.project.toPianoRoll(name, duration, notes, clear)
        }, {framed: true, color: "blue", tooltip: "Schritte in die Piano Roll holen"})
}
