import {clamp, MutableObservableValue} from "@opendaw/lib-std"
import type {PluginEditorContext} from "@opendaw/studio-adapters"

/** the tempo of the project as whole numbers */
export namespace MachineTempo {
    export const Range = {min: 30, max: 600} as const

    export const model = ({project, edit}: PluginEditorContext): MutableObservableValue<number> => {
        const model: MutableObservableValue<number> = {
            getValue: () => Math.round(project.bpm.getValue()),
            setValue: bpm => edit(() => project.setTempo(clamp(bpm, Range.min, Range.max))),
            subscribe: observer => project.bpm.subscribe(() => observer(model)),
            catchupAndSubscribe: observer => project.bpm.catchupAndSubscribe(() => observer(model))
        }
        return model
    }
}
