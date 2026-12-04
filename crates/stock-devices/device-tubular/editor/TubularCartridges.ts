import {isRecord, Option, panic} from "@opendaw/lib-std"
import {Dx7Sysex, Dx7Voice} from "./Dx7Sysex"

// The DX7 cartridges the studio serves (/tubular): the index lists each cartridge's name and credits, every .syx is
// fetched and decoded once (37 × 4 KB), so the menus can build synchronously from `loaded`
export type TubularCartridge = {
    readonly name: string
    readonly file: string
    readonly author: string
    readonly license: string
    readonly credit?: string
    readonly source: string
    readonly voices: ReadonlyArray<Dx7Voice>
}

export namespace TubularCartridges {
    const Root = "/tubular"
    const state: { loading: Option<Promise<ReadonlyArray<TubularCartridge>>>, loaded: Option<ReadonlyArray<TubularCartridge>> } =
        {loading: Option.None, loaded: Option.None}

    const text = (entry: Record<string, unknown>, key: string): string => {
        const value = entry[key]
        return typeof value === "string" ? value : panic(`cartridge without ${key}`)
    }

    export const load = (): Promise<ReadonlyArray<TubularCartridge>> => state.loading.unwrapOrElse(() => {
        const loading = fetch(`${Root}/index.json`)
            .then(response => response.ok ? response.json() : panic(`${response.status} ${response.statusText}`))
            .then((json: unknown) => {
                const entries: unknown = isRecord(json) ? json.cartridges : undefined
                return Promise.all((Array.isArray(entries) ? entries : panic("index without cartridges")).map(async (value: unknown) => {
                    const entry = isRecord(value) ? value : panic("cartridge is no record")
                    const file = text(entry, "file")
                    const buffer = await fetch(`${Root}/cartridges/${file}`)
                        .then(response => response.ok ? response.arrayBuffer() : panic(`${response.status} ${response.statusText}`))
                    const credit = entry.credit
                    return {
                        name: text(entry, "name"), file, author: text(entry, "author"), license: text(entry, "license"),
                        source: text(entry, "source"), ...(typeof credit === "string" ? {credit} : {}),
                        voices: Dx7Sysex.decode(new Uint8Array(buffer))
                    }
                }))
            })
            .then(cartridges => {
                state.loaded = Option.wrap(cartridges)
                return cartridges
            })
        state.loading = Option.wrap(loading)
        return loading
    })

    export const loaded = (): Option<ReadonlyArray<TubularCartridge>> => state.loaded
}
