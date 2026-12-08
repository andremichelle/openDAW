import {int, isDefined, isNull, linear, Nullable, Optional} from "@opendaw/lib-std"
import {gainToDb, LowBandAnalyser} from "@opendaw/lib-dsp"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {Bell, BellParameters, CurveRenderer, HighPass, HighShelf, LowPass, LowShelf, Parameters, PassParameters, ShelfParameters} from "./Curves"
import {ColorSets, curveSampleRate} from "./constants"
import {Scale} from "./Scales"
import {UnitPainter} from "./UnitPainter"

export namespace Renderer {
    export const plotSpectrum = (context: CanvasRenderingContext2D,
                                 xAxis: Scale,
                                 yAxis: Scale,
                                 theme: PluginEditorContext.Theme,
                                 spectrum: Float32Array,
                                 sampleRate: number,
                                 low?: Optional<Float32Array>) => {
        const {canvas} = context
        const freqStep = sampleRate / (spectrum.length << 1)
        const lowStep = LowBandAnalyser.binWidth(sampleRate)
        const firstLowBin = isDefined(low) ? Math.ceil(20.0 / lowStep) : 0
        const numLowBins = isDefined(low) ? Math.ceil(LowBandAnalyser.CROSSOVER / lowStep) - firstLowBin : 0
        const firstBin = isDefined(low) ? Math.ceil(LowBandAnalyser.CROSSOVER / freqStep) : 0
        const numBins = numLowBins + spectrum.length - firstBin
        const energyAt = (index: int): number => isDefined(low) && index < numLowBins
            ? low[firstLowBin + index] : spectrum[firstBin + index - numLowBins]
        const frequencyAt = (index: int): number => index < numLowBins
            ? (firstLowBin + index) * lowStep : (firstBin + index - numLowBins) * freqStep
        const width = canvas.width = canvas.clientWidth * devicePixelRatio
        const height = canvas.height = canvas.clientHeight * devicePixelRatio
        const walk: { x0: int, lastEnergy: number, currentEnergy: number } = {x0: 0, lastEnergy: energyAt(0), currentEnergy: energyAt(0)}
        const path2D = new Path2D()
        path2D.moveTo(0, (1.0 - yAxis.unitToNorm(gainToDb(walk.lastEnergy))) * height)
        for (let i = 1; i < numBins; ++i) {
            const energy = energyAt(i)
            if (walk.currentEnergy < energy) {
                walk.currentEnergy = energy
            }
            const unclipped = (xAxis.unitToNorm(frequencyAt(i)) * width) | 0
            const x1 = Math.min(unclipped, width)
            if (unclipped > width) {
                i = numBins
            }
            if (walk.x0 < x1) {
                const xn = x1 - walk.x0
                const scale = 1.0 / xn
                const y1 = yAxis.unitToNorm(gainToDb(walk.lastEnergy))
                const y2 = yAxis.unitToNorm(gainToDb(walk.currentEnergy))
                for (let x = 1; x <= xn; ++x) {
                    path2D.lineTo(walk.x0 + x, (1.0 - linear(y1, y2, x * scale)) * height)
                }
                walk.lastEnergy = walk.currentEnergy
                walk.currentEnergy = 0.0
            }
            walk.x0 = x1
        }
        context.lineWidth = 0.0
        context.fillStyle = theme.display(0.04)
        context.strokeStyle = theme.display(0.80)
        context.stroke(path2D)
        path2D.lineTo(width, height)
        path2D.lineTo(0, height)
        path2D.closePath()
        context.fill(path2D)
    }

    export const createCurveRenderer = (editor: PluginEditorContext,
                                        xAxis: Scale,
                                        yAxis: Scale): HTMLCanvasElement => {
        const {lifecycle, parameters} = editor
        const band = (name: string): Parameters => ({
            enabled: parameters.boolean(`${name}.enabled`),
            frequency: parameters.number(`${name}.frequency`)
        })
        const pass = (name: string): PassParameters => ({...band(name), order: parameters.number(`${name}.order`), q: parameters.number(`${name}.q`)})
        const shelf = (name: string): ShelfParameters => ({...band(name), gain: parameters.number(`${name}.gain`)})
        const bell = (name: string): BellParameters => ({...band(name), gain: parameters.number(`${name}.gain`), q: parameters.number(`${name}.q`)})
        const renderers: ReadonlyArray<CurveRenderer> = [
            new HighPass(pass("highPass"), ColorSets[0], curveSampleRate),
            new LowShelf(shelf("lowShelf"), ColorSets[1], curveSampleRate),
            new Bell(bell("lowBell"), ColorSets[2], curveSampleRate),
            new Bell(bell("midBell"), ColorSets[3], curveSampleRate),
            new Bell(bell("highBell"), ColorSets[4], curveSampleRate),
            new HighShelf(shelf("highShelf"), ColorSets[5], curveSampleRate),
            new LowPass(pass("lowPass"), ColorSets[6], curveSampleRate)
        ]
        const state: { responseArrays: Nullable<[Float32Array, Float32Array, Float32Array]> } = {responseArrays: null}
        const canvasPainter = new UnitPainter(DefaultFactory.of(editor), xAxis, yAxis, painter => {
            if (isNull(state.responseArrays) || state.responseArrays[0].length !== painter.actualWidth) {
                const n = Math.ceil(painter.actualWidth)
                state.responseArrays = [new Float32Array(n), new Float32Array(n), new Float32Array(n)]
                const frequencies = state.responseArrays[0]
                for (let i = 0; i < n; i++) {
                    frequencies[i] = xAxis.normToUnit(i / (n - 1)) / curveSampleRate
                }
            }
            const context = painter.context
            context.lineWidth = 1
            context.globalCompositeOperation = "lighten"
            const [frequencies, phaseResponse, totalResponse] = state.responseArrays
            totalResponse.fill(0.0)
            if (painter.isResized) {
                renderers.forEach(renderer => renderer.onResize())
            }
            renderers.forEach(renderer => renderer.update(painter, frequencies, phaseResponse, totalResponse))
            context.strokeStyle = "rgba(255, 255, 255, 0.5)"
            const curve = new Path2D()
            for (let x = 0; x < totalResponse.length; x++) {
                const y = Math.round(painter.unitToY(totalResponse[x])) - 0.5
                if (x === 0) {curve.moveTo(x, y)} else {curve.lineTo(x, y)}
            }
            context.stroke(curve)
        })
        lifecycle.ownAll(...renderers, ...renderers.map(renderer => renderer.subscribe(() => canvasPainter.requestUpdate())))
        return canvasPainter.element
    }
}
