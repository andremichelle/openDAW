import css from "./MemberName.sass?inline"
import {Html} from "@opendaw/lib-dom"
import {createElement} from "@opendaw/lib-jsx"

const className = Html.adoptStyleSheet(css, "MemberName")

type Construct = {
    name: string
    color: string
}

export const MemberName = ({name, color}: Construct) => (
    <span className={className} onInit={element => element.style.setProperty("--person-mark", color)}>{name}</span>
)
