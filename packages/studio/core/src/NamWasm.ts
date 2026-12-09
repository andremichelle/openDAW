import {MutableObservableOption} from "@opendaw/lib-std"

// where the Neural Amp Modeler's wasm is served, the host installs it (the studio from its build, the SDK's files)
export namespace NamWasm {
    const served: MutableObservableOption<string> = new MutableObservableOption()

    export const install = (url: string): void => served.wrap(url)

    export const fetchBytes = async (): Promise<ArrayBuffer> => {
        const response = await fetch(served.unwrap("No Neural Amp Modeler wasm url is installed (NamWasm.install)"))
        return response.ok ? response.arrayBuffer() : Promise.reject(new Error(`nam.wasm: ${response.status}`))
    }
}
