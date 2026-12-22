import {RuntimeNotifier} from "@opendaw/lib-std"
import {Promises} from "@opendaw/lib-runtime"

export namespace Clipboard {
    export const writeText = async (text: string): Promise<void> => {await tryWriteText(text)}
    export const tryWriteText = async (text: string): Promise<boolean> => {
        const result = await Promises.tryCatch(navigator.clipboard.writeText(text))
        if (result.status === "rejected") {
            await RuntimeNotifier.info({
                headline: "Clipboard Error",
                message: "Could not write to clipboard. Please check your browser permissions."
            })
        }
        return result.status === "resolved"
    }
    export const readText = async (): Promise<string> => {
        const result = await Promises.tryCatch(navigator.clipboard.readText())
        if (result.status === "resolved") {return result.value}
        await RuntimeNotifier.info({
            headline: "Clipboard Error",
            message: "Could not read from clipboard. Please check your browser permissions."
        })
        return ""
    }
}
