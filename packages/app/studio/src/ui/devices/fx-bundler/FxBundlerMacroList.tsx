import {clamp, Client, Errors, isInstanceOf, Lifecycle, Optional, panic, Predicate, Procedure, Terminable, Terminator} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Events, Html} from "@opendaw/lib-dom"
import {Promises} from "@opendaw/lib-runtime"
import {Box, Field, Float32Field} from "@opendaw/lib-box"
import {Colors, IconSymbol} from "@opendaw/studio-enums"
import {
    AutomatableParameterFieldAdapter,
    FxBundler,
    FxBundlerAdapter,
    FxBundlerMacroBoxAdapter,
    FxBundlerMappingBoxAdapter,
    ParameterOwner
} from "@opendaw/studio-adapters"
import {FxBundlerMacroBox} from "@opendaw/studio-boxes"
import {ContextMenu, MenuItem} from "@opendaw/studio-core"
import {Icon} from "@/ui/components/Icon"
import {MenuButton} from "@/ui/components/MenuButton"
import {ParameterLabel} from "@/ui/components/ParameterLabel"
import {AutomationControl} from "@/ui/components/AutomationControl"
import {RelativeUnitValueDragging} from "@/ui/wrapper/RelativeUnitValueDragging"
import {TextTooltip} from "@/ui/surface/TextTooltip"
import {installScrollbars} from "@/ui/components/Scrollbars"
import {Surface} from "@/ui/surface/Surface"
import {SamplerValueLabel} from "@/ui/devices/instruments/SamplerDeviceEditor/SamplerValueLabel"
import {StudioService} from "@/service/StudioService"

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
    adapter: FxBundlerAdapter
}

