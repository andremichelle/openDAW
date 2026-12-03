import {writeFileSync} from "node:fs"
import {renderStockPlugins, STOCK_PLUGINS_FILE} from "./stock-plugins"

writeFileSync(STOCK_PLUGINS_FILE, renderStockPlugins())
console.log(`wrote ${STOCK_PLUGINS_FILE}`)
