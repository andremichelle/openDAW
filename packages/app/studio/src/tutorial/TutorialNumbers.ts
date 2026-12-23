export type TutorialTextPart = { readonly text: string, readonly isNumber: boolean }

export namespace TutorialNumbers {
    // only what the user enters, a value to type or the key of a chord
    const Pattern = /(?<=\btype )-?\d+(?:\.\d+)?(?: [pnμmkMGT]?(?:Hz|s))?(?= and press Enter)|(?<=\bpress the key )\d+(?!\w)/gi

    export const split = (text: string): ReadonlyArray<TutorialTextPart> => {
        const numbers = [...text.matchAll(Pattern)]
        const starts = [0, ...numbers.map(({index, 0: match}) => index + match.length)]
        return starts.flatMap((start, count) => {
            const number = numbers.at(count)
            return [
                {text: text.slice(start, number?.index), isNumber: false},
                {text: number?.[0] ?? "", isNumber: true}
            ]
        }).filter(({text}) => text.length > 0)
    }
}
