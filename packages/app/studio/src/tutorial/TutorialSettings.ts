import {Exec, isDefined, MutableObservableValue, Provider} from "@opendaw/lib-std"
import {DeviceBrowserTarget} from "./TutorialTargets"

type Change = { readonly isUntouched: Provider<boolean>, readonly restore: Exec }

// what a tutorial changes in the studio, to take it back at the end
export class TutorialSettings {
    readonly #changes: Map<object, Change>

    constructor() {this.#changes = new Map()}

    set<T>(model: MutableObservableValue<T>, value: T): void {
        const known = this.#changes.get(model)
        const before = model.getValue()
        const restore: Exec = isDefined(known) ? known.restore : () => model.setValue(before)
        model.setValue(value)
        this.#changes.set(model, {isUntouched: () => model.getValue() === value, restore})
    }

    // takes back everything that hides entries
    showAll({filters, tagName, searchText}: DeviceBrowserTarget): void {
        filters.forEach(model => this.set(model, true))
        this.set(tagName, "")
        this.set(searchText, "")
    }

    // a setting that was changed by someone else since then stays
    restore(): void {
        const changes = [...this.#changes.values()]
        this.#changes.clear()
        changes.filter(({isUntouched}) => isUntouched()).forEach(({restore}) => restore())
    }
}
