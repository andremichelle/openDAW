export type TutorialTextPart = { readonly text: string, readonly isNumber: boolean }

export namespace TutorialNumbers {
    // a name in quotes stays as it is, a digit inside a word like C3 is no number
    const Pattern = /"[^"]*"|(?<![\w.])-?\d+(?:[.,/:]\d+)*(?!\w)/g

    export const split = (text: string): ReadonlyArray<TutorialTextPart> => {
        const numbers = [...text.matchAll(Pattern)].filter(([match]) => !match.startsWith("\""))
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
