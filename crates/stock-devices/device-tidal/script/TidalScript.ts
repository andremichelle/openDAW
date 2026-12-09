import type {PluginScriptContext} from "@opendaw/studio-adapters"

const RateSteps = 17

// Tidal's script API (script.d.ts): the rate takes only one of its steps, the editor shows nothing between them
export default (context: PluginScriptContext, facade: object): void =>
    context.choice(facade, "rate", context.number(context.box, "rate"), Array.from({length: RateSteps}, (_, index) => index))
