import * as z from "zod"
import {isDefined, Option, panic} from "@opendaw/lib-std"
import {InstrumentFactories, TempoRange} from "@opendaw/studio-adapters"
import {EffectFactories} from "@opendaw/studio-core"
import {MidiKeys} from "@opendaw/lib-dsp"
import {Tutorial, TutorialAction, TutorialNote} from "./Tutorial"

type Kind = "instrument" | "effect" | "region" | "sample"
type Made = { readonly name: string, readonly kind: Kind }
type Setting = { readonly target: string, readonly value: string }
type Needed = { readonly name: string, readonly kinds: ReadonlyArray<Kind> }

export namespace TutorialFile {
    const text = z.string().trim().min(1)
    const name = z.string().regex(/^[a-z][a-z0-9-]*$/)
    const path = z.string().regex(/^[a-zA-Z0-9]+(\.[a-zA-Z0-9]+)*$/)
    const pulses = z.int().positive()
    const bar = z.int().positive()
    const instrument = z.custom<InstrumentFactories.Keys>(value =>
        typeof value === "string" && Object.hasOwn(InstrumentFactories.Named, value), "Unknown instrument")
    const effect = z.custom<EffectFactories.AudioEffectKeys>(value =>
        typeof value === "string" && Object.hasOwn(EffectFactories.AudioNamed, value), "Unknown audio effect")

    const midiEffect = z.custom<EffectFactories.MidiEffectKeys>(value =>
        typeof value === "string" && Object.hasOwn(EffectFactories.MidiNamed, value), "Unknown MIDI effect")

    const scale = z.int().refine(bits => MidiKeys.StockScales.some(stock => stock.bits === bits), "Unknown scale")

    const note: z.ZodType<TutorialNote> = z.strictObject({
        pitch: z.int().min(0).max(127), position: z.int().min(0), duration: pulses
    })

    const action: z.ZodType<TutorialAction> = z.discriminatedUnion("type", [
        z.strictObject({type: z.literal("add-instrument"), instrument, preset: text.optional(), as: name}),
        z.strictObject({type: z.literal("add-plugin"), plugin: text, name: text, as: name}),
        z.strictObject({type: z.literal("add-effect"), instrument: name, effect, preset: text.optional(), as: name}),
        z.strictObject({type: z.literal("add-midi-effect"), instrument: name, effect: midiEffect, preset: text.optional(), as: name}),
        z.strictObject({
            type: z.literal("add-script"), instrument: name, effect: z.enum(["Werkstatt", "Spielwerk"]),
            script: z.int().positive(), name: text, as: name
        }),
        z.strictObject({type: z.literal("set-key"), root: z.int().min(0).max(11), scale}),
        z.strictObject({type: z.literal("set-tempo"), bpm: z.number().min(TempoRange.min).max(TempoRange.max)}),
        z.strictObject({
            type: z.literal("add-chord"), bar, degree: z.int().min(1).max(7),
            start: z.int().min(0).optional(), duration: pulses.optional()
        }),
        z.strictObject({type: z.literal("place-sample"), sample: z.guid().toLowerCase(), name: text, bar, as: name}),
        z.strictObject({type: z.literal("region-length"), region: name, bars: bar}),
        z.strictObject({type: z.literal("create-region"), instrument: name, bar, as: name}),
        z.strictObject({type: z.literal("draw-notes"), region: name, sound: text.optional(), notes: z.array(note).min(1)}),
        z.strictObject({type: z.literal("loop-region"), region: name, duration: pulses}),
        z.strictObject({type: z.literal("loop-bars"), bar, bars: bar}),
        z.strictObject({type: z.literal("loop-on")}),
        z.strictObject({type: z.literal("set-volume"), track: name, value: z.number()}),
        z.strictObject({type: z.literal("set-value"), device: name, parameter: path, value: z.number(), page: text.optional()}),
        z.strictObject({
            type: z.literal("choose-value"), device: name, parameter: path, value: z.number(), choice: text, page: text.optional()
        }),
        z.strictObject({
            type: z.literal("choose-menu"), device: name, field: path, value: z.int(), menu: text, choice: text
        }),
        z.strictObject({type: z.literal("rename"), instrument: name, name: text}),
        z.strictObject({type: z.literal("listen")}),
        z.strictObject({type: z.literal("choose-sound"), device: name, sound: text, hint: text})
    ])

