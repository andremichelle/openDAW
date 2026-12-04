import css from "./SidechainButton.sass?inline"
import {createElement} from "@opendaw/lib-jsx"
import {Editing, isDefined, Option, Provider} from "@opendaw/lib-std"
import {Address, PointerField, StringField} from "@opendaw/lib-box"
import {Html} from "@opendaw/lib-dom"
import {Colors, IconSymbol, Pointers} from "@opendaw/studio-enums"
import {
    AudioEffectCompositeCellBoxAdapter, AudioFxBundlerDeviceBoxAdapter, DeviceHost, FxBundler, LabeledAudioOutput, RootBoxAdapter
} from "@opendaw/studio-adapters"
import {MenuItem} from "@opendaw/studio-core"
import {MenuButton} from "@/ui/components/MenuButton"

const className = Html.adoptStyleSheet(css, "SidechainButton")

type Construct = {
    editing: Editing
    rootBoxAdapter: RootBoxAdapter
    sideChain: PointerField<Pointers.SideChain>
    // The host of the device this button configures, so the picker can offer the INPUT of any composite this
    // device sits inside — a source only its OWN nested devices should be able to tap.
    deviceHost?: DeviceHost
}

export const SidechainButton = (construct: Construct) => {
    const {sideChain} = construct
    return (
        <MenuButton onInit={button => {
            button.classList.add(className)
            sideChain.catchupAndSubscribe(pointer =>
                button.classList.toggle("has-source", pointer.nonEmpty()))
        }} root={MenuItem.root().setRuntimeChildrenProcedure(parent => populateSidechainMenu(parent, construct))}
                    appearance={{tinyTriangle: true}}>Sidechain</MenuButton>
    )
}

type EnclosingInput = { readonly labelField: StringField, readonly address: Address }

// The input of every composite and audio bundler this device is nested inside, innermost first. A device in
// entry A of composite C may sidechain off C's INPUT (the signal entering C), and off an OUTER one's input.
const enclosingInputsOf = (host: DeviceHost): ReadonlyArray<EnclosingInput> => {
    if (host instanceof AudioFxBundlerDeviceBoxAdapter) {
        return [{labelField: host.labelField, address: host.inputTapField.address}, ...enclosingInputsOf(host.deviceHost())]
    }
    if (FxBundler.isBundler(host)) {return enclosingInputsOf(host.deviceHost())}
    return host.asCompositeCell().mapOr(cell => host instanceof AudioEffectCompositeCellBoxAdapter
        ? [{labelField: host.compositeDevice().labelField, address: host.compositeDevice().inputField.address},
            ...enclosingInputsOf(cell.deviceHost())]
        : enclosingInputsOf(cell.deviceHost()), [])
}

// The label of the source a sidechain pointer targets, as the picker names it ("" when unset or unknown)
export const resolveSidechainLabel = (sideChain: PointerField<Pointers.SideChain>,
                                      rootBoxAdapter: RootBoxAdapter, deviceHost?: DeviceHost): string =>
    sideChain.targetAddress.mapOr(address => {
        const find = (outputs: Iterable<LabeledAudioOutput>): Option<string> => {
            for (const output of outputs) {
                if (output.address.equals(address)) {return Option.wrap(output.label)}
                const nested = output.children().flatMap(children => find(children))
                if (nested.nonEmpty()) {return nested}
            }
            return Option.None
        }
        const enclosing = (isDefined(deviceHost) ? enclosingInputsOf(deviceHost) : [])
            .find(entry => entry.address.equals(address))
        return isDefined(enclosing)
            ? `${enclosing.labelField.getValue()} Input`
            : find(rootBoxAdapter.labeledAudioOutputs()).unwrapOrElse("")
    }, "")

// The sources a sidechain pointer can listen to, in menu order: the enclosing composites' inputs, every track's outputs
export type SidechainSource =
    | { readonly type: "header", readonly label: string, readonly color: keyof typeof Colors }
    | { readonly type: "group", readonly label: string, readonly children: Provider<ReadonlyArray<SidechainSource>> }
    | { readonly type: "source", readonly label: string, readonly address: Address }

export const sidechainSources = (rootBoxAdapter: RootBoxAdapter, deviceHost?: DeviceHost): ReadonlyArray<SidechainSource> => {
    // the children are read again on every visit, an output gives them as a generator that runs once
    const sourceOf = (output: LabeledAudioOutput): SidechainSource => output.children().nonEmpty()
        ? {type: "group", label: output.label, children: () => output.children().mapOr(children => Array.from(children, sourceOf), [])}
        : {type: "source", label: output.label, address: output.address}
    // Scoped source: the input of each composite this device is inside, offered only to its own devices
    const inputs = isDefined(deviceHost) ? enclosingInputsOf(deviceHost) : []
    return [
        ...(inputs.length > 0 ? [{type: "header", label: "Composite Input", color: "blue"} as const] : []),
        ...inputs.map(({labelField, address}): SidechainSource => ({type: "source", label: `${labelField.getValue()} Input`, address})),
        {type: "header", label: "Tracks", color: "orange"},
        ...Array.from(rootBoxAdapter.labeledAudioOutputs(), output => sourceOf(output))
    ]
}

// The source picker of a sidechain pointer: remove, then the sources
export const populateSidechainMenu = (parent: MenuItem, {sideChain, rootBoxAdapter, editing, deviceHost}: Construct): void => {
    const isSelected = (address: Address) =>
        sideChain.targetAddress.mapOr(other => other.equals(address), false)
    const itemOf = (source: SidechainSource): MenuItem => {
        switch (source.type) {
            case "header":
                return MenuItem.header({label: source.label, icon: IconSymbol.OpenDAW, color: Colors[source.color]})
            case "group":
                return MenuItem.default({label: source.label})
                    .setRuntimeChildrenProcedure(subParent => source.children().forEach(child => subParent.addMenuItem(itemOf(child))))
            case "source":
                return MenuItem.default({label: source.label, checked: isSelected(source.address)})
                    .setTriggerProcedure(() => editing.modify(() => sideChain.targetAddress = Option.wrap(source.address)))
        }
    }
    sideChain.targetAddress.ifSome(() =>
        parent.addMenuItem(MenuItem.default({label: "Remove Sidechain"})
            .setTriggerProcedure(() => editing.modify(() =>
                sideChain.targetAddress = Option.None))))
    sidechainSources(rootBoxAdapter, deviceHost).forEach(source => parent.addMenuItem(itemOf(source)))
}
