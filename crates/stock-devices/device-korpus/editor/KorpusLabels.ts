import {int} from "@opendaw/lib-std"

export namespace KorpusLabels {
    export const Strings: ReadonlyArray<string> = ["Nylon", "Steel", "Chime", "Banjo", "Guitar", "Wire"]
    export const Pipes: ReadonlyArray<string> = ["Bamboo", "Silver", "Whistle", "Husky", "Breathy", "Reed"]

    const Pick = 3
    const Wind = 4

    // the engine turns object A into a string for Pick and into a pipe for Wind
    export const objectA = (exciter: int, index: int, material: string): string => {
        switch (exciter) {
            case Pick: return Strings[index] ?? material
            case Wind: return Pipes[index] ?? material
            default: return material
        }
    }
}
