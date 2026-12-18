export type FftTwiddles = {readonly cos: Float32Array, readonly sin: Float32Array}

export const buildHannWindow = (size: number): Float32Array => {
    const window = new Float32Array(size)
    for (let index = 0; index < size; index++) {
        window[index] = 0.5 - 0.5 * Math.cos((2 * Math.PI * index) / size)
    }
    return window
}

export const buildFftTwiddles = (n: number): FftTwiddles => {
    const half = n / 2
    const cos = new Float32Array(half)
    const sin = new Float32Array(half)
    for (let index = 0; index < half; index++) {
        const angle = -2 * Math.PI * index / n
        cos[index] = Math.cos(angle)
        sin[index] = Math.sin(angle)
    }
    return {cos, sin}
}

export const buildBitReverseTable = (n: number): Uint32Array => {
    const table = new Uint32Array(n)
    const bits = Math.log2(n) | 0
    for (let index = 0; index < n; index++) {
        let rev = 0
        let value = index
        for (let bit = 0; bit < bits; bit++) {
            rev = (rev << 1) | (value & 1)
            value >>= 1
        }
        table[index] = rev
    }
    return table
}

export const fftInPlace = (
    real: Float32Array,
    imag: Float32Array,
    n: number,
    twiddles: FftTwiddles,
    bitRev: Uint32Array
): void => {
    for (let index = 0; index < n; index++) {
        const j = bitRev[index]
        if (j > index) {
            const tmpR = real[index]; real[index] = real[j]; real[j] = tmpR
            const tmpI = imag[index]; imag[index] = imag[j]; imag[j] = tmpI
        }
    }
    for (let size = 2; size <= n; size <<= 1) {
        const half = size >> 1
        const step = n / size
        for (let start = 0; start < n; start += size) {
            for (let pairIndex = 0; pairIndex < half; pairIndex++) {
                const tIdx = pairIndex * step
                const wR = twiddles.cos[tIdx]
                const wI = twiddles.sin[tIdx]
                const idxEven = start + pairIndex
                const idxOdd = start + pairIndex + half
                const eR = real[idxEven]
                const eI = imag[idxEven]
                const oR = real[idxOdd]
                const oI = imag[idxOdd]
                const tR = wR * oR - wI * oI
                const tI = wR * oI + wI * oR
                real[idxEven] = eR + tR
                imag[idxEven] = eI + tI
                real[idxOdd] = eR - tR
                imag[idxOdd] = eI - tI
            }
        }
    }
}

export const ifftInPlace = (
    real: Float32Array,
    imag: Float32Array,
    n: number,
    twiddles: FftTwiddles,
    bitRev: Uint32Array
): void => {
    for (let index = 0; index < n; index++) {imag[index] = -imag[index]}
    fftInPlace(real, imag, n, twiddles, bitRev)
    const invN = 1 / n
    for (let index = 0; index < n; index++) {
        real[index] = real[index] * invN
        imag[index] = -imag[index] * invN
    }
}

export const padReflect1d = (signal: Float32Array, padLeft: number, padRight: number): Float32Array => {
    const N = signal.length
    const out = new Float32Array(padLeft + N + padRight)
    out.set(signal, padLeft)
    for (let index = 0; index < padLeft; index++) {
        out[padLeft - 1 - index] = signal[index + 1]
    }
    for (let index = 0; index < padRight; index++) {
        out[padLeft + N + index] = signal[N - 2 - index]
    }
    return out
}
