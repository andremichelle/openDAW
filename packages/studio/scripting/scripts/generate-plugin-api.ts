import {writeFileSync} from "node:fs"
import {PLUGIN_API_FILE, PLUGIN_IMPLS_FILE, renderPluginApi, renderPluginImpls} from "./plugin-api"

writeFileSync(PLUGIN_API_FILE, renderPluginApi())
console.log(`wrote ${PLUGIN_API_FILE}`)
writeFileSync(PLUGIN_IMPLS_FILE, renderPluginImpls())
console.log(`wrote ${PLUGIN_IMPLS_FILE}`)
