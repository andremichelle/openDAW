import {int, Option, Provider} from "@opendaw/lib-std"
import type {PluginEditorContext} from "@opendaw/studio-adapters"

/** clearing again what is already clear brings it back */
export class MachineClears {
    readonly #context: PluginEditorContext
    readonly #cleared: Map<string, Provider<void>> = new Map()

    constructor(context: PluginEditorContext) {this.#context = context}

    clear(name: string, values: ReadonlyArray<int>, empty: ReadonlyArray<int>, set: (values: ReadonlyArray<int>) => void): void {
        const {edit} = this.#context
        if (values.every((value, index) => value === empty[index])) {
            Option.wrap(this.#cleared.get(name)).ifSome(restore => edit(restore))
            this.#cleared.delete(name)
        } else {
            this.#cleared.set(name, () => set(values))
            edit(() => set(empty))
        }
    }

    forget(): void {this.#cleared.clear()}
}