    const madeBy = (action: TutorialAction): Option<Made> => {
        switch (action.type) {
            case "add-instrument":
            case "add-plugin":
                return Option.wrap({name: action.as, kind: "instrument"})
            case "add-effect":
            case "add-midi-effect":
            case "add-script":
                return Option.wrap({name: action.as, kind: "effect"})
            case "create-region":
                return Option.wrap({name: action.as, kind: "region"})
            case "place-sample":
                return Option.wrap({name: action.as, kind: "sample"})
            default:
                return Option.None
        }
    }

    const neededBy = (action: TutorialAction): Option<Needed> => {
        switch (action.type) {
            case "add-effect":
            case "add-midi-effect":
            case "add-script":
            case "create-region":
            case "rename":
                return Option.wrap({name: action.instrument, kinds: ["instrument"]})
            case "draw-notes":
            case "loop-region":
                return Option.wrap({name: action.region, kinds: ["region"]})
            case "region-length":
                return Option.wrap({name: action.region, kinds: ["region", "sample"]})
            case "set-volume":
                return Option.wrap({name: action.track, kinds: ["instrument", "sample"]})
            case "set-value":
            case "choose-value":
            case "choose-menu":
            case "choose-sound":
                return Option.wrap({name: action.device, kinds: ["instrument", "effect"]})
            default:
                return Option.None
        }
    }

    // what a step sets, and to what. A second value for it would reopen the first step.
    const settingOf = (action: TutorialAction): Option<Setting> => {
        switch (action.type) {
            case "set-key":
                return Option.wrap({target: "key", value: `${action.root}:${action.scale}`})
            case "add-chord":
                return Option.wrap({
                    target: `chord at bar ${action.bar}, pulse ${action.start ?? 0}`,
                    value: `${action.degree}:${action.duration ?? "bar"}`
                })
            case "set-tempo":
                return Option.wrap({target: "tempo", value: String(action.bpm)})
            case "set-volume":
                return Option.wrap({target: `volume of "${action.track}"`, value: String(action.value)})
            case "set-value":
            case "choose-value":
                return Option.wrap({target: `"${action.parameter}" of "${action.device}"`, value: String(action.value)})
            case "choose-menu":
                return Option.wrap({target: `"${action.field}" of "${action.device}"`, value: String(action.value)})
            case "loop-bars":
                return Option.wrap({target: "loop", value: `${action.bar}:${action.bars}`})
            case "loop-region":
                return Option.wrap({target: `repeated part of "${action.region}"`, value: String(action.duration)})
            case "region-length":
                return Option.wrap({target: `length of "${action.region}"`, value: String(action.bars)})
            case "rename":
                return Option.wrap({target: `name of "${action.instrument}"`, value: action.name})
            case "choose-sound":
                return Option.wrap({target: `sound of "${action.device}"`, value: action.sound})
            default:
                return Option.None
        }
    }

    const schema: z.ZodType<Tutorial> = z.strictObject({
        version: z.literal(1),
        name: text,
        chapters: z.array(z.strictObject({
            headline: text,
            steps: z.array(z.strictObject({text, action})).min(1)
        })).min(1),
        closing: text
    }).superRefine(({chapters}, context) => {
        const known = new Map<string, Kind>()
        const settings = new Map<string, string>()
        chapters.forEach(({steps}, chapter) => steps.forEach(({action}, step) => {
            const report = (message: string): void =>
                context.addIssue({code: "custom", path: ["chapters", chapter, "steps", step, "action"], message})
            neededBy(action).ifSome(({name, kinds}) => {
                if (!kinds.some(kind => known.get(name) === kind)) {
                    report(`No earlier step makes the ${kinds.join(" or ")} "${name}"`)
                }
            })
            settingOf(action).ifSome(({target, value}) => {
                if ((settings.get(target) ?? value) !== value) {report(`An earlier step sets the ${target} to another value`)}
                settings.set(target, value)
            })
            madeBy(action).ifSome(({name, kind}) => {
                if (known.has(name)) {report(`The name "${name}" is already taken`)}
                known.set(name, kind)
            })
        }))
    })

    // the message names each mistake with its place
    export const parse = (json: unknown): Tutorial => {
        const {data, error} = schema.safeParse(json)
        return isDefined(data) ? data : panic(isDefined(error) ? z.prettifyError(error) : "The tutorial could not be read.")
    }
}
