import {
    isDefined,
    isInstanceOf,
    Lifecycle,
    MutableObservableValue,
    Notifier,
    Nullable,
    Observer,
    ObservableValue,
    Subscription,
    Terminable
} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {PointerField} from "@opendaw/lib-box"
import {Colors, Pointers} from "@opendaw/studio-enums"
import {
    CellGrooveBoxAdapter,
    GrooveAdapter,
    GrooveBox,
    GrooveOffsetBoxAdapter,
    GrooveRandomBoxAdapter,
    Grooves,
    GrooveStackBoxAdapter,
    PluginEditorContext
} from "@opendaw/studio-adapters"
import {DropDown, GrooveEditor as GrooveEditorView} from "@opendaw/plugin-ui"
import {StudioService} from "@/service/StudioService"
import {EditWrapper} from "@/ui/wrapper/EditWrapper"
import {MenuToggle} from "@/ui/components/MenuToggle"
import {PluginEditorMenus} from "@/ui/plugins/PluginEditorMenus"
import {GrooveMenus} from "@/ui/grooves/GrooveMenus"
import {GrooveReveal} from "@/ui/grooves/GrooveReveal"
import {GrooveEditorMenus} from "@/ui/grooves/GrooveEditorMenus"

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
    groove: Nullable<GrooveAdapter>
    pointer?: PointerField<Pointers.Groove>
}

const model = <T, >(get: () => T, set: (value: T) => void,
                     subscribe: (notify: () => void) => Subscription): MutableObservableValue<T> => {
    const notifier = new Notifier<ObservableValue<T>>()
    const self: MutableObservableValue<T> = {
        getValue: get,
        setValue: set,
        subscribe: (observer: Observer<ObservableValue<T>>): Subscription => {
            const own = notifier.subscribe(observer)
            const source = subscribe(() => notifier.notify(self))
            return Terminable.many(own, source)
        },
        catchupAndSubscribe: (observer: Observer<ObservableValue<T>>): Subscription => {
            observer(self)
            return self.subscribe(observer)
        }
    }
    return self
}

const menuOf = (entries: () => ReadonlyArray<PluginEditorContext.MenuEntry>) => (button: HTMLButtonElement) =>
    MenuToggle.install(button, PluginEditorMenus.rootOf(entries, () => undefined))

export const GrooveEditor = ({lifecycle, service, groove, pointer}: Construct): HTMLElement => {
    const {project} = service
    const {editing} = project
    const chooser = isDefined(pointer) ? (
        <DropDown lifecycle={lifecycle}
                  owner={model<Nullable<GrooveBox>>(() => GrooveEditorMenus.current(pointer),
                      box => editing.modify(() => isDefined(box) ? pointer.refer(box) : pointer.defer()),
                      notify => Terminable.many(pointer.subscribe(notify),
                          isDefined(groove) ? groove.labelField.subscribe(notify) : Terminable.Empty))}
                  mapping={box => isDefined(box) ? box.label.getValue() : GrooveMenus.NoneLabel}
                  menu={menuOf(() => GrooveEditorMenus.chooser(project, pointer, groove))}
                  width="100%"
                  appearance={{framed: true, color: Colors.blue, activeColor: Colors.bright}}/>
    ) : undefined
    const settings = isDefined(groove) ? ((): GrooveEditorView.Settings => {
        const stack = isInstanceOf(groove, GrooveStackBoxAdapter) ? groove : null
        return {
            type: (
                <DropDown lifecycle={lifecycle}
                          owner={model(() => groove.kind, kind => editing.modify(() => Grooves.replace(project, groove.box, kind)),
                              notify => groove.subscribeChange(notify))}
                          mapping={kind => Grooves.labelOf(kind)}
                          menu={menuOf(() => GrooveEditorMenus.type(project, groove))}
                          width="100%"
                          appearance={{framed: true, color: Colors.green, activeColor: Colors.bright}}/>
            ),
            duration: groove.duration.mapOr(duration => {
                const owner = EditWrapper.forAutomatableParameter(editing, duration)
                return (
                    <DropDown lifecycle={lifecycle}
                              owner={owner}
                              mapping={GrooveEditorMenus.labelOf}
                              menu={menuOf(() => GrooveEditorMenus.duration(owner))}
                              width="100%"
                              appearance={{framed: true, color: Colors.green, activeColor: Colors.bright}}/>
                )
            }, undefined),
            parameters: [
                ...isInstanceOf(groove, CellGrooveBoxAdapter) ? [{slot: "amount", parameter: groove.amountParameter}] : [],
                ...isInstanceOf(groove, GrooveRandomBoxAdapter)
                    ? [{slot: "roughness", parameter: groove.roughness}, {slot: "steps", parameter: groove.steps}] : []
            ],
            seed: isInstanceOf(groove, GrooveRandomBoxAdapter)
                ? {model: EditWrapper.forValue(editing, groove.box.seed), max: GrooveRandomBoxAdapter.MaxSeed} : undefined,
            offset: isInstanceOf(groove, GrooveOffsetBoxAdapter) ? EditWrapper.forValue(editing, groove.offsetField) : undefined,
            curve: {
                cellDuration: () => groove.cellDuration(),
                warp: position => groove.warp(position),
                subscribe: exec => groove.subscribeChange(exec)
            },
            stack: isDefined(stack) ? {
                names: () => stack.entries.adapters().map(entry => entry.groove().mapOr(member => member.label, "")),
                subscribe: exec => stack.subscribeChange(exec),
                remove: index => {
                    const entry = stack.entries.adapters().at(index)
                    if (isDefined(entry)) {editing.modify(() => Grooves.removeFromStack(entry.box))}
                },
                reveal: index => stack.entries.adapters().at(index)?.groove().ifSome(member => GrooveReveal.request(member.uuid)),
                move: ({index, target}) => {
                    const entry = stack.entries.adapters().at(index)
                    if (isDefined(entry)) {editing.modify(() => Grooves.moveInStack(stack.box, entry.box, target))}
                },
                add: menuOf(() => GrooveEditorMenus.members(project, stack))
            } : undefined
        }
    })() : undefined
    const view = GrooveEditorView.create(lifecycle, editing, chooser, settings)
    if (isDefined(pointer) && isDefined(groove)) {
        const update = () => view.shared(Grooves.targets(groove.box).length)
        lifecycle.own(groove.box.pointerHub.subscribe({onAdded: update, onRemoved: update}))
        update()
    }
    return view.element
}
