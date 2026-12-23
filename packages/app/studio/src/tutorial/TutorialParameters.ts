import {isDefined, Option, panic, tryCatch} from "@opendaw/lib-std"
import {Box} from "@opendaw/lib-box"
import {AudioUnitBox} from "@opendaw/studio-boxes"
import {AutomatableParameterFieldAdapter, InstrumentFactories} from "@opendaw/studio-adapters"
import {EffectFactories, Project, ProjectEnv} from "@opendaw/studio-core"
import {Tutorial} from "./Tutorial"
import {TutorialChecks} from "./TutorialChecks"

export namespace TutorialParameters {
    // makes the devices in an empty project, another version of the studio may have other parameters
    export const findError = (env: ProjectEnv, {chapters}: Tutorial): Option<unknown> => {
        const actions = chapters.flatMap(({steps}) => steps.map(({action}) => action))
        const project = Project.new(env)
        const {editing, api} = project
        const units = new Map<string, AudioUnitBox>()
        const devices = new Map<string, Box>()
        // as the user does it
        const enter = (parameter: AutomatableParameterFieldAdapter, value: number): void => {
            const entry = TutorialChecks.entryOf(parameter, value)
            editing.modify(() => parameter.setPrintValue(entry))
            if (!TutorialChecks.isValue(parameter, value)) {panic(`"${parameter.name}" cannot be set to ${entry}`)}
        }
        const result = tryCatch(() => {
            editing.modify(() => actions.forEach(action => {
                if (action.type === "add-instrument") {
                    const {audioUnitBox, instrumentBox} = api.createAnyInstrument(InstrumentFactories.Named[action.instrument])
                    units.set(action.as, audioUnitBox)
                    devices.set(action.as, instrumentBox)
                } else if (action.type === "add-plugin") {
                    const {audioUnitBox, instrumentBox} = api.createAnyInstrument(InstrumentFactories.Wclap)
                    units.set(action.as, audioUnitBox)
                    devices.set(action.as, instrumentBox)
                } else if (action.type === "add-script") {
                    const {audioEffects, midiEffects} = Option.wrap(units.get(action.instrument)).unwrap("tutorial instrument")
                    devices.set(action.as, api.insertEffect(
                        action.effect === "Spielwerk" ? midiEffects : audioEffects, EffectFactories.MergedNamed[action.effect]))
                } else if (action.type === "add-midi-effect") {
                    const {midiEffects} = Option.wrap(units.get(action.instrument)).unwrap("tutorial instrument")
                    devices.set(action.as, api.insertEffect(midiEffects, EffectFactories.MidiNamed[action.effect]))
                } else if (action.type === "add-effect") {
                    const {audioEffects} = Option.wrap(units.get(action.instrument)).unwrap("tutorial instrument")
                    devices.set(action.as, api.insertEffect(audioEffects, EffectFactories.AudioNamed[action.effect]))
                }
            }))
            actions.forEach(action => {
                if (action.type === "choose-menu") {
                    const device = devices.get(action.device)
                    if (isDefined(device)) {TutorialChecks.menuFieldOf(device, action.field)}
                    return
                }
                if (action.type === "set-volume") {
                    return enter(TutorialChecks.volumeOf(project, project.primaryAudioUnitBox), action.value)
                }
                if (action.type !== "set-value" && action.type !== "choose-value") {return}
                const device = devices.get(action.device)
                // a script brings its parameters when it is loaded
                if (!isDefined(device) || TutorialChecks.isScript(device)) {return}
                const parameter = TutorialChecks.parameterOf(project, device, action.parameter)
                if (action.type === "set-value") {return enter(parameter, action.value)}
                if (!TutorialChecks.isReachable(parameter, action.value)) {panic(`"${parameter.name}" cannot be set to ${action.value}`)}
            })
        })
        project.terminate()
        return result.status === "failure" ? Option.wrap(result.error) : Option.None
    }
}
