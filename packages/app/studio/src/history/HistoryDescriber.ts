import {isDefined, isInstanceOf, Option, UUID} from "@opendaw/lib-std"
import {Address, ArrayField, Box, BoxGraph, Field, PointerField, StringField, Update, Vertex} from "@opendaw/lib-box"
import {ppqn} from "@opendaw/lib-dsp"
import {
    AudioBusBox, AudioClipBox, AudioRegionBox, AudioUnitBox, MarkerBox, NoteClipBox, NoteEventBox, NoteEventCollectionBox,
    NoteRegionBox, TimelineBox, TrackBox, ValueClipBox, ValueEventBox, ValueRegionBox, WclapParameterBox
} from "@opendaw/studio-boxes"
import {DeviceBoxUtils, Devices} from "@opendaw/studio-adapters"
import {AudioUnitType} from "@opendaw/studio-enums"
import {Project} from "@opendaw/studio-core"
import {ChangeFact, CreateFact, DeleteFact, HistoryFacts, NoteFact} from "./HistoryFacts"
import {HistoryWording} from "./HistoryWording"

export namespace HistoryDescriber {
    type RegionBox = NoteRegionBox | AudioRegionBox | ValueRegionBox
    type ClipBox = NoteClipBox | AudioClipBox | ValueClipBox
    type FieldChange = { readonly address: Address, readonly before: string, readonly after: string }

    // what belongs to one user's view and never to the music
    const ViewBoxes: ReadonlyArray<string> = ["SelectionBox", "UserInterfaceBox", "ViewStateBox"]
    // bookkeeping that follows from another change
    const SilentFields: ReadonlyArray<string> = ["index", "minimized", "hue"]

    export const describe = (project: Project, updates: ReadonlyArray<Update>): Option<HistoryFacts> => {
        const {boxGraph} = project
        const viewIds = new Set(updates.flatMap(update =>
            (update.type === "new" || update.type === "delete") && ViewBoxes.includes(update.name) ? [UUID.toString(update.uuid)] : []))
        const relevant = updates.filter(update => !isView(boxGraph, viewIds, update))
        const createdIds = new Set<UUID.String>()
        const deletedNames = new Map<UUID.String, string>()
        const fieldChanges = new Map<string, FieldChange>()
        relevant.forEach(update => {
            switch (update.type) {
                case "new":
                    createdIds.add(UUID.toString(update.uuid))
                    break
                case "delete":
                    deletedNames.set(UUID.toString(update.uuid), update.name)
                    break
                case "primitive":
                    collect(fieldChanges, update.address, String(update.oldValue), String(update.newValue))
                    break
                case "pointer":
                    collect(fieldChanges, update.address,
                        update.oldAddress.mapOr(address => address.toString(), ""),
                        update.newAddress.mapOr(address => address.toString(), ""))
                    break
            }
        })
        const ownChanges = [...fieldChanges.values()].filter(({address}) => {
            const uuid = UUID.toString(address.uuid)
            return !createdIds.has(uuid) && !deletedNames.has(uuid)
        })
        if (createdIds.size + deletedNames.size + ownChanges.length === 0) {return Option.None}
        const created = [...createdIds].flatMap(uuid => boxGraph.findBox(UUID.parse(uuid)).match({
            none: () => [],
            some: box => [box]
        }))
        const structural = createdIds.size > 0 || deletedNames.size > 0
        return Option.wrap({
            notes: created.filter(box => isInstanceOf(box, NoteEventBox)).map(box => noteFact(project, box)),
            creates: createFacts(project, created.filter(box => !isInstanceOf(box, NoteEventBox))),
            deletes: createdIds.size > 0 ? [] : deleteFacts(deletedNames),
            changes: structural ? [] : ownChanges.flatMap(change => changeFacts(project, change))
        })
    }

    const isView = (graph: BoxGraph, viewIds: ReadonlySet<UUID.String>, update: Update): boolean => {
        if (update.type === "new" || update.type === "delete") {return ViewBoxes.includes(update.name)}
        if (viewIds.has(UUID.toString(update.address.uuid))) {return true}
        return graph.findBox(update.address.uuid).mapOr(({name, ephemeral}) => ephemeral || ViewBoxes.includes(name), false)
    }

