import {Grooves, PluginEditorContext} from "@opendaw/studio-adapters"
import {GrooveReveal} from "@/ui/grooves/GrooveReveal"
import {MenuItem, Project} from "@opendaw/studio-core"
import {Box, PointerField} from "@opendaw/lib-box"
import {isDefined, Nullable} from "@opendaw/lib-std"
import {Pointers} from "@opendaw/studio-enums"
import {PluginEditorMenus} from "@/ui/devices/PluginEditorMenus"

export namespace GrooveMenus {
    export const NoneLabel = "None"

    export const timelineItem = (project: Project, boxes: ReadonlyArray<Box>) => {
        const pointers = boxes.flatMap(box => Grooves.pointerOf(box).match({none: () => [], some: pointer => [pointer]}))
        return MenuItem.default({label: "Groove", hidden: pointers.length === 0})
            .setRuntimeChildrenProcedure(choiceItems(project, pointers))
    }

    export const choiceRoot = (project: Project, pointer: PointerField<Pointers.Groove>): MenuItem =>
        MenuItem.root().setRuntimeChildrenProcedure(choiceItems(project, [pointer]))

    export const nameOf = (project: Project, pointer: PointerField<Pointers.Groove>): string =>
        pointer.targetVertex.mapOr(({box}) => Grooves.adapterOf(project, Grooves.asGrooveBox(box)).label, NoneLabel)

    export const tooltip = (project: Project, pointer: PointerField<Pointers.Groove>) => (): string =>
        `Groove: ${nameOf(project, pointer)}`

    // go to the groove all `pointers` share, none, every groove, a new one
    export const choiceEntries = (project: Project, pointers: ReadonlyArray<PointerField<Pointers.Groove>>)
        : ReadonlyArray<PluginEditorContext.MenuEntry> => {
        const {editing} = project
        const uses = (groove: Nullable<Box>) => pointers.length > 0 && pointers.every(pointer =>
            pointer.targetVertex.match({none: () => !isDefined(groove), some: ({box}) => box === groove}))
        const shared = project.rootBoxAdapter.grooves.adapters().find(groove => uses(groove.box)) ?? null
        return [
            {
                label: `Go to ${shared?.label ?? NoneLabel}`, selectable: isDefined(shared),
                action: () => {if (isDefined(shared)) {GrooveReveal.request(shared.uuid)}}
            },
            {
                label: NoneLabel, checked: uses(null), separatorBefore: true,
                action: () => editing.modify(() => pointers.forEach(pointer => pointer.defer()))
            },
            ...project.rootBoxAdapter.grooves.adapters().map(groove => ({
                label: groove.label, checked: uses(groove.box),
                action: () => editing.modify(() => pointers.forEach(pointer => pointer.refer(groove.box)))
            })),
            {
                label: "New", separatorBefore: true,
                children: () => Grooves.Kinds.map(kind => ({
                    label: kind.label,
                    action: () => editing.modify(() => {
                        const groove = Grooves.create(project, kind.kind)
                        pointers.forEach(pointer => pointer.refer(groove))
                        return groove
                    }).ifSome(groove => GrooveReveal.request(groove.address.uuid))
                }))
            }
        ]
    }

    export const choiceItems = (project: Project, pointers: ReadonlyArray<PointerField<Pointers.Groove>>) =>
        (parent: MenuItem): void => choiceEntries(project, pointers)
            .forEach(entry => parent.addMenuItem(PluginEditorMenus.itemOf(entry, () => undefined)))
}
