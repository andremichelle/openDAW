import {writeFileSync} from "node:fs"
import {PLUGIN_API_FILE, renderPluginApi} from "./plugin-api"

writeFileSync(PLUGIN_API_FILE, renderPluginApi())
console.log(`wrote ${PLUGIN_API_FILE}`)