    const collect = (changes: Map<string, FieldChange>, address: Address, before: string, after: string): void => {
        const key = address.toString()
        changes.set(key, {address, before: changes.get(key)?.before ?? before, after})
    }

    const noteFact = (project: Project, {address, events, pitch, position, duration}: NoteEventBox): NoteFact => {
        const owner = events.targetVertex.flatMap(({box}) => contentOf(box))
        const start = position.getValue() + owner.mapOr(offsetOf, 0)
        return {
            uuid: UUID.toString(address.uuid),
            collection: events.targetAddress.mapOr(({uuid}) => UUID.toString(uuid), UUID.toString(address.uuid)),
            place: owner.mapOr(box => ` in the ${contentNoun(box)}${on(trackOwner(box))}`, ""),
            pitch: pitch.getValue(),
            position: start,
            start: positionOf(project, start),
            length: lengthOf(project, start, duration.getValue())
        }
    }

    const positionOf = ({timelineBoxAdapter: {signatureTrack}}: Project, value: ppqn): string =>
        HistoryWording.position(signatureTrack.toParts(value))

    const lengthOf = ({timelineBoxAdapter: {signatureTrack}}: Project, position: ppqn, value: ppqn): string =>
        HistoryWording.duration(value, signatureTrack.signatureAt(position))

    const contentOf = (collection: Box): Option<RegionBox | ClipBox> => isInstanceOf(collection, NoteEventCollectionBox)
        ? Option.wrap(collection.owners.pointerHub.incoming().map(({box}) => box).find(box => isRegion(box) || isClip(box)))
        : Option.None

    // the ruler of the editor counts from the start of the song, a note from the start of its region
    const offsetOf = (box: RegionBox | ClipBox): ppqn =>
        isInstanceOf(box, NoteRegionBox) ? box.position.getValue() - box.loopOffset.getValue() : 0

    const createFacts = (project: Project, boxes: ReadonlyArray<Box>): ReadonlyArray<CreateFact> => {
        if (boxes.length === 0) {return []}
        return [{uuids: boxes.map(({address}) => UUID.toString(address.uuid)), text: createText(project, boxes)}]
    }

    const createText = (project: Project, boxes: ReadonlyArray<Box>): string => {
        const unit = boxes.find(box => isInstanceOf(box, AudioUnitBox))
        const sample = boxes.find(box => isInstanceOf(box, AudioRegionBox))
        if (isDefined(sample)) {
            const target = isDefined(unit) ? " on a new track" : on(trackOwner(sample))
            return `Place the sample "${sample.label.getValue()}" at ${positionOf(project, sample.position.getValue())}${target}`
        }
        if (isDefined(unit)) {
            const noun = unit.type.getValue() === AudioUnitType.Instrument ? "instrument" : "bus"
            return `Add the ${noun} "${unitLabel(unit)}"`
        }
        const device = boxes.find(DeviceBoxUtils.isDeviceBox)
        if (isDefined(device)) {
            const label = device.label.getValue()
            const host = device.host.targetVertex.mapOr(({box}) => isInstanceOf(box, AudioUnitBox) ? unitLabel(box) : "", "")
            return DeviceBoxUtils.isInstrumentDeviceBox(device)
                ? `Change the instrument to "${label}"`
                : `Add the effect "${label}"${host.length > 0 ? ` to "${host}"` : ""}`
        }
        const region = boxes.find(isRegion)
        if (isDefined(region)) {
            const {position, duration} = region
            // a double-click on a lane creates one bar
            const isDefault = duration.getValue() === project.timelineBoxAdapter.signatureTrack.barLengthAt(position.getValue())
            const length = isDefault ? "" : `, ${lengthOf(project, position.getValue(), duration.getValue())} long`
            return `Create ${article(contentNoun(region))} at ${positionOf(project, position.getValue())}${length}${on(trackOwner(region))}`
        }
        const clip = boxes.find(isClip)
        if (isDefined(clip)) {return `Create ${article(contentNoun(clip))}${on(trackOwner(clip))}`}
        const track = boxes.find(box => isInstanceOf(box, TrackBox))
        if (isDefined(track)) {
            const target = track.target.targetVertex
            const field = target.mapOr(vertex => isInstanceOf(vertex, Field) ? vertex : null, null)
            const owner = target.mapOr(({box}) => ownerLabel(box), "")
            return isDefined(field) && !(isInstanceOf(field.box, AudioUnitBox) && field.fieldName === "tracks")
                ? `Create automation for ${parameterName(project, field, project.parameterFieldAdapters.opt(field.address)
                    .mapOr(({name}) => name, humanize(field.fieldName)))}`
                : `Add a track${owner.length > 0 ? ` to "${owner}"` : ""}`
        }
        const point = boxes.find(box => isInstanceOf(box, ValueEventBox))
        if (isDefined(point)) {return `Set an automation point at ${positionOf(project, point.position.getValue())}`}
        const marker = boxes.find(box => isInstanceOf(box, MarkerBox))
        if (isDefined(marker)) {return `Add a marker at ${positionOf(project, marker.position.getValue())}`}
        return `Create ${article(boxNoun(boxes[0].name))}`
    }

