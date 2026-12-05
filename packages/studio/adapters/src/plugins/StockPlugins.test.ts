import {describe, expect, it} from "vitest"
import {IconSymbol} from "@opendaw/studio-enums"
import {isDefined} from "@opendaw/lib-std"
import {PluginCatalogue} from "./PluginCatalogue"
import {PluginSchemas} from "./PluginSchemas"
import {Catalogue} from "../../../stock-plugins/scripts/catalogue"

describe("stock plugins", () => {
    it("the installed catalogue is the one of crates/stock-devices, installing it again changes nothing", () => {
        expect(PluginCatalogue.stock.map(({id}) => id)).toEqual(Catalogue.readCatalogue().map(({id}) => id))
        expect(() => PluginCatalogue.install(Catalogue.readCatalogue())).not.toThrow()
        expect(() => PluginCatalogue.install([])).toThrow(/Another plugin catalogue/)
    })
    it("every device box keeps the base fields of its kind", () => {
        PluginCatalogue.stock.forEach(({schema, kind}) => {if (isDefined(schema)) {expect(() => PluginSchemas.checkDevice(schema, kind)).not.toThrow()}})
    })
    it("every icon names an IconSymbol", () => {
        const unknown = PluginCatalogue.stock.filter(({icon}) => typeof Reflect.get(IconSymbol, icon) !== "number")
        expect(unknown.map(({id, icon}) => `${id}: ${icon}`)).toEqual([])
    })
    it("a factory reads its facts from the catalogue when they are asked for", () => {
        const factory = PluginCatalogue.stockFactory("Nano", {extra: 1})
        expect(factory.extra).toBe(1)
        expect(factory.defaultName).toBe(PluginCatalogue.byKey("Nano").unwrap("Nano").name)
        expect(() => PluginCatalogue.stockFactory("Missing", {}).defaultName).toThrow(/no stock plugin 'Missing'/)
    })
})
