import {asInstanceOf, clamp, int, isDefined, Option, Optional, panic, Procedure, UUID} from "@opendaw/lib-std"
import {ArrayField, BoxGraph, Field, Int32Field, PointerField, PointerHub, SchemaBox, SchemaObjectField, SchemaRegistry} from "@opendaw/lib-box"
import type {PluginEditorContext} from "./PluginEditorContext"
import {PluginBoxNames} from "./PluginBoxNames"

export namespace PluginBoxes {
    const indexOf = (box: SchemaBox): Int32Field => {
        const field = box.field("index").unwrapOrNull()
        return field instanceof Int32Field ? field : panic(`${box.name} has no index`)
    }

    export const collect = (field: Field): ReadonlyArray<SchemaBox> => field.pointerHub.incoming()
        .map(({box}) => box)
        .filter((box): box is SchemaBox => box instanceof SchemaBox && box.field("index").nonEmpty())
        .sort((a, b) => indexOf(a).getValue() - indexOf(b).getValue())

    const collectionOf = (box: SchemaBox): Field => Option.wrap(box.fields()
        .flatMap(field => field instanceof PointerField ? [field.targetVertex.unwrapOrNull()] : [])
        .find((vertex): vertex is Field => vertex instanceof Field))
        .unwrap(`${box.name} is in no collection`)

    const renumber = (boxes: ReadonlyArray<SchemaBox>): void => boxes.forEach((each, index) => indexOf(each).setValue(index))

    // `typeName` may leave out the build, a plugin's code does not know it
    export const append = (graph: BoxGraph, ownTypes: ReadonlyArray<string>, typeName: string, field: Field,
                           procedure?: Procedure<SchemaBox>): SchemaBox => {
        const name = ownTypes.find(type => type === typeName || PluginBoxNames.plainOf(type) === typeName)
        if (!isDefined(name)) {return panic(`${typeName} is no box type of this plugin`)}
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

    export const move = (box: SchemaBox, index: int): void => {
        const others = collect(collectionOf(box)).filter(each => each !== box)
        const at = clamp(Math.round(index), 0, others.length)
        renumber([...others.slice(0, at), box, ...others.slice(at)])
    }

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

    // by address, an editor's frame does not hold boxes outside its device
    export const targetOf = (pointer: PointerField): Optional<string> =>
        pointer.targetAddress.mapOr(({uuid}) => UUID.toString(uuid), undefined)

    // refers `pointer` to the box with `uuid` when it may point there, defers it otherwise
    export const refer = (graph: BoxGraph, pointer: PointerField, uuid: Optional<string>): void =>
        Option.wrap(uuid)
            .flatMap(each => graph.findBox(UUID.parse(each)))
            .flatMap(target => PointerHub.validate(pointer, target).isEmpty() ? Option.wrap(target) : Option.None)
            .match({none: () => pointer.defer(), some: target => pointer.refer(target)})

    // the field of a plugin box a pointer refers to, none when it refers to a box or nothing
    export const targetField = (pointer: PointerField): Optional<Field> =>
        pointer.targetVertex.mapOr(vertex => vertex instanceof Field ? vertex : undefined, undefined)

    export const releaseSample = (graph: BoxGraph, uuid: string): void => graph.findBox(UUID.parse(uuid)).ifSome(box => {
        if (box.name === "AudioFileBox" && box.isAttached() && box.pointerHub.isEmpty()) {box.delete()}
    })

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
