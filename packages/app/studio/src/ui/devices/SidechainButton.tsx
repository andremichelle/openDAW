import css from "./SidechainButton.sass?inline"
import {createElement} from "@opendaw/lib-jsx"
import {Editing, isDefined, Option} from "@opendaw/lib-std"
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

// The source picker of a sidechain pointer: remove, the enclosing composites' inputs, every track's outputs
export const populateSidechainMenu = (parent: MenuItem, {sideChain, rootBoxAdapter, editing, deviceHost}: Construct): void => {
    const isSelected = (address: Address) =>
        sideChain.targetAddress.mapOr(other => other.equals(address), false)
    const enclosingInputs = (): ReadonlyArray<EnclosingInput> =>
        isDefined(deviceHost) ? enclosingInputsOf(deviceHost) : []
    const createSelectableItem = (output: LabeledAudioOutput): MenuItem => {
        if (output.children().nonEmpty()) {
            return MenuItem.default({label: output.label})
                .setRuntimeChildrenProcedure(subParent =>
                    output.children().ifSome(children => {
                        for (const child of children) {
                            subParent.addMenuItem(createSelectableItem(child))
                        }
                    }))
        }
        return MenuItem.default({
            label: output.label,
            checked: isSelected(output.address)
        }).setTriggerProcedure(() => editing.modify(() =>
            sideChain.targetAddress = Option.wrap(output.address)))
    }
    sideChain.targetAddress.ifSome(() =>
        parent.addMenuItem(MenuItem.default({label: "Remove Sidechain"})
            .setTriggerProcedure(() => editing.modify(() =>
                sideChain.targetAddress = Option.None))))
    // Scoped source: the input of each composite this device is inside. Offered ONLY here, so a device
    // outside the composite never sees it — the whole point of the input tap (its buffer identity survives
    // replacing the plugin before the composite, so the detection follows the live input).
    const inputs = enclosingInputs()
    if (inputs.length > 0) {
        parent.addMenuItem(MenuItem.header({label: "Composite Input", icon: IconSymbol.OpenDAW, color: Colors.blue}))
        for (const {labelField, address} of inputs) {
            parent.addMenuItem(MenuItem.default({
                label: `${labelField.getValue()} Input`,
                checked: isSelected(address)
            }).setTriggerProcedure(() => editing.modify(() =>
                sideChain.targetAddress = Option.wrap(address))))
        }
    }
    parent.addMenuItem(MenuItem.header({label: "Tracks", icon: IconSymbol.OpenDAW, color: Colors.orange}))
    for (const output of rootBoxAdapter.labeledAudioOutputs()) {
        parent.addMenuItem(createSelectableItem(output))
    }
}