    const deleteFacts = (names: ReadonlyMap<UUID.String, string>): ReadonlyArray<DeleteFact> => {
        if (names.size === 0) {return []}
        const values = [...names.values()]
        const uuids = [...names.keys()]
        const made = [...names].flatMap(([uuid, name]) => name === WclapParameterBox.ClassName ? [] : [uuid])
        const notes = values.filter(name => name === NoteEventBox.ClassName).length
        if (notes === values.length) {return [{uuids, made, text: `Delete ${HistoryWording.plural(notes, "note")}`}]}
        const main = [
            values.find(name => name === AudioUnitBox.ClassName),
            values.find(name => name.endsWith("DeviceBox")),
            values.find(name => name.endsWith("RegionBox") || name.endsWith("ClipBox")),
            values.find(name => name === TrackBox.ClassName)
        ].find(isDefined)
        return [{uuids, made, text: `Delete the ${boxNoun(main ?? values[0])}`}]
    }

    const changeFacts = (project: Project, {address, before, after}: FieldChange): ReadonlyArray<ChangeFact> => {
        const vertex = project.boxGraph.findVertex(address).unwrapOrUndefined()
        if (!isInstanceOf(vertex, Field) || SilentFields.includes(vertex.fieldName)) {return []}
        const {box} = vertex
        return [{key: address.toString(), before, after, text: changeText(project, vertex, box, before, after)}]
    }

    const changeText = (project: Project, field: Field, box: Box, before: string, after: string): string => {
        // a device registers its parameters with its adapter
        if (DeviceBoxUtils.isDeviceBox(box)) {project.boxAdapters.adapterFor(box, Devices.isAny)}
        const parameter = project.parameterFieldAdapters.opt(field.address)
        if (parameter.nonEmpty()) {
            const adapter = parameter.unwrap()
            const {value, unit} = adapter.getPrintValue()
            return `Set ${parameterName(project, field, adapter.name)} to ${value}${unit.length > 0 ? ` ${unit}` : ""}`
        }
        if (isInstanceOf(box, TimelineBox) && field === box.bpm) {return `Set the tempo to ${Math.round(box.bpm.getValue() * 100) / 100} bpm`}
        if (isInstanceOf(box, TimelineBox)) {
            const {enabled, from, to} = box.loopArea
            if (field === enabled) {return `Turn the loop ${enabled.getValue() ? "on" : "off"}`}
            if (field === from) {return `Set the loop start to ${positionOf(project, from.getValue())}`}
            if (field === to) {return `Set the loop end to ${positionOf(project, to.getValue())}`}
        }
        if (isInstanceOf(box, NoteEventBox)) {return noteChangeText(project, box, field)}
        if (isRegion(box)) {
            const noun = `the ${contentNoun(box)}${on(trackOwner(box))}`
            if (field === box.position) {return `Move ${noun} to ${positionOf(project, box.position.getValue())}`}
            if (field === box.duration) {return `Change the length of ${noun} to ${lengthOf(project, box.position.getValue(), Math.round(box.duration.getValue()))}`}
            if (field === box.loopDuration) {return `Change the loop length of ${noun}`}
            if (field === box.mute) {return `${box.mute.getValue() ? "Mute" : "Unmute"} ${noun}`}
        }
        if (DeviceBoxUtils.isDeviceBox(box) && field === box.enabled) {
            return `Turn "${box.label.getValue()}" ${box.enabled.getValue() ? "on" : "off"}`
        }
        if (isInstanceOf(field, StringField) && field.fieldName === "label") {return `Rename "${before}" to "${after}"`}
        const owner = ownerLabel(box)
        const name = `"${humanize(field.fieldName)}" of ${owner.length > 0 ? `"${owner}"` : `the ${boxNoun(box.name)}`}`
        return isInstanceOf(field, PointerField) || after.length > 24 ? `Change ${name}` : `Set ${name} to ${after}`
    }

