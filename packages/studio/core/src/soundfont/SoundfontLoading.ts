import {Procedure, Terminator, unitValue} from "@opendaw/lib-std"
import {SoundfontBank, SoundfontLoader} from "@opendaw/studio-adapters"

export namespace SoundfontLoading {
    // the bank of a loader, at once when it is loaded; a loader that failed before loads again
    export const bank = (loader: SoundfontLoader, progress: Procedure<unitValue>): Promise<SoundfontBank.Bank> => {
        if (loader.state.type === "loaded") {return Promise.resolve(loader.soundfont.unwrap("soundfont"))}
        if (loader.state.type === "error") {loader.invalidate()}
        return new Promise<SoundfontBank.Bank>((resolve, reject) => {
            const subscription = new Terminator()
            subscription.own(loader.subscribe(state => {
                if (state.type === "progress") {
                    progress(state.progress)
                } else if (state.type === "loaded") {
                    subscription.terminate()
                    resolve(loader.soundfont.unwrap("soundfont"))
                } else if (state.type === "error") {
                    subscription.terminate()
                    reject(new Error(state.reason))
                }
            }))
        })
    }
}
