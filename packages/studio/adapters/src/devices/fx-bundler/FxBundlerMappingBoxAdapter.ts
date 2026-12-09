import {Address, Int32Field} from "@opendaw/lib-box"
import {Observer, Option, Subscription, Terminable, UUID} from "@opendaw/lib-std"
import {FxBundlerMappingBox} from "@opendaw/studio-boxes"
import {BoxAdaptersContext} from "../../BoxAdaptersContext"
import {IndexedBoxAdapter} from "../../IndexedBoxAdapterCollection"
import {AutomatableParameterFieldAdapter} from "../../AutomatableParameterFieldAdapter"
import {ParameterOwner} from "../../ParameterOwner"

// One mapping of a bundler macro: it offsets its target by `min + (max - min) * macro value` (normalized).
export class FxBundlerMappingBoxAdapter implements IndexedBoxAdapter {
    readonly #context: BoxAdaptersContext
    readonly #box: FxBundlerMappingBox

    constructor(context: BoxAdaptersContext, box: FxBundlerMappingBox) {
        this.#context = context
        this.#box = box
    }

    get box(): FxBundlerMappingBox {return this.#box}
    get uuid(): UUID.Bytes {return this.#box.address.uuid}
    get address(): Address {return this.#box.address}
    get indexField(): Int32Field {return this.#box.index}

    // `None` while the target field has no registered parameter adapter yet
    get target(): Option<AutomatableParameterFieldAdapter> {
        return this.#box.target.targetVertex.flatMap(vertex => this.#context.parameterFieldAdapters.opt(vertex.address))
    }

    // the name of the device the target belongs to, kept current
    catchupAndSubscribeTargetOwner(observer: Observer<string>): Subscription {
        const vertex = this.#box.target.targetVertex
        if (vertex.isEmpty()) {
            observer("")
            return Terminable.Empty
        }
        return ParameterOwner.catchupAndSubscribeName(this.#context, vertex.unwrap(), observer)
    }

    terminate(): void {}
}