    // two oscillators have an octave each, so an ambiguous name also tells its group
    const parameterName = ({parameterFieldAdapters}: Project, field: Field, name: string): string => {
        const owner = ownerLabel(field.box)
        const ambiguous = parameterFieldAdapters.adapters()
            .filter(adapter => adapter.name === name && UUID.equals(adapter.field.address.uuid, field.address.uuid)).length > 1
        const group = ambiguous ? groupName(field.parent) : ""
        if (group.length === 0) {return `"${name}"${owner.length > 0 ? ` of "${owner}"` : ""}`}
        return `"${name}" of ${group}${owner.length > 0 ? ` in "${owner}"` : ""}`
    }

    const groupName = (vertex: Vertex): string => {
        if (!isInstanceOf(vertex, Field)) {return ""}
        const {parent, fieldKey, fieldName} = vertex
        return isInstanceOf(parent, ArrayField)
            ? `${humanize(parent.fieldName).replace(/s$/, "")} ${fieldKey + 1}`
            : humanize(fieldName)
    }

    const noteChangeText = (project: Project, box: NoteEventBox, field: Field): string => {
        const {pitch, start, length} = noteFact(project, box)
        const name = `the ${HistoryWording.pitch(pitch)} at ${start}`
        if (field === box.position) {return `Move the ${HistoryWording.pitch(pitch)} to ${start}`}
        if (field === box.pitch) {return `Move the note at ${start} to ${HistoryWording.pitch(pitch)}`}
        if (field === box.duration) {return `Make ${name} ${length} long`}
        if (field === box.velocity) {return `Set the velocity of ${name} to ${Math.round(box.velocity.getValue() * 100)}%`}
        return `Change ${humanize(field.fieldName)} of ${name}`
    }

    const isRegion = (box: Box): box is RegionBox =>
        isInstanceOf(box, NoteRegionBox) || isInstanceOf(box, AudioRegionBox) || isInstanceOf(box, ValueRegionBox)

    const isClip = (box: Box): box is ClipBox =>
        isInstanceOf(box, NoteClipBox) || isInstanceOf(box, AudioClipBox) || isInstanceOf(box, ValueClipBox)

    const contentNoun = (box: RegionBox | ClipBox): string => boxNoun(box.name)

    const trackOwner = (box: RegionBox | ClipBox): string => {
        const lane = isRegion(box) ? box.regions.targetVertex : box.clips.targetVertex
        return lane.mapOr(({box: track}) => isInstanceOf(track, TrackBox)
            ? track.tracks.targetVertex.mapOr(({box: owner}) => ownerLabel(owner), "") : "", "")
    }

    const ownerLabel = (box: Box): string => {
        if (isInstanceOf(box, AudioUnitBox)) {return unitLabel(box)}
        if (isInstanceOf(box, AudioBusBox) || DeviceBoxUtils.isDeviceBox(box)) {return box.label.getValue()}
        return ""
    }

    const unitLabel = ({input}: AudioUnitBox): string => input.pointerHub.incoming()
        .map(({box}) => isInstanceOf(box, AudioUnitBox) ? "" : ownerLabel(box))
        .find(label => label.length > 0) ?? "Output"

    const on = (owner: string): string => owner.length > 0 ? ` on "${owner}"` : ""

    const article = (noun: string): string => `${/^[aeiou]/i.test(noun) ? "an" : "a"} ${noun}`

    const humanize = (name: string): string => name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/-/g, " ").toLowerCase()

    const boxNoun = (name: string): string => {
        switch (name) {
            case AudioUnitBox.ClassName: return "track"
            case TrackBox.ClassName: return "lane"
            case ValueRegionBox.ClassName: return "automation region"
            case ValueClipBox.ClassName: return "automation clip"
            case ValueEventBox.ClassName: return "automation point"
            default: return humanize(name.replace(/(Device)?Box$/, ""))
        }
    }
}
