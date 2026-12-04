import css from "./AutoGainButton.sass?inline"
import {Terminator} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Events, Html} from "@opendaw/lib-dom"
import {gainToDb} from "@opendaw/lib-dsp"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"

const className = Html.adoptStyleSheet(css, "AutoGainButton")

const MinDuration = 1000 // ms
const TargetDb = -0.1

// pressed for at least a second, it sets the volume so the loudest peak meanwhile lands at -0.1 dB (at most +12 dB)
export const AutoGainButton = (context: PluginEditorContext): HTMLElement => {
    const {lifecycle, parameters, project, edit} = context
    const factory = DefaultFactory.of(context)
    const volume = parameters.number("volume")
    const icon = factory.icon("AutoGain")
    const button: HTMLElement = <div className={className}>{icon}</div>
    const probing = lifecycle.own(new Terminator())
    const state = {max: 0.0, startTime: 0.0, canProbe: true}
    const stopProbing = () => {
        probing.terminate()
        button.classList.remove("probing")
        state.canProbe = true
        const normalizeDb = (volume.getValue() - gainToDb(state.max)) + TargetDb
        if (normalizeDb > 48.0) {
            console.debug("greater than 48db. do nothing.")
        } else if (normalizeDb > 12.0) {
            console.debug("greater than 12db")
            edit(() => volume.setValue(12.0))
        } else {
            edit(() => volume.setValue(normalizeDb))
        }
    }
    lifecycle.own(Events.subscribe(button, "pointerdown", (event: PointerEvent) => {
        if (!state.canProbe) {return}
        button.setPointerCapture(event.pointerId)
        state.max = 0.0
        state.startTime = Date.now()
        button.classList.add("probing")
        state.canProbe = false
        probing.ownAll(
            project.floats(undefined, peaks => state.max = Math.max(peaks[0], peaks[1], state.max)),
            Events.subscribe(button, "pointerup", () => {
                const duration = Date.now() - state.startTime
                if (duration < MinDuration) {
                    const timer = window.setTimeout(stopProbing, MinDuration - duration)
                    probing.own({terminate: () => window.clearTimeout(timer)})
                } else {
                    stopProbing()
                }
            }, {once: true})
        )
    }))
    return factory.column("Auto Gain", button)
}
