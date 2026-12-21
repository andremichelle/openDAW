import type {PluginScriptContext} from "@opendaw/studio-adapters"

const StepCount = 64
const StepLists: ReadonlyArray<readonly [name: string, list: string]> = [["kind", "stepKinds"],
    ["velocity", "stepVelocities"], ["gate", "stepGates"], ["transpose", "stepTransposes"], ["octave", "stepOctaves"],
    ["chance", "stepChances"], ["ratchet", "stepRatchets"]]

// Arpeggio's script API (script.d.ts): the 64 steps, each one entry of every step list
export default (context: PluginScriptContext, facade: object): void => context.bind(facade, {
    steps: Array.from({length: StepCount}, (_, index) =>
        Object.fromEntries(StepLists.map(([name, list]) => [name, context.field(context.box, `${list}.${index}`)])))
})
