import {Option, Progress, UUID} from "@opendaw/lib-std"
import {type Fetcher} from "./ChainedProvider"

// an asset that lives only in a user's OPFS, so a missing one can only come from a peer in the room
export class PeerOnlyProvider implements Fetcher<ArrayBuffer> {
    readonly #label: string
    #peer: Option<Fetcher<ArrayBuffer>> = Option.None

    constructor(label: string) {this.#label = label}

    attachPeer(provider: Fetcher<ArrayBuffer>): void {this.#peer = Option.wrap(provider)}
    detachPeer(): void {this.#peer = Option.None}

    async fetch(uuid: UUID.Bytes, progress: Progress.Handler): Promise<ArrayBuffer> {
        return this.#peer.match({
            none: () => Promise.reject(new Error(`${this.#label} ${UUID.toString(uuid)} is not available`)),
            some: peer => peer.fetch(uuid, progress)
        })
    }
}
