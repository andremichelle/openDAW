import {asInstanceOf, clamp, int, isDefined, Option, Optional, panic, Procedure, UUID} from "@opendaw/lib-std"
import {ArrayField, BoxGraph, Field, Int32Field, PointerField, PointerHub, SchemaBox, SchemaObjectField, SchemaRegistry} from "@opendaw/lib-box"
import {AudioFileBox} from "@opendaw/studio-boxes"
import type {PluginEditorContext} from "./PluginEditorContext"

// A plugin's own boxes in a collection field, numbered by their index field: what its editor and its script module
// do with them (plans/opendaw-plugin-euclid.md, steps 3 and 5)
export namespace PluginBoxes {
    const indexOf = (box: SchemaBox): Int32Field => {
        const field = box.field("index").unwrapOrNull()
        return field instanceof Int32Field ? field : panic(`${box.name} has no index`)
    }

    // the boxes pointing into `field`, in their index order
    export const collect = (field: Field): ReadonlyArray<SchemaBox> => field.pointerHub.incoming()
        .map(({box}) => box)
        .filter((box): box is SchemaBox => box instanceof SchemaBox && box.field("index").nonEmpty())
        .sort((a, b) => indexOf(a).getValue() - indexOf(b).getValue())

    // the field the box's pointer targets, the collection it is numbered in
    const collectionOf = (box: SchemaBox): Field => Option.wrap(box.fields()
        .flatMap(field => field instanceof PointerField ? [field.targetVertex.unwrapOrNull()] : [])
        .find((vertex): vertex is Field => vertex instanceof Field))
        .unwrap(`${box.name} is in no collection`)

    const renumber = (boxes: ReadonlyArray<SchemaBox>): void => boxes.forEach((each, index) => indexOf(each).setValue(index))

    // a new box of one of `ownTypes`, pointing into `field` after the others
    export const append = (graph: BoxGraph, ownTypes: ReadonlyArray<string>, name: string, field: Field,
                           procedure?: Procedure<SchemaBox>): SchemaBox => {
        if (!ownTypes.includes(name)) {return panic(`${name} is no box type of this plugin`)}
        const at = collect(field).length
        const created = asInstanceOf(SchemaRegistry.create(graph, name, UUID.generate(), box => {
            const pointer = box.fields().find((each): each is PointerField => each instanceof PointerField
                && field.pointerRules.accepts.includes(each.pointerType))
            if (!isDefined(pointer)) {return panic(`${name} cannot point into ${field.fieldName}`)}
            pointer.refer(field)
            indexOf(asInstanceOf(box, SchemaBox)).setValue(at)
        }).unwrap(`${name} is not registered`), SchemaBox)
        procedure?.(created)
        return created
    }

    // moves a collected box to `index`, every box of its collection renumbered
    export const move = (box: SchemaBox, index: int): void => {
        const others = collect(collectionOf(box)).filter(each => each !== box)
        const at = clamp(Math.round(index), 0, others.length)
        renumber([...others.slice(0, at), box, ...others.slice(at)])
    }

    // deletes a collected box, the others close the gap
    export const remove = (box: SchemaBox): void => {
        const others = collect(collectionOf(box)).filter(each => each !== box)
        box.delete()
        renumber(others)
    }

    // the field at a dotted path of names and array indices ("patterns.3.groove")
    export const fieldAt = (box: SchemaBox, path: string): Field => {
        const missing = (): never => panic(`${box.name} has no field '${path}'`)
        const [first, ...rest] = path.split(".")
        return rest.reduce((owner: Field, step: string): Field => {
            const next: Optional<Field> = owner instanceof SchemaObjectField ? owner.field(step).unwrapOrUndefined()
                : owner instanceof ArrayField ? owner.fields()[Number(step)] : undefined
            return isDefined(next) ? next : missing()
        }, box.field(first).unwrapOrElse(missing))
    }

    // the uuid of the box a pointer refers to
    export const targetOf = (pointer: PointerField): Optional<string> =>
        pointer.targetVertex.mapOr(vertex => UUID.toString(vertex.box.address.uuid), undefined)

    // refers `pointer` to the box with `uuid` when it may point there, defers it otherwise
    export const refer = (graph: BoxGraph, pointer: PointerField, uuid: Optional<string>): void =>
        Option.wrap(uuid)
            .flatMap(each => graph.findBox(UUID.parse(each)))
            .flatMap(target => PointerHub.validate(pointer, target).isEmpty() ? Option.wrap(target) : Option.None)
            .match({none: () => pointer.defer(), some: target => pointer.refer(target)})

    // the field of a plugin box a pointer refers to, none when it refers to a box or nothing
    export const targetField = (pointer: PointerField): Optional<Field> =>
        pointer.targetVertex.mapOr(vertex => vertex instanceof Field ? vertex : undefined, undefined)

    // the audio file with `uuid` goes when nothing points at it any more
    export const releaseSample = (graph: BoxGraph, uuid: string): void => graph.findBox(UUID.parse(uuid)).ifSome(box => {
        if (box instanceof AudioFileBox && box.isAttached() && box.pointerHub.isEmpty()) {box.delete()}
    })

    // the boxes of a plugin as its editor and its script module reach them
    export const access = (graph: BoxGraph, ownTypes: ReadonlyArray<string>): PluginEditorContext.Boxes => {
        const fieldOf = (field: PluginEditorContext.Field): Field => field instanceof Field ? field : panic(`${field.fieldName} is no field`)
        const boxOf = (box: PluginEditorContext.Box): SchemaBox => box instanceof SchemaBox ? box : panic(`${box.name} is no plugin box`)
        const pointerOf = (pointer: PluginEditorContext.Pointer): PointerField =>
            pointer instanceof PointerField ? pointer : panic(`${pointer.fieldName} is no pointer`)
        return {
            collect: field => collect(fieldOf(field)),
            append: (name, field, procedure) => append(graph, ownTypes, name, fieldOf(field), procedure),
            move: (box, index) => move(boxOf(box), index),
            remove: box => remove(boxOf(box)),
            uuidOf: box => UUID.toString(boxOf(box).address.uuid),
            targetOf: pointer => targetOf(pointerOf(pointer)),
            targetField: pointer => targetField(pointerOf(pointer)),
            refer: (pointer, target) => typeof target === "string" || !isDefined(target)
                ? refer(graph, pointerOf(pointer), target) : pointerOf(pointer).refer(fieldOf(target)),
            releaseSample: uuid => releaseSample(graph, uuid)
        }
    }
}
