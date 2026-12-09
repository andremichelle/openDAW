// Corrode's modes and its band's width as the filter's Q, shared by the editor and its display
export namespace Corrode {
    export const Modes: ReadonlyArray<string> = ["Noise", "Wide Noise", "Sine"]
    export const SineMode = 2

    export const widthToQ = (octaves: number): number => {
        const ratio = Math.pow(2.0, octaves)
        return Math.sqrt(ratio) / (ratio - 1.0)
    }
}
