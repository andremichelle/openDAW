import {beforeEach} from "vitest"
import {PluginCatalogue} from "@opendaw/studio-adapters"
import {Catalogue} from "../stock-plugins/scripts/catalogue"

const catalogue = Catalogue.readCatalogue()
PluginCatalogue.install(catalogue)

// PluginPackages.serve(url) finds the catalogue of crates/stock-devices under any url
const fetchOther = globalThis.fetch
globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> =>
    String(input).endsWith("/catalogue.json") ? new Response(JSON.stringify(catalogue)) : fetchOther(input, init)

// tests that await only resolved promises never return to the event loop, so a long file starves the worker's
// rpc with vitest and it times out ("Timeout calling onTaskUpdate"), a macrotask before each test lets it answer
beforeEach(() => new Promise<void>(resolve => setTimeout(resolve, 0)))
