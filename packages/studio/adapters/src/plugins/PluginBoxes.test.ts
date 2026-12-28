// A plugin's own boxes in a collection field (plans/done/opendaw-plugin-euclid.md, step 5): appended after the others,
// moved and removed with the collection renumbered, and a pointer's target by uuid for clipboard data.
import {describe, expect, it} from "vitest"
import {asInstanceOf, Option, UUID} from "@opendaw/lib-std"
import {Address, BoxGraph, DeviceFields, Int32Field, PointerField, SchemaBox, SchemaRegistry} from "@opendaw/lib-box"
import {Pointers} from "@opendaw/studio-enums"
import {PluginBoxes} from "./PluginBoxes"

SchemaRegistry.register({
    type: "box", class: {
        name: "acme.boxes:HostBox", fields: {
            1: {type: "field", name: "lanes", pointerRules: {accepts: [Pointers.EuclidLane], mandatory: false}},
            2: {type: "pointer", name: "groove", pointerType: Pointers.Groove, mandatory: false},
            3: {type: "field", name: "other", pointerRules: {accepts: [], mandatory: false}},
            4: {type: "array", name: "patterns", length: 2, element: {type: "object", class: {name: "AcmePattern", fields: {
                1: {type: "pointer", name: "groove", pointerType: Pointers.Groove, mandatory: false}
            }}}}
        }
    }
})
SchemaRegistry.register({
    type: "box", class: {
        name: "acme.boxes:LaneBox", fields: {
            1: {type: "pointer", name: "device", pointerType: Pointers.EuclidLane, mandatory: true},
            2: {type: "int32", name: "index", constraints: "index", unit: ""},
            3: {type: "int32", name: "note", value: 60, constraints: {min: 0, max: 127}, unit: ""}
        }
    }
})
SchemaRegistry.register({
    type: "box", class: {
        name: "acme.boxes:NoIndexBox", fields: {1: {type: "pointer", name: "device", pointerType: Pointers.EuclidLane, mandatory: true}}
    }, pointerRules: {accepts: [Pointers.Groove], mandatory: false}
})

const setup = () => {
    const graph = new BoxGraph(Option.None)
    graph.beginTransaction()
    const host = asInstanceOf(SchemaRegistry.create(graph, "acme.boxes:HostBox", UUID.generate()).unwrap("host"), SchemaBox)
    graph.endTransaction()
    return {graph, host, lanes: host.field("lanes").unwrap("lanes")}
}
const own = ["acme.boxes:LaneBox", "acme.boxes:NoIndexBox"]
const notes = (boxes: ReadonlyArray<SchemaBox>) => boxes.map(box => DeviceFields.typed(box, "note", Int32Field).getValue())

describe("PluginBoxes", () => {
    it("appends, collects, moves and removes in index order", () => {
        const {graph, lanes} = setup()
        graph.beginTransaction()
        const appended = [36, 38, 42].map(note => PluginBoxes.append(graph, own, "acme.boxes:LaneBox", lanes,
            box => DeviceFields.typed(box, "note", Int32Field).setValue(note)))
        PluginBoxes.move(appended[2], 0)
        graph.endTransaction()
        expect(notes(PluginBoxes.collect(lanes))).toEqual([42, 36, 38])
        graph.beginTransaction()
        PluginBoxes.move(appended[2], 9)
        PluginBoxes.remove(appended[0])
        graph.endTransaction()
        expect(notes(PluginBoxes.collect(lanes))).toEqual([38, 42])
        expect(PluginBoxes.collect(lanes).map(box => DeviceFields.typed(box, "index", Int32Field).getValue())).toEqual([0, 1])
    })
    it("refuses a box type of another plugin, a field it cannot point into and a box without index", () => {
        const {graph, host, lanes} = setup()
        expect(() => PluginBoxes.append(graph, own, "TapeDeviceBox", lanes)).toThrow(/TapeDeviceBox is no box type of this plugin/)
        graph.beginTransaction()
        expect(() => PluginBoxes.append(graph, own, "acme.boxes:LaneBox", host.field("other").unwrap("other")))
            .toThrow(/cannot point into other/)
        expect(() => PluginBoxes.append(graph, own, "acme.boxes:NoIndexBox", lanes)).toThrow(/acme.boxes:NoIndexBox has no index/)
        graph.abortTransaction()
    })
    it("finds a field by a path of names and array indices", () => {
        const {host} = setup()
        expect(PluginBoxes.fieldAt(host, "groove")).toBe(host.field("groove").unwrap("groove"))
        const second = PluginBoxes.fieldAt(host, "patterns.1.groove")
        expect(second).toBeInstanceOf(PointerField)
        expect(second).not.toBe(PluginBoxes.fieldAt(host, "patterns.0.groove"))
        expect(() => PluginBoxes.fieldAt(host, "nothing")).toThrow(/acme.boxes:HostBox has no field 'nothing'/)
        expect(() => PluginBoxes.fieldAt(host, "patterns.2.groove")).toThrow(/no field 'patterns.2.groove'/)
        expect(() => PluginBoxes.fieldAt(host, "patterns.0.tempo")).toThrow(/no field 'patterns.0.tempo'/)
        expect(() => PluginBoxes.fieldAt(host, "groove.0")).toThrow(/no field 'groove.0'/)
    })
    it("names a pointer's target by uuid and refers a pointer by uuid only where it may point", () => {
        const {graph, host} = setup()
        const groove = asInstanceOf(host.field("groove").unwrap("groove"), PointerField)
        graph.beginTransaction()
        const target = asInstanceOf(SchemaRegistry.create(graph, "acme.boxes:NoIndexBox", UUID.generate(), box =>
            DeviceFields.typed(asInstanceOf(box, SchemaBox), "device", PointerField).refer(host.field("lanes").unwrap("lanes"))).unwrap("target"), SchemaBox)
        graph.endTransaction()
        expect(PluginBoxes.targetOf(groove)).toBeUndefined()
        const uuid = UUID.toString(target.address.uuid)
        graph.beginTransaction()
        PluginBoxes.refer(graph, groove, uuid)
        graph.endTransaction()
        expect(PluginBoxes.targetOf(groove)).toBe(uuid)
        graph.beginTransaction()
        PluginBoxes.refer(graph, groove, UUID.toString(UUID.generate()))
        graph.endTransaction()
        expect(PluginBoxes.targetOf(groove)).toBeUndefined()
        graph.beginTransaction()
        PluginBoxes.refer(graph, groove, UUID.toString(host.address.uuid))
        PluginBoxes.refer(graph, groove, undefined)
        graph.endTransaction()
        expect(PluginBoxes.targetOf(groove)).toBeUndefined()
    })
    it("names a target the graph does not hold, as an editor's frame refers to a sidechain source or a sample", () => {
        const {graph, host} = setup()
        const groove = asInstanceOf(host.field("groove").unwrap("groove"), PointerField)
        const uuid = UUID.generate()
        graph.beginTransaction()
        groove.targetAddress = Option.wrap(Address.compose(uuid))
        expect(PluginBoxes.targetOf(groove)).toBe(UUID.toString(uuid))
        graph.endTransaction()
        expect(PluginBoxes.targetOf(groove)).toBe(UUID.toString(uuid))
        graph.beginTransaction()
        groove.defer()
        graph.endTransaction()
        expect(PluginBoxes.targetOf(groove)).toBeUndefined()
    })
})
