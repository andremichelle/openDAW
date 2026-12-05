import {PluginCatalogue} from "@opendaw/studio-adapters"
import {Catalogue} from "../stock-plugins/scripts/catalogue"

const catalogue = Catalogue.readCatalogue()
PluginCatalogue.install(catalogue)

// PluginPackages.serve(url) finds the catalogue of crates/stock-devices under any url
const fetchOther = globalThis.fetch
globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> =>
    String(input).endsWith("/catalogue.json") ? new Response(JSON.stringify(catalogue)) : fetchOther(input, init)
