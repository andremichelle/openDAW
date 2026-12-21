import css from "./SampleDropZone.sass?inline"
import {isDefined, Optional, Procedure} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import {IconSymbol} from "@opendaw/studio-enums"
import {Icon} from "@opendaw/studio-icons"

const className = Html.adoptStyleSheet(css, "SampleDropZone")

// The house drop zone of a sample: the waveform icon, the sample's name below it, orange while it fails to load
export namespace SampleDropZone {
    export type View = {
        readonly element: HTMLElement
        readonly sample: Procedure<Optional<string>>
        readonly error: Procedure<boolean>
    }

    export const create = (): View => {
        const element: HTMLElement = (
            <div className={className}>
                <Icon symbol={IconSymbol.Waveform}/>
            </div>
        )
        return {
            element,
            sample: name => isDefined(name) ? element.setAttribute("sample", name) : element.removeAttribute("sample"),
            error: failed => element.classList.toggle("error", failed)
        }
    }
}