// The macros of a bundler: a row per macro (name, value), below it a row per mapping (target, min, max).
export const FxBundlerMacroList = ({lifecycle, service, adapter}: Construct) => {
    const {project} = service
    const {editing, midiLearning, parameterFieldAdapters} = project
    const tracks = adapter.audioUnitBoxAdapter().tracks
    const rows: HTMLElement = <div className="rows" onConnect={host => lifecycle.own(installScrollbars(host))}/>
    const remove = (label: string, procedure: Procedure<void>): HTMLElement => {
        const element: HTMLElement = <div className="remove"><Icon symbol={IconSymbol.Close}/></div>
        rowLifecycle.ownAll(
            TextTooltip.default(element, () => label),
            Events.subscribe(element, "click", () => editing.modify(() => procedure()))
        )
        return element
    }
    // an inner bundler's macro is listed with that bundler, by its own name
    const deviceOf = (box: Box): Box => isInstanceOf(box, FxBundlerMacroBox)
        ? box.bundler.targetVertex.match({none: (): Box => box, some: ({box: bundler}) => bundler}) : box
    const nameOf = (parameter: AutomatableParameterFieldAdapter): string => {
        const {box} = parameter.field
        return isInstanceOf(box, FxBundlerMacroBox) ? box.label.getValue() : parameter.name
    }
    // the parameters this bundler's macros own, grouped by device, never those inside an inner bundler
    const mappables = (): ReadonlyArray<[string, ReadonlyArray<AutomatableParameterFieldAdapter>]> => {
        const groups = new Map<Box, Array<AutomatableParameterFieldAdapter>>()
        parameterFieldAdapters.adapters()
            .filter(parameter => FxBundler.isMappable(parameter))
            .filter(parameter => FxBundler.ownerOf(parameter.field.box).mapOr(bundler => bundler === adapter.box, false))
            .forEach(parameter => {
                const owner = deviceOf(parameter.field.box)
                const group = groups.get(owner) ?? []
                group.push(parameter)
                groups.set(owner, group)
            })
        const order = (parameter: AutomatableParameterFieldAdapter): number => {
            const {box} = parameter.field
            return isInstanceOf(box, FxBundlerMacroBox) ? box.index.getValue() : -1
        }
        return Array.from(groups.entries()).map(([owner, parameters]): [string, ReadonlyArray<AutomatableParameterFieldAdapter>] =>
            [ParameterOwner.nameOf(project, owner).unwrapOrElse(owner.name),
                parameters.toSorted((left, right) => order(left) - order(right))])
    }
    // parameters the macro already moves are left out, a device without any left is too
    const populateMappables = (parent: MenuItem, pick: Procedure<AutomatableParameterFieldAdapter>,
                               isMapped: Predicate<Field>): void => {
        const groups = mappables()
            .map(([owner, parameters]): [string, ReadonlyArray<AutomatableParameterFieldAdapter>] =>
                [owner, parameters.filter(parameter => !isMapped(parameter.field))])
            .filter(([, parameters]) => parameters.length > 0)
        if (groups.length === 0) {
            parent.addMenuItem(MenuItem.default({label: "No parameter left to map", selectable: false}))
            return
        }
        groups.forEach(([owner, parameters]) => parent.addMenuItem(MenuItem.default({label: owner})
            .setRuntimeChildrenProcedure(sub => sub.addMenuItem(...parameters.map(parameter =>
                MenuItem.default({label: nameOf(parameter)}).setTriggerProcedure(() => pick(parameter)))))))
    }
    const rowLifecycle = lifecycle.own(new Terminator())
    const macroRow = (macro: FxBundlerMacroBoxAdapter): HTMLElement => {
        const fold: HTMLElement = <div className="fold"><Icon symbol={IconSymbol.Dropdown}/></div>
        const title: HTMLElement = <span/>
        const name: HTMLElement = <label className="name">{fold}{title}</label>
        const value = macro.namedParameter.value
        const rename = async (client: Client): Promise<void> => {
            const {status, error, value: text} = await Promises.tryCatch(Surface.get(name)
                .requestFloatingTextInput(client, macro.labelField.getValue()))
            if (status === "rejected") {
                if (!Errors.isAbort(error)) {return panic(error)}
            } else if (text.trim().length > 0) {
                editing.modify(() => macro.labelField.setValue(text.trim()))
            }
        }
        const element: HTMLElement = (
            <div className={Html.buildClassList("macro", macro.minimizedField.getValue() && "minimized")}>
                {name}
                <AutomationControl lifecycle={rowLifecycle} editing={editing} midiLearning={midiLearning}
                                   tracks={tracks} parameter={value}>
                    <RelativeUnitValueDragging lifecycle={rowLifecycle} editing={editing} parameter={value}
                                               supressValueFlyout={true}>
                        <ParameterLabel lifecycle={rowLifecycle} parameter={value} framed/>
                    </RelativeUnitValueDragging>
                </AutomationControl>
                {remove("Delete macro", () => macro.box.delete())}
            </div>
        )
        rowLifecycle.ownAll(
            macro.labelField.catchupAndSubscribe(field => title.textContent = field.getValue()),
            Events.subscribeDblDwn(title, event => rename(event)),
            TextTooltip.default(fold, () => macro.minimizedField.getValue() ? "Show parameters" : "Hide parameters"),
            Events.subscribe(fold, "click", () => editing.modify(() => macro.minimizedField.toggle())),
            ContextMenu.subscribe(name, collector => collector.addItems(
                MenuItem.default({label: "Map Parameter"}).setRuntimeChildrenProcedure(parent =>
                    populateMappables(parent, parameter => editing.modify(() => {
                        if (!FxBundler.isMapped(macro.box, parameter.field)) {FxBundler.map(macro.box, parameter.field)}
                    }), field => FxBundler.isMapped(macro.box, field))),
                MenuItem.default({label: "Rename"}).setTriggerProcedure(() => {
                    const {left, top} = name.getBoundingClientRect()
                    rename({clientX: left, clientY: top}).then()
                }),
                MenuItem.default({label: "Delete Macro", separatorBefore: true})
                    .setTriggerProcedure(() => editing.modify(() => macro.box.delete()))))
        )
        return element
    }
    const mappingRow = (mapping: FxBundlerMappingBoxAdapter): HTMLElement => {
        const target: HTMLElement = <label className="target"/>
        const observe = (update: Procedure<void>): Terminable => {
            const targetSubscription = mapping.target.mapOr(parameter => parameter.subscribe(() => update()), Terminable.Empty)
            return Terminable.many(
                mapping.box.min.subscribe(() => update()),
                mapping.box.max.subscribe(() => update()),
                targetSubscription)
        }
        // the value the target reaches with this offset, from where its knob stands
        const print = (offset: number): SamplerValueLabel.Printed => mapping.target.match({
            none: () => SamplerValueLabel.Unavailable,
            some: parameter => {
                const {value, unit} = parameter.stringMapping
                    .x(parameter.valueMapping.y(clamp(parameter.getUnitValue() + offset, 0.0, 1.0)))
                return [value, unit]
            }
        })
        const parse = (text: string): Optional<number> => mapping.target.match({
            none: () => undefined,
            some: parameter => {
                const result = parameter.stringMapping.y(text)
                if (result.type === "unitValue") {return result.value - parameter.getUnitValue()}
                if (result.type === "explicit") {return parameter.valueMapping.x(result.value) - parameter.getUnitValue()}
                return undefined
            }
        })
        const offsetLabel = (name: string, field: Float32Field) => SamplerValueLabel.create(rowLifecycle, editing, observe, {
            name, min: -1.0, max: 1.0, step: 0.01, print, parse,
            get: () => field.getValue(),
            set: value => field.setValue(value)
        })
        const min = offsetLabel("Min", mapping.box.min)
        const max = offsetLabel("Max", mapping.box.max)
        rowLifecycle.ownAll(
            mapping.target.mapOr(parameter => {
                const {box} = parameter.field
                if (!isInstanceOf(box, FxBundlerMacroBox)) {
                    return mapping.catchupAndSubscribeTargetOwner(owner => target.textContent = `${owner} · ${parameter.name}`)
                }
                const names = {bundler: "", macro: ""}
                const update = () => target.textContent = `${names.bundler} · ${names.macro}`
                return Terminable.many(
                    ParameterOwner.catchupAndSubscribeName(project, deviceOf(box), name => {
                        names.bundler = name
                        update()
                    }),
                    box.label.catchupAndSubscribe(field => {
                        names.macro = field.getValue()
                        update()
                    }))
            }, Terminable.Empty),
            TextTooltip.default(target, () => target.textContent ?? "")
        )
        return (
            <div className="mapping">
                {target}{min}{max}
                {remove("Remove mapping", () => mapping.box.delete())}
            </div>
        )
    }
    const addParameterRow = (macro: FxBundlerMacroBoxAdapter): HTMLElement => (
        <div className="add-parameter">
            <MenuButton root={MenuItem.root().setRuntimeChildrenProcedure(parent =>
                populateMappables(parent, parameter => editing.modify(() => {
                    if (!FxBundler.isMapped(macro.box, parameter.field)) {FxBundler.map(macro.box, parameter.field)}
                }), field => FxBundler.isMapped(macro.box, field)))}
                        appearance={{color: Colors.shadow, activeColor: Colors.bright}}>
                <span className="add-label">Add Parameter</span><Icon symbol={IconSymbol.Add}/>
            </MenuButton>
        </div>
    )
    const add: HTMLElement = (
        <MenuButton root={MenuItem.root().setRuntimeChildrenProcedure(parent =>
            populateMappables(parent, parameter => editing.modify(() =>
                FxBundler.map(FxBundler.createMacro(adapter.box), parameter.field)), () => false))}
                    appearance={{color: Colors.green, activeColor: Colors.bright}}>
            <span className="add-label">Add Macro</span><Icon symbol={IconSymbol.Add}/>
        </MenuButton>
    )
    const hint: HTMLElement = <div className="hint">Add a macro to move parameters of the devices above.</div>
    const macroWatchers = lifecycle.own(new Terminator())
    const rebuild = (): void => {
        rowLifecycle.terminate()
        Html.empty(rows)
        const macros = adapter.macros.adapters()
        macros.forEach(macro => {
            rows.appendChild(macroRow(macro))
            if (macro.minimizedField.getValue()) {return}
            macro.mappings.adapters().forEach(mapping => rows.appendChild(mappingRow(mapping)))
            rows.appendChild(addParameterRow(macro))
        })
        if (macros.length === 0) {rows.appendChild(hint)}
        rows.appendChild(<div className="add">{add}</div>)
    }
    const watch = (): void => {
        macroWatchers.terminate()
        adapter.macros.adapters().forEach(macro => macroWatchers.ownAll(
            macro.mappings.subscribe({onAdd: rebuild, onRemove: rebuild, onReorder: rebuild}),
            macro.minimizedField.subscribe(rebuild)))
        rebuild()
    }
    lifecycle.own(adapter.macros.catchupAndSubscribe({onAdd: watch, onRemove: watch, onReorder: watch}))
    if (adapter.macros.adapters().length === 0) {watch()}
    return (
        <div className="macros">
            <div className="label">Macro</div>
            <div className="label value">Min</div>
            <div className="label value">Max</div>
            <div className="label"/>
            <div className="label"/>
            {rows}
        </div>
    )
}
