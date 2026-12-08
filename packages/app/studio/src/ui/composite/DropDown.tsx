import {Func, isDefined, Lifecycle, MutableObservableValue, Predicate, Procedure, Provider} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {MenuItem} from "@opendaw/studio-core"
import {Appearance, DropDown as HouseDropDown} from "@opendaw/plugin-ui"
import {MenuToggle} from "@/ui/components/MenuToggle"

type Construct<T> = {
    lifecycle: Lifecycle
    owner: MutableObservableValue<T>
    provider: Provider<Iterable<T>>
    mapping: Func<T, string>
    appearance?: Appearance
    width?: string
    // further items above the values, e.g. actions that are no value
    head?: Procedure<MenuItem>
    // further items below the values, e.g. actions that are no value
    extra?: Procedure<MenuItem>
    // values listed but not choosable
    selectable?: Predicate<T>
}

export const DropDown = <T, >({lifecycle, owner, provider, mapping, appearance, width, head, extra, selectable}: Construct<T>) => {
    const root = MenuItem.root().setRuntimeChildrenProcedure(parent => {
        head?.(parent)
        let first = true
        for (const value of provider()) {
            parent.addMenuItem(MenuItem.default({
                label: mapping(value),
                separatorBefore: first && isDefined(head),
                checked: value === owner.getValue(),
                selectable: selectable?.(value) ?? true
            }).setTriggerProcedure(() => owner.setValue(value)))
            first = false
        }
        extra?.(parent)
    })
    return (
        <HouseDropDown lifecycle={lifecycle} owner={owner} mapping={mapping} appearance={appearance} width={width}
                       menu={button => MenuToggle.install(button, root)}/>
    )
}
