import {isDefined, Option, UUID} from "@opendaw/lib-std"
import {PluginBoxNames} from "./PluginBoxNames"

// the build a box name from before builds stands for, recorded once per plugin: a later version does not take the name over
export namespace PluginBindings {
    export type Bindings = ReadonlyMap<string, UUID.String>

    const bindings: Map<string, UUID.String> = new Map()

    export const bind = (pluginId: string, build: UUID.String): void => {if (!bindings.has(pluginId)) {bindings.set(pluginId, build)}}

    // its build is gone: the name stands for another one
    export const rebind = (pluginId: string, build: UUID.String): void => {bindings.set(pluginId, build)}

    export const all = (): Bindings => bindings

    export const buildOf = (pluginId: string): Option<UUID.String> => Option.wrap(bindings.get(pluginId))

    // any name that is no added plugin's, has its build or belongs to an unknown plugin stays as it is
    export const versioned = (name: string, builds: Bindings = bindings): string => {
        if (!PluginBoxNames.isUnversioned(name)) {return name}
        const build = builds.get(PluginBoxNames.pluginIdOf(name))
        return isDefined(build) ? PluginBoxNames.join(name, build) : name
    }
}
