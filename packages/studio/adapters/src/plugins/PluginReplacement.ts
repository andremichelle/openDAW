import {ByteArrayInput, isDefined, panic, UUID} from "@opendaw/lib-std"
import {Box, BoxGraph, PlaceholderBox, PointerField} from "@opendaw/lib-box"
import {Pointers} from "@opendaw/studio-enums"
import {PluginBoxNames} from "./PluginBoxNames"
import {PluginManifest} from "./PluginManifest"

// A device moves to another version of its plugin: new boxes take the place of its own, whatever points to them follows
export namespace PluginReplacement {
    export type Replaced = { readonly source: Box, readonly target: Box }

    // the same for everyone, two people who update a device at once in a live room get one device
    export const idOf = (uuid: UUID.Bytes, build: UUID.String): UUID.Bytes => {
        const mask = UUID.parse(build)
        const id = new Uint8Array(uuid)
        id.forEach((byte, index) => {if (index !== 6 && index !== 8) {id[index] = byte ^ mask[index]}}) // 6 and 8 hold version and variant
        return id
    }

    // the other boxes of a version that is missing: nobody can read which device they belong to
    const orphansOf = (device: PlaceholderBox): ReadonlyArray<Box> => {
        const [pluginId, build] = [PluginBoxNames.pluginIdOf(device.name), PluginBoxNames.buildOf(device.name).unwrapOrUndefined()]
        return device.graph.boxes().filter(box => box instanceof PlaceholderBox && !isDefined(box.tags.deviceType)
            && PluginBoxNames.pluginIdOf(box.name) === pluginId && PluginBoxNames.buildOf(box.name).unwrapOrUndefined() === build)
    }

    // the device and the boxes of its plugin that belong to it, directly or through another
    export const membersOf = (device: Box): ReadonlyArray<Box> => {
        if (device instanceof PlaceholderBox) {return [device, ...orphansOf(device)]}
        const pluginId = PluginBoxNames.pluginIdOf(device.name)
        const found = new Set<Box>([device])
        const visit = (owner: Box): void => owner.incomingEdges().forEach(({box}) => {
            if (found.has(box) || isDefined(box.tags.deviceType) || PluginBoxNames.pluginIdOf(box.name) !== pluginId) {return}
            found.add(box)
            visit(box)
        })
        visit(device)
        return Array.from(found)
    }

    // boxes of a device that was deleted while its version was missing
    const dropLeftovers = (graph: BoxGraph, boxes: ReadonlyArray<Box>): void => {
        const lost = boxes.filter(box => box.isAttached() && box.outgoingEdges()
            .some(([pointer, {uuid}]) => pointer.mandatory && graph.findBox(uuid).isEmpty()))
        if (lost.length === 0) {
            return boxes.filter(box => box.isAttached()).flatMap(box => box.outgoingEdges())
                .filter(([, {uuid}]) => graph.findBox(uuid).isEmpty()).forEach(([pointer]) => pointer.defer())
        }
        lost.filter(box => box.isAttached()).forEach(box => box.delete())
        dropLeftovers(graph, boxes)
    }

    // inside a transaction, throws when the other version has no place for something, the caller rolls back.
    // The selections of the old boxes end, the caller selects the new ones
    export const replace = (graph: BoxGraph, devices: ReadonlyArray<Box>,
                            {name: label, build, boxType, boxes}: PluginManifest): ReadonlyArray<Replaced> => {
        if (!isDefined(build)) {return panic(`${label} has no build`)}
        const names = new Map([boxType, ...(boxes ?? []).map(({class: {name}}) => name)]
            .map(name => [PluginBoxNames.plainOf(name), name]))
        const own = Array.from(new Set(devices.flatMap(membersOf)))
        const targets = UUID.newSet<{ source: UUID.Bytes, id: UUID.Bytes }>(({source}) => source)
        own.forEach(({address: {uuid}}) => targets.add({source: uuid, id: idOf(uuid, build)}))
        const incoming = own.flatMap(box => box.incomingEdges()).filter(({box}) => !own.includes(box))
        const selections = Array.from(new Set(incoming.filter(({pointerType}) => pointerType === Pointers.Selection).map(({box}) => box)))
        const moving = incoming.filter(({box}) => !selections.includes(box))
            .map(pointer => ({pointer, address: pointer.targetAddress.unwrap("incoming")}))
        const contents = own.map(box => ({box, bytes: box.toArrayBuffer()}))
        const replaced = PointerField.decodeWith({
            map: (_pointer, address) => address.map(target =>
                targets.opt(target.uuid).mapOr(({id}) => target.moveTo(id), target))
        }, () => contents.map(({box, bytes}): Replaced => ({
            source: box,
            target: graph.createBox(names.get(PluginBoxNames.plainOf(box.name)) ?? panic(`${label} has no ${PluginBoxNames.plainOf(box.name)} any more`),
                targets.get(box.address.uuid).id, created => created.read(new ByteArrayInput(bytes)))
        })))
        moving.forEach(({pointer, address}) => {
            const moved = address.moveTo(targets.get(address.uuid).id)
            const vertex = graph.findVertex(moved)
            if (vertex.isEmpty()) {return panic(`${label} has no place for ${pointer.box.name}`)}
            pointer.targetVertex = vertex
        })
        selections.forEach(box => box.delete())
        dropLeftovers(graph, replaced.filter(({source}) => source.isPlaceholder()).map(({target}) => target))
        own.forEach(box => box.outgoingEdges().forEach(([pointer]) => pointer.defer()))
        own.forEach(box => box.unstage())
        return replaced.filter(({target}) => target.isAttached())
    }
}
