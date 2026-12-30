export namespace EngineStartReport {
    export const isKnown = (optionsLost: boolean, userAgent: string): boolean =>
        optionsLost && /\bChrome\/144\./.test(userAgent)
}
