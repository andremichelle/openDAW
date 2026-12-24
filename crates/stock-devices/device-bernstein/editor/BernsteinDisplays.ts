import {clamp, int} from "@opendaw/lib-std"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {BernsteinResponse} from "./BernsteinResponse"

/** the amber screens: what the filter lets through and the shapes of the envelopes, with what sounds now */
export namespace BernsteinDisplays {
    type Live = Float32Array
    const Lines = "255, 183, 74"
    const [Lowest, Highest] = [20, 20000]
    const Decibels: readonly [number, number] = [-48, 24]
    /** where the device writes the envelopes, the cutoff and more */
    const LiveKey = 0
    const LiveCutoff = 2

    export const filter = (context: PluginEditorContext): HTMLElement => {
        const {lifecycle, parameters, project} = context
        const names = ["filterModel", "cutoff", "resonance", "character", "highPass"]
        const [model, cutoff, resonance, character, highPass] = names.map(name => parameters.number(name))
        const live = {cutoff: 0, loud: 0}
        const display = DefaultFactory.of(context).canvas(({context: paint, width, height, devicePixelRatio}) => {
            const span = Math.log(Highest / Lowest)
            const trace = (at: number, stroke: string, lineWidth: number, fill: boolean) => {
                paint.beginPath()
                for (let x = 0; x <= width; x += devicePixelRatio) {
                    const hertz = Lowest * Math.exp(x / width * span)
                    const thin = hertz / Math.hypot(hertz, highPass.getControlledValue())
                    const gain = BernsteinResponse.gain(model.getControlledValue(), hertz / at, resonance.getControlledValue(), character.getControlledValue()) * thin
                    const decibel = clamp(20 * Math.log10(Math.max(gain, 1e-6)), Decibels[0] - 6, Decibels[1])
                    paint.lineTo(x, height * (Decibels[1] - decibel) / (Decibels[1] - Decibels[0]))
                }
                paint.strokeStyle = stroke
                paint.lineWidth = lineWidth * devicePixelRatio
                paint.stroke()
                if (!fill) {return}
                paint.lineTo(width, height * 1.2)
                paint.lineTo(0, height * 1.2)
                paint.fillStyle = `rgba(${Lines}, 0.12)`
                paint.fill()
            }
            paint.clearRect(0, 0, width, height)
            paint.fillStyle = `rgba(${Lines}, 0.13)`
            for (const hertz of [100, 1000, 10000]) {paint.fillRect(Math.log(hertz / Lowest) / span * width, 0, devicePixelRatio, height)}
            if (live.loud > 0.001) {trace(live.cutoff, `rgba(${Lines}, ${0.25 + live.loud * 0.45})`, 1.5, false)}
            trace(cutoff.getControlledValue(), `rgb(${Lines})`, 2, true)
        })
        lifecycle.ownAll(
            ...[model, cutoff, resonance, character, highPass].map(parameter => parameter.subscribe(display.update)),
            project.floats(LiveKey, (values: Live) => {
                if (values[0] === live.loud && values[LiveCutoff] === live.cutoff) {return}
                live.loud = values[0]
                live.cutoff = values[LiveCutoff]
                display.update()
            })
        )
        return display.element
    }

    /** the envelope of `names` (attack, decay, sustain, release), `slot` is where its value now is written */
    export const envelope = (context: PluginEditorContext, names: readonly [string, string, string, string], slot: int): HTMLElement => {
        const {lifecycle, parameters, project} = context
        const all = names.map(name => parameters.number(name))
        let now = 0
        const display = DefaultFactory.of(context).canvas(({context: paint, width, height, devicePixelRatio}) => {
            const [attack, decay, sustain, release] = all.map(parameter => parameter.getControlledUnitValue())
            const [low, high] = [height - 3 * devicePixelRatio, 5 * devicePixelRatio]
            const y = (value: number) => low + (high - low) * value
            // the widest times fill the screen
            const [top, held, end] = [attack * 0.3, attack * 0.3 + decay * 0.3, attack * 0.3 + decay * 0.3 + 0.1].map(part => part * width + devicePixelRatio)
            const last = end + release * 0.29 * width
            paint.clearRect(0, 0, width, height)
            paint.beginPath()
            paint.moveTo(devicePixelRatio, y(0))
            paint.quadraticCurveTo(devicePixelRatio + (top - devicePixelRatio) * 0.4, y(0.7), top, y(1))
            paint.quadraticCurveTo(top + (held - top) * 0.25, y(sustain), held, y(sustain))
            paint.lineTo(end, y(sustain))
            paint.quadraticCurveTo(end + (last - end) * 0.25, y(0), last, y(0))
            paint.strokeStyle = `rgb(${Lines})`
            paint.lineWidth = 2 * devicePixelRatio
            paint.stroke()
            paint.fillStyle = `rgba(${Lines}, 0.12)`
            paint.fill()
            paint.fillStyle = `rgba(${Lines}, 0.8)`
            paint.fillRect(width - 5 * devicePixelRatio, y(now), 3 * devicePixelRatio, y(0) - y(now))
        })
        lifecycle.ownAll(
            ...all.map(parameter => parameter.subscribe(display.update)),
            project.floats(LiveKey, (values: Live) => {
                if (values[slot] === now) {return}
                now = values[slot]
                display.update()
            })
        )
        return display.element
    }
}
