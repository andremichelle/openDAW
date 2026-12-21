import {isDefined, MutableObservableValue, Nullable} from "@opendaw/lib-std"
import {PointerField} from "@opendaw/lib-box"
import {Pointers} from "@opendaw/studio-enums"
import {
    GrooveAdapter, GrooveBox, GrooveDurations, Grooves, GrooveStackBoxAdapter, PluginEditorContext
} from "@opendaw/studio-adapters"
import {Project} from "@opendaw/studio-core"
import {GrooveMenus} from "@/ui/grooves/GrooveMenus"
import {GrooveReveal} from "@/ui/grooves/GrooveReveal"

type Entries = ReadonlyArray<PluginEditorContext.MenuEntry>

// The groove editor's menus: choosing the groove of a pointer, its type, its duration and a stack's new member
export namespace GrooveEditorMenus {
    export const current = (pointer: PointerField<Pointers.Groove>): Nullable<GrooveBox> =>
        pointer.targetVertex.mapOr(vertex => Grooves.asGrooveBox(vertex.box), null)

    export const chooser = (project: Project, pointer: PointerField<Pointers.Groove>, groove: Nullable<GrooveAdapter>): Entries => {
        const {editing, rootBoxAdapter} = project
        const box = current(pointer)
        const values: ReadonlyArray<Nullable<GrooveBox>> = [null, ...rootBoxAdapter.grooves.adapters().map(entry => entry.box)]
        return [
            {
                label: `Go to ${box?.label.getValue() ?? GrooveMenus.NoneLabel}`, selectable: isDefined(box),
                action: () => {
                    const target = current(pointer)
                    if (isDefined(target)) {GrooveReveal.request(target.address.uuid)}
                }
            },
            ...values.map((value, index): PluginEditorContext.MenuEntry => ({
                label: isDefined(value) ? value.label.getValue() : GrooveMenus.NoneLabel,
                separatorBefore: index === 0, checked: value === box, selectable: true,
                action: () => {editing.modify(() => isDefined(value) ? pointer.refer(value) : pointer.defer())}
            })),
            {
                label: "New", separatorBefore: true,
                children: () => Grooves.Kinds.map(kind => ({
                    label: kind.label,
                    action: () => {editing.modify(() => pointer.refer(Grooves.create(project, kind.kind)))}
                }))
            },
            {
                label: "Make Unique", selectable: isDefined(groove) && Grooves.targets(groove.box).length > 1,
                action: () => {
                    if (isDefined(groove)) {editing.modify(() => Grooves.makeUnique(project, groove.box, pointer))}
                }
            }
        ]
    }

    export const type = (project: Project, groove: GrooveAdapter): Entries => Grooves.Kinds.map(({kind}) => ({
        label: Grooves.labelOf(kind), checked: kind === groove.kind, selectable: true,
        action: () => {project.editing.modify(() => Grooves.replace(project, groove.box, kind))}
    }))

    export const duration = (owner: MutableObservableValue<number>): Entries => GrooveDurations.PPQNs.map(ppqn => ({
        label: labelOf(ppqn), checked: ppqn === owner.getValue(), selectable: true,
        action: () => owner.setValue(ppqn)
    }))

    export const labelOf = (ppqn: number): string => GrooveDurations.Labels[GrooveDurations.PPQNs.indexOf(ppqn)] ?? `${ppqn}`

    export const members = (project: Project, stack: GrooveStackBoxAdapter): Entries => {
        const {editing, rootBoxAdapter} = project
        const candidates = rootBoxAdapter.grooves.adapters().filter(candidate => Grooves.canAddToStack(stack.box, candidate.box))
        return [
            {
                label: "New Groove",
                children: () => Grooves.Kinds.map(kind => ({
                    label: kind.label,
                    action: () => {editing.modify(() => Grooves.addToStack(project, stack.box, Grooves.create(project, kind.kind)))}
                }))
            },
            {
                label: "Add", selectable: candidates.length > 0,
                children: () => candidates.map(candidate => ({
                    label: candidate.label,
                    action: () => {editing.modify(() => Grooves.addToStack(project, stack.box, candidate.box))}
                }))
            }
        ]
    }
}
