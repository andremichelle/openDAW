import {PluginCatalogue} from "@opendaw/studio-adapters"
import {
    SpielwerkDeviceBox,
    UnknownMidiEffectDeviceBox,
    WclapMidiEffectBox,
    MidiFxBundlerBox
} from "@opendaw/studio-boxes"
import {Box, EffectDeviceSchemaBox} from "@opendaw/lib-box"
import {asInstanceOf, bipolar, float, int, Nullable, panic, unitValue} from "@opendaw/lib-std"
import {Guard} from "../Guard"
import {
    AnyAudioUnit,
    AnyGroove,
    MIDIEffects,
    DeepPartial,
    ScriptParameter,
    ScriptSample,
    SpielwerkEffect, UnsupportedMIDIEffect,
    AnyMIDIEffect, FxBundlerMacro, MIDIFxBundlerEffect
} from "../../Api"
import {Context} from "../Context"
import {EffectChain, EffectDeviceBox, EffectFacade} from "./EffectChain"
import {DeviceBoxes} from "./DeviceBoxes"
import {FxBundlerMacros} from "./FxBundlerMacros"
import {Facades} from "../Facades"
import {Facade, Props} from "../Common"
import {GrooveImpls} from "../Grooves"
import {ScriptSupport} from "./ScriptDevices"
import {MIDIEffectBox} from "./DeviceBoxes"
import {AnyPluginMIDIEffectImpl, PluginMIDIEffectImpls} from "./PluginMIDIEffectImpls"
import {PluginMIDIEffectImpl} from "./PluginMIDIEffectImpl"

export abstract class MIDIEffectFacade<B extends EffectDeviceBox = EffectDeviceBox> extends EffectFacade<B> {
    abstract readonly key: keyof MIDIEffects | UnsupportedMIDIEffect["key"]
    get audioUnit(): AnyAudioUnit {return Facades.audioUnitOf(this.context, this.box)}
}

export type AnyMIDIEffectImpl = AnyPluginMIDIEffectImpl | SpielwerkEffectImpl | MIDIFxBundlerImpl | UnsupportedMIDIEffectImpl

type UnsupportedMIDIEffectBox = WclapMidiEffectBox | UnknownMidiEffectDeviceBox

export class UnsupportedMIDIEffectImpl extends MIDIEffectFacade<UnsupportedMIDIEffectBox> implements UnsupportedMIDIEffect {
    readonly key: UnsupportedMIDIEffect["key"]

    constructor(context: Context, box: UnsupportedMIDIEffectBox) {
        super(context, box)
        this.key = box instanceof WclapMidiEffectBox ? "WebCLAP" : "Unknown"
    }
}

export class SpielwerkEffectImpl extends MIDIEffectFacade<SpielwerkDeviceBox> implements SpielwerkEffect {
    readonly key = "Spielwerk" as const
    readonly #script: ScriptSupport

    constructor(context: Context, box: SpielwerkDeviceBox) {
        super(context, box)
        this.#script = new ScriptSupport(context, box, "spielwerk")
    }

    get code(): string {return this.#script.code}
    set code(source: string) {this.#script.code = source}
    get parameters(): ReadonlyArray<ScriptParameter> {return this.#script.parameters}
    get samples(): ReadonlyArray<ScriptSample> {return this.#script.samples}
    parameter(label: string): ScriptParameter {return this.#script.parameter(label)}
    sample(label: string): ScriptSample {return this.#script.sample(label)}
}

export class MIDIFxBundlerImpl extends MIDIEffectFacade<MidiFxBundlerBox> implements MIDIFxBundlerEffect {
    readonly key = "FxBundler" as const
    readonly #chain: EffectChain<AnyMIDIEffectImpl>

    constructor(context: Context, box: MidiFxBundlerBox) {
        super(context, box)
        this.#chain = new EffectChain<AnyMIDIEffectImpl>(context, box.midiEffects, box => MIDIEffectImpls.wrap(context, box))
    }

    get midiEffects(): ReadonlyArray<AnyMIDIEffect> {return this.#chain.list()}
    get macros(): ReadonlyArray<FxBundlerMacro> {return FxBundlerMacros.list(this.context, this.box)}

    addMIDIEffect<K extends keyof MIDIEffects>(key: K, props?: DeepPartial<MIDIEffects[K]>, index?: int): MIDIEffects[K] {
        Guard.oneOf(key, Object.keys(DeviceBoxes.MIDIEffectLabels), "key")
        return this.#chain.add(at => DeviceBoxes.createMIDIEffect(this.context.boxGraph, key, this.box.midiEffects, at),
            props, index) as unknown as MIDIEffects[K]
    }

    addMacro(props?: Partial<Pick<FxBundlerMacro, "label" | "value">>): FxBundlerMacro {
        return FxBundlerMacros.add(this.context, this.box, props)
    }
}

export namespace MIDIEffectImpls {
    export const wrap = (context: Context, box: Box): AnyMIDIEffectImpl => context.facade(box, () => {
        if (box instanceof EffectDeviceSchemaBox) {
            const plugin = PluginMIDIEffectImpls.create(context, box, each => Facades.audioUnitOf(context, each))
            if (plugin.nonEmpty()) {return plugin.unwrap()}
            const added = PluginCatalogue.byBoxType(box.name)
            if (added.nonEmpty()) {
                return new PluginMIDIEffectImpl(context, box, added.unwrap().key, each => Facades.audioUnitOf(context, each))
            }
        }
        if (box instanceof SpielwerkDeviceBox) {return new SpielwerkEffectImpl(context, box)}
        if (box instanceof MidiFxBundlerBox) {return new MIDIFxBundlerImpl(context, box)}
        if (MIDIEffectImpls.isUnsupportedBox(box)) {return new UnsupportedMIDIEffectImpl(context, box)}
        return panic(`${box.name} is not a supported midi-effect`)
    }) as AnyMIDIEffectImpl

    export const isBox = (box: Box): box is MIDIEffectBox =>
        (box instanceof EffectDeviceSchemaBox && box.tags.deviceType === "midi-effect")
        || box instanceof SpielwerkDeviceBox || box instanceof MidiFxBundlerBox

    export const isUnsupportedBox = (box: Box): box is UnsupportedMIDIEffectBox =>
        box instanceof WclapMidiEffectBox || box instanceof UnknownMidiEffectDeviceBox
}
