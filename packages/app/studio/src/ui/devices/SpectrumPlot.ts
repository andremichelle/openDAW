import {int, isDefined, linear, Optional} from "@opendaw/lib-std"
import {gainToDb, LowBandAnalyser} from "@opendaw/lib-dsp"
import {LogScale, Scale} from "@opendaw/studio-core"
import {DisplayPaint} from "@/ui/devices/DisplayPaint"

// The studio's spectrum display (Mastering, Frequency Split), on the frequency axis of 20 Hz to 20 kHz
export namespace SpectrumPlot {
    export const xAxis = new LogScale(20.0, 20_000.0)

    // the analyser's spectrum as a filled curve, the low band analyser's finer bins below its crossover
    export const plot = (context: CanvasRenderingContext2D, xAxis: Scale, yAxis: Scale, spectrum: Float32Array,
                         sampleRate: number, low?: Optional<Float32Array>): void => {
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
        let x0: int = 0 | 0
        let lastEnergy = energyAt(0)
        let currentEnergy = lastEnergy
        const path2D = new Path2D()
        path2D.moveTo(0, (1.0 - yAxis.unitToNorm(gainToDb(lastEnergy))) * height)
        for (let i = 1; i < numBins; ++i) {
            const energy = energyAt(i)
            if (currentEnergy < energy) {
                currentEnergy = energy
            }
            let x1 = (xAxis.unitToNorm(frequencyAt(i)) * width) | 0
            if (x1 > width) {
                i = numBins
                x1 = width
            }
            if (x0 < x1) {
                const xn = x1 - x0
                const scale = 1.0 / xn
                const y1 = yAxis.unitToNorm(gainToDb(lastEnergy))
                const y2 = yAxis.unitToNorm(gainToDb(currentEnergy))
                for (let x = 1; x <= xn; ++x) {
                    path2D.lineTo(x0 + x, (1.0 - linear(y1, y2, x * scale)) * height)
                }
                lastEnergy = currentEnergy
                currentEnergy = 0.0
            }
            x0 = x1
        }
        context.lineWidth = 0.0
        context.fillStyle = DisplayPaint.strokeStyle(0.04)
        context.strokeStyle = DisplayPaint.strokeStyle(0.80)
        context.stroke(path2D)
        path2D.lineTo(width, height)
        path2D.lineTo(0, height)
        path2D.closePath()
        context.fill(path2D)
    }
}
