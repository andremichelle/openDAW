import {Bytes, isAbsent, RuntimeNotification} from "@opendaw/lib-std"

export namespace BundleDownload {
    // a streamed bundle (the community zips it on the fly) has no Content-Length, then the dialog shows the bytes
    export const read = async (response: Response, dialog: RuntimeNotification.ProgressUpdater): Promise<ArrayBuffer> => {
        const body = response.body
        if (isAbsent(body)) {return response.arrayBuffer()}
        const total = parseInt(response.headers.get("Content-Length") ?? "0", 10)
        const reader = body.getReader()
        const chunks: Array<Uint8Array> = []
        const state = {loaded: 0}
        while (true) {
            const {done, value} = await reader.read()
            if (done) {break}
            chunks.push(value)
            state.loaded += value.byteLength
            dialog.message = total > 0
                ? `Downloading bundle file... (${(state.loaded / total * 100).toFixed(1)}%)`
                : `Downloading bundle file... (${Bytes.toString(state.loaded)})`
        }
        const buffer = new Uint8Array(state.loaded)
        chunks.reduce((offset, chunk) => {
            buffer.set(chunk, offset)
            return offset + chunk.byteLength
        }, 0)
        return buffer.buffer
    }
}
