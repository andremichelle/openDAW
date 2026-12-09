import {type Fetcher} from "./ChainedProvider"
import {PeerOnlyProvider} from "./PeerOnlyProvider"

export type WclapFetcher = Fetcher<ArrayBuffer>

export class ChainedWclapProvider extends PeerOnlyProvider {
    constructor() {super("WebCLAP bundle")}
}
