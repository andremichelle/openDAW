/** what a player calls into the tube, each is a stone to press, the first is number 1 for the device */
export namespace DidgeridooCalls {
    export type Call = { readonly name: string, readonly x: number, readonly y: number }

    export const Radius = 58
    export const All: ReadonlyArray<Call> = [
        {name: "Dingo", x: 640, y: 512}, {name: "Kookaburra", x: 786, y: 512}, {name: "Frosch", x: 932, y: 512}, {name: "Horn", x: 1078, y: 512}
    ]
    /** the circle that shapes the mouth */
    export const Mouth = {x: 270, y: 330, radius: 200} as const
}
