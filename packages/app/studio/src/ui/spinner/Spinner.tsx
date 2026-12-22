import css from "./Spinner.sass?inline"
import {Html} from "@opendaw/lib-dom"
import {createElement} from "@opendaw/lib-jsx"

const className = Html.adoptStyleSheet(css, "Spinner")

export const Spinner = () => (
    <svg classList={className} viewBox="0 0 24 24">
        <path d="M12 3a9 9 0 1 1-9 9"/>
    </svg>
)
