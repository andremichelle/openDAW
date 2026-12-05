// A plugin ships its migrations (plans/opendaw-plugins.md, decision 16): they upgrade the plugin's older boxes where
// boxes enter, touch nothing else, and running them twice changes nothing.
import {afterEach, describe, expect, it, vi} from "vitest"
import {asInstanceOf, Option, UUID} from "@opendaw/lib-std"
import {BooleanField, BoxGraph, SchemaBox, SchemaRegistry} from "@opendaw/lib-box"
import {PluginMigrationModule, PluginMigrations} from "./PluginMigrations"
import {PluginScriptModules} from "./PluginScriptContext"

SchemaRegistry.register({
    type: "box", class: {
        name: "acme.mig:LaneBox", fields: {
            1: {type: "boolean", name: "mute", value: false, deprecated: true},
            10: {type: "boolean", name: "mute-a", value: false},
            11: {type: "boolean", name: "mute-b", value: false}
        }
    }
})
SchemaRegistry.register({type: "box", class: {name: "acme.other:Box", fields: {1: {type: "boolean", name: "mute", value: false}}}})

// the lane-wide mute moves into every pattern, as Euclid's lanes did (2026-11-17)
const LaneMigration: PluginMigrationModule = {
    default: (context, box) => {
        const mute = asInstanceOf(context.field(box, "mute"), BooleanField)
        if (!mute.getValue()) {return}
        asInstanceOf(context.field(box, "muteA"), BooleanField).setValue(true)
        asInstanceOf(context.field(box, "muteB"), BooleanField).setValue(true)
        mute.writeDeprecated(false)
    }
}

const graphWith = (mute: boolean) => {
    const graph = new BoxGraph(Option.None)
    graph.beginTransaction()
    const lane = asInstanceOf(SchemaRegistry.create(graph, "acme.mig:LaneBox", UUID.generate()).unwrap("lane"), SchemaBox)
    asInstanceOf(lane.field("mute").unwrap("mute"), BooleanField).writeDeprecated(mute)
    const other = asInstanceOf(SchemaRegistry.create(graph, "acme.other:Box", UUID.generate()).unwrap("other"), SchemaBox)
    asInstanceOf(other.field("mute").unwrap("mute"), BooleanField).setValue(true)
    graph.endTransaction()
    return {graph, lane, other}
}

const flags = (box: SchemaBox): ReadonlyArray<boolean> => ["mute", "muteA", "muteB"]
    .map(name => asInstanceOf(box.field(name).unwrap(name), BooleanField).getValue())

afterEach(() => PluginMigrations.uninstall(["acme.mig:LaneBox"]))

describe("PluginMigrations", () => {
    it("upgrades the plugin's older boxes in one transaction, only them, and a second run changes nothing", () => {
        const {graph, lane, other} = graphWith(true)
        PluginMigrations.install(["acme.mig:LaneBox"], LaneMigration)
        const transactions = {count: 0}
        graph.subscribeTransaction({onBeginTransaction: () => transactions.count++, onEndTransaction: () => {}})
        PluginMigrations.migrate(graph)
        expect(flags(lane)).toEqual([false, true, true])
        expect(asInstanceOf(other.field("mute").unwrap("mute"), BooleanField).getValue()).toBe(true)
        expect(transactions.count).toBe(1)
        const checksum = Array.from(graph.checksum())
        PluginMigrations.migrate(graph)
        expect(Array.from(graph.checksum())).toEqual(checksum)
        expect(flags(lane)).toEqual([false, true, true])
    })
    it("leaves a box that needs nothing and a graph without plugin boxes untouched", () => {
        const {graph, lane} = graphWith(false)
        PluginMigrations.install(["acme.mig:LaneBox"], LaneMigration)
        PluginMigrations.migrate(graph)
        expect(flags(lane)).toEqual([false, false, false])
        PluginMigrations.uninstall(["acme.mig:LaneBox"])
        const transactions = {count: 0}
        graph.subscribeTransaction({onBeginTransaction: () => transactions.count++, onEndTransaction: () => {}})
        PluginMigrations.migrate(graph)
        expect(transactions.count).toBe(0)
    })
    it("reports a failing migration with the field it asked for and keeps the box", () => {
        const errors = vi.spyOn(console, "error").mockImplementation(() => {})
        const reported = (): string => errors.mock.calls.map(call => String(call[1])).join("\n")
        const {graph} = graphWith(false)
        PluginMigrations.install(["acme.mig:LaneBox"], {default: (context, box) => {context.field(box, "solo")}})
        PluginMigrations.migrate(graph)
        expect(reported()).toMatch(/acme.mig:LaneBox has no field 'solo'/)
        expect(graph.inTransaction()).toBe(false)
        SchemaRegistry.register({
            type: "box", class: {name: "acme.mig:HostBox", fields: {1: {type: "field", name: "lanes", pointerRules: {accepts: [], mandatory: false}}}}
        })
        const host = new BoxGraph(Option.None)
        host.beginTransaction()
        SchemaRegistry.create(host, "acme.mig:HostBox", UUID.generate())
        host.endTransaction()
        PluginMigrations.install(["acme.mig:HostBox"], {default: (context, box) => {context.field(box, "lanes")}})
        PluginMigrations.migrate(host)
        expect(reported()).toMatch(/'lanes' of acme.mig:HostBox is no plain value/)
        PluginMigrations.uninstall(["acme.mig:HostBox"])
        errors.mockRestore()
    })
    it("tells a migration module by its default export and shares what a script module shares", () => {
        expect(PluginMigrations.isModule(LaneMigration)).toBe(true)
        expect(PluginMigrations.isModule({})).toBe(false)
        expect(PluginMigrations.Shared).toEqual(PluginScriptModules.Shared)
    })
})
