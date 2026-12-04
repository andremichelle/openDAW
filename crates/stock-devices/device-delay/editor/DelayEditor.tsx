import css from "./DelayEditor.sass?inline"
import {isDefined} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"

const className = Html.adoptStyleSheet(css, "DelayEditor")

// Delay's controls area: the pre-delays of both sides, the delay, cross, filter and feedback, the LFO and the mix
export default (context: PluginEditorContext): HTMLElement => {
    const {parameters} = context
    const factory = DefaultFactory.of(context)
    const control = (area: string, path: string, name?: string, threshold?: number) => {
        const parameter = parameters.number(path)
        return (
            <div className={Html.buildClassList("control", area)}>
                <h3>{name ?? parameter.name}</h3>
                {factory.parameterLabel(parameter, {guide: isDefined(threshold) ? {snap: {threshold}} : undefined})}
            </div>
        )
    }
    return (
        <div className={className}>
            <div className="outline"/>
            <h3 className="head left">DELAY L</h3>
            <h3 className="head right">DELAY R</h3>
            <section className="lfo"/>
            <section className="delay"/>
            <section className="mix"/>
            {control("pre-sync-left", "preSyncTimeLeft", "sync")}
            {control("pre-millis-left", "preMillisTimeLeft", "millis")}
            {control("pre-sync-right", "preSyncTimeRight", "sync")}
            {control("pre-millis-right", "preMillisTimeRight", "millis")}
            <h3 className="rotated delay">DELAY</h3>
            {control("delay", "delayMusical", "sync")}
            {control("millis", "delayMillis", "millis")}
            {control("cross", "cross")}
            {control("filter", "filter", undefined, 0.5)}
            {control("feedback", "feedback")}
            <h3 className="rotated lfo">LFO</h3>
            {control("lfo-speed", "lfoSpeed", "Speed")}
            {control("lfo-depth", "lfoDepth", "Depth")}
            <h3 className="rotated mix">MIX</h3>
            {control("dry", "dry")}
            {control("wet", "wet")}
        </div>
    )
}
