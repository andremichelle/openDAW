import {Address, BooleanField, Int32Field, StringField} from "@opendaw/lib-box"
import {StringMapping, Terminator, UUID, ValueMapping} from "@opendaw/lib-std"
import {FxBundlerMacroBox} from "@opendaw/studio-boxes"
import {Pointers} from "@opendaw/studio-enums"
import {BoxAdaptersContext} from "../../BoxAdaptersContext"
import {IndexedBoxAdapter, IndexedBoxAdapterCollection} from "../../IndexedBoxAdapterCollection"
import {ParameterAdapterSet} from "../../ParameterAdapterSet"
import {FxBundlerMappingBoxAdapter} from "./FxBundlerMappingBoxAdapter"

// A macro knob of an FX Bundler and its mappings onto parameters inside the bundler.
export class FxBundlerMacroBoxAdapter implements IndexedBoxAdapter {
    readonly #terminator = new Terminator()
    readonly #box: FxBundlerMacroBox
    readonly #mappings: IndexedBoxAdapterCollection<FxBundlerMappingBoxAdapter, Pointers.FxBundlerMapping>
    readonly #parametric: ParameterAdapterSet
    readonly namedParameter // let typescript infer the type

    constructor(context: BoxAdaptersContext, box: FxBundlerMacroBox) {
        this.#box = box
        this.#mappings = this.#terminator.own(IndexedBoxAdapterCollection.create(box.mappings,
            mapping => context.boxAdapters.adapterFor(mapping, FxBundlerMappingBoxAdapter), Pointers.FxBundlerMapping))
        this.#parametric = this.#terminator.own(new ParameterAdapterSet(context))
        this.namedParameter = {
            value: this.#parametric.createParameter(box.value, ValueMapping.unipolar(), StringMapping.percent(), "Value")
        } as const
    }

    get box(): FxBundlerMacroBox {return this.#box}
    get uuid(): UUID.Bytes {return this.#box.address.uuid}
    get address(): Address {return this.#box.address}
    get indexField(): Int32Field {return this.#box.index}
    get labelField(): StringField {return this.#box.label}
    get minimizedField(): BooleanField {return this.#box.minimized}
    get mappings(): IndexedBoxAdapterCollection<FxBundlerMappingBoxAdapter, Pointers.FxBundlerMapping> {return this.#mappings}

    terminate(): void {this.#terminator.terminate()}
}
