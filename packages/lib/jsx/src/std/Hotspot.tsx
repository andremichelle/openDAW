import {Exec, Provider} from "@opendaw/lib-std"
import {createElement, replaceChildren} from "../create-element"
import {DomElement, JsxValue} from "../types"
import {Inject} from "../inject"

export type HotspotUpdater = { update: Exec }
export type HotSpotProps = { render: Provider<JsxValue>, ref: Inject.Ref<HotspotUpdater> }

/** @deprecated Keep the container as a const and call replaceChildren on it. */
export const Hotspot = ({render, ref}: HotSpotProps) => {
    const contents: DomElement = <div style={{display: "contents"}}/>
    replaceChildren(contents, render())
    ref.addTarget({update: () => replaceChildren(contents, render())})
    return contents
}