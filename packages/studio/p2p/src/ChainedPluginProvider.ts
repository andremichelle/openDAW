import {PeerOnlyProvider} from "./PeerOnlyProvider"

// the .odplug of a plugin a room uses, addressed by PluginTravel.assetIdOf
export class ChainedPluginProvider extends PeerOnlyProvider {
    constructor() {super("Plugin")}
}
