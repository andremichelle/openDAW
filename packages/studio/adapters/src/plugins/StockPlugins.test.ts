import {readFileSync} from "node:fs"
import {describe, expect, it} from "vitest"
import {IconSymbol} from "@opendaw/studio-enums"
import {StockPlugins} from "./StockPlugins"
import {renderStockPlugins, STOCK_PLUGINS_FILE} from "../../scripts/stock-plugins"

describe("stock plugins", () => {
    it("the catalogue matches the manifests in crates/stock-devices (npm run generate-stock-plugins)", () => {
        expect(readFileSync(STOCK_PLUGINS_FILE, "utf8")).toBe(renderStockPlugins())
    })
    it("every icon names an IconSymbol", () => {
        const unknown = StockPlugins.filter(({icon}) => typeof IconSymbol[icon as keyof typeof IconSymbol] !== "number")
        expect(unknown.map(({id, icon}) => `${id}: ${icon}`)).toEqual([])
    })
})
