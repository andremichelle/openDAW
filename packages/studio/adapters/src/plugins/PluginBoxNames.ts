import {isDefined, Option, UUID} from "@opendaw/lib-std"

// a box type of an added plugin as a project stores it: `<plugin id>:<box name>:<build>`, the build is the .odplug's content address
export namespace PluginBoxNames {
    const Build = /^([^:]+:.+):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/

    export const join = (plain: string, build: UUID.String): string => `${plain}:${build}`

    // the name as the plugin's author wrote it, any other name as it is
    export const plainOf = (name: string): string => Build.exec(name)?.[1] ?? name

    export const buildOf = (name: string): Option<UUID.String> => {
        const build = Build.exec(name)?.[2]
        return isDefined(build) ? Option.wrap(UUID.asString(build)) : Option.None
    }

    // "" for a name without a plugin id
    export const pluginIdOf = (name: string): string => name.includes(":") ? name.substring(0, name.indexOf(":")) : ""

    // an added plugin's name from before the build was part of it
    export const isUnversioned = (name: string): boolean => name.includes(":") && buildOf(name).isEmpty()
}
