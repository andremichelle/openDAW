import {Arrays, Errors, isNull, Nullable, panic, Progress, unitValue} from "@opendaw/lib-std"
import {Promises} from "@opendaw/lib-runtime"
import {CloudHandler} from "@opendaw/studio-core"
import {CommunityLink} from "@/community/CommunityLink"

// Backup and sync to the openDAW Community (the community's plans/32): the same files as with Dropbox, Google Drive
// or a custom server, kept in the member's space there, over this studio's connection (its token). The community's
// answers are sentences for the member; they are shown as they come.
export class CommunityBackupHandler implements CloudHandler {
    static readonly ChunkSize = 1 << 20
    static readonly ParallelChunks = 4
    static readonly MaxAttempts = 4

    // the handler for this studio's connection (CommunityConnection.current), or why there is none
    static async connected(connection: Nullable<CommunityLink.Connection>): Promise<CloudHandler> {
        if (isNull(connection)) {
            return panic("Connect this studio to the openDAW Community first: in the community, open Settings → Publishing and press “Connect the openDAW studio”.")
        }
        return new CommunityBackupHandler(connection)
    }

    static #isTransient(status: number): boolean {return status === 502 || status === 503 || status === 504}

    readonly #connection: CommunityLink.Connection

    constructor(connection: CommunityLink.Connection) {this.#connection = connection}

    async alive(): Promise<void> {await this.#json("GET", "alive", {})}

    async exists(path: string): Promise<boolean> {
        const {exists} = await this.#json("GET", "exists", {path}) as { exists: boolean }
        return exists
    }

    async list(path?: string): Promise<Array<string>> {
        const {names} = await this.#json("GET", "list", {path: path ?? ""}) as { names: Array<string> }
        return names
    }

    async download(path: string): Promise<ArrayBuffer> {
        const response = await this.#request("GET", "download", {path})
        if (response.status === 404) {return Promise.reject(new Errors.FileNotFound(path))}
        if (!response.ok) {return this.#fail(response)}
        return response.arrayBuffer()
    }

    async delete(path: string): Promise<void> {await this.#json("POST", "delete", {path})}

    async upload(path: string, data: ArrayBuffer, progress?: Progress.Handler): Promise<void> {
        const total = data.byteLength
        const size = CommunityBackupHandler.ChunkSize
        if (total <= size) {
            await this.#json("POST", "upload", {path}, data)
            progress?.(1.0)
            return
        }
        const session = crypto.randomUUID()
        const count = Math.ceil(total / size)
        let sent = 0
        await Promises.allWithLimit(Arrays.create(index => async () => {
            const chunk = data.slice(index * size, Math.min((index + 1) * size, total))
            await this.#json("POST", "chunk", {session, index: String(index)}, chunk)
            sent += chunk.byteLength
            progress?.(sent / total as unitValue)
        }, count), CommunityBackupHandler.ParallelChunks)
        await this.#json("POST", "commit", {session, path, count: String(count), size: String(total)})
        progress?.(1.0)
    }

    async #json(method: "GET" | "POST", action: string, params: Record<string, string>, body?: ArrayBuffer): Promise<unknown> {
        const response = await this.#request(method, action, params, body)
        if (!response.ok) {return this.#fail(response)}
        return response.json()
    }

    async #fail(response: Response): Promise<never> {
        const error = await response.json().then(json => (json as { error?: unknown }).error, () => undefined)
        return panic(typeof error === "string" && error.length > 0
            ? error : `The openDAW Community answered with an unexpected error (${response.status}).`)
    }

    async #request(method: "GET" | "POST", action: string, params: Record<string, string>,
                   body?: ArrayBuffer): Promise<Response> {
        const {apiBase, token} = this.#connection
        const url = `${apiBase}/api/backup/${action}?${new URLSearchParams(params)}`
        const headers: Record<string, string> = {Authorization: `Bearer ${token}`}
        if (method === "POST") {headers["Content-Type"] = "application/octet-stream"}
        const result = await Promises.tryCatch(Promises.guardedRetry(
            () => fetch(url, {method, headers, body: method === "POST" ? body ?? new ArrayBuffer(0) : undefined,
                credentials: "omit", cache: "no-store"})
                .then(response => CommunityBackupHandler.#isTransient(response.status)
                    ? Promise.reject(new Error(`The openDAW Community is busy (${response.status}).`))
                    : response),
            (_error, count) => count < CommunityBackupHandler.MaxAttempts))
        if (result.status === "resolved") {return result.value}
        console.warn(result.error)
        return panic("The openDAW Community is not reachable. Check your connection and try again.")
    }
}
