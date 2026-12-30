export namespace DefaultTrackHeight {
    export const of = (within: Element): number => {
        const rootFontSize = parseFloat(getComputedStyle(within.ownerDocument.documentElement).fontSize)
        return parseFloat(getComputedStyle(within).getPropertyValue("--track-min-height")) * rootFontSize
    }
}
