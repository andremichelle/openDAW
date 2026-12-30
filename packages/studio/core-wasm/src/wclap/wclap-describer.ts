import {WclapPluginInfo, WclapRehearsal} from "@opendaw/studio-adapters"
import {WclapBridges, WclapBundleLoader} from "./wclap-bridge"

// Lists a bundle's plugins without an engine (main thread): entry init and the factory's descriptors, cached per url
export const createWclapDescriber = (loadBundle: WclapBundleLoader): (url: string) => Promise<ReadonlyArray<WclapPluginInfo>> => {
    const bridges = withoutEngine(loadBundle)
    return url => bridges.describe(url)
}

// Tries a build with a device's state, without an engine
export const createWclapRehearser = (loadBundle: WclapBundleLoader)
    : (url: string, clapId: string, state: Uint8Array) => Promise<WclapRehearsal> => {
    const bridges = withoutEngine(loadBundle)
    return (url, clapId, state) => bridges.rehearse(url, clapId, state)
}

const withoutEngine = (loadBundle: WclapBundleLoader): WclapBridges =>
    new WclapBridges(new WebAssembly.Memory({initial: 1}), 48000, {
        loadBundle,
        sendGui: () => {}, sendState: () => {}, sendParams: () => {}, sendParam: () => {}, sendHovered: () => {},
        requestGuiResize: () => {}, requestGuiShow: () => {}, requestGuiHide: () => {},
        sendStatus: () => {}, requestSave: () => {}, track: () => {}
    })
