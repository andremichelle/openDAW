import {BoxSchema, PointerTypes} from "@opendaw/lib-box"
import {PluginBoxNames} from "@opendaw/studio-adapters"
import {FrameTasks} from "@opendaw/plugin-frame"
import {isRecord} from "@opendaw/lib-std"

// A plugin's code knows its box types without the build, the names change where messages leave for its frame and arrive from it
export namespace PluginFrameNames {
    export const schema = (schema: BoxSchema<PointerTypes>): BoxSchema<PointerTypes> =>
        ({...schema, class: {...schema.class, name: PluginBoxNames.plainOf(schema.class.name)}})

    export const departing = (tasks: FrameTasks): FrameTasks =>
        tasks.map(task => task.type === "new" ? {...task, name: PluginBoxNames.plainOf(task.name)} : task)

    // what the frame sent is not checked yet, a name of no own type stays and is refused later
    export const arriving = (tasks: unknown, ownTypes: ReadonlyArray<string>): unknown => Array.isArray(tasks)
        ? tasks.map((task: unknown) => isRecord(task) && task.type === "new"
            ? {...task, name: ownTypes.find(type => PluginBoxNames.plainOf(type) === task.name) ?? task.name} : task) : tasks
}
