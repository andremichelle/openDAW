import {clamp, DefaultObservableValue, int, isDefined, Optional, Terminable, Terminator} from "@opendaw/lib-std"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {InfoLine} from "../../synth-parts/editor/InfoLine"
import {ZappelGrooves} from "./ZappelGrooves"
import {ZappelKeys} from "./ZappelKeys"
import {ZappelLabels} from "./ZappelLabels"
import {ZappelPattern} from "./ZappelPattern"

/** what the buttons mean at the moment */
export type ZappelMode = "play" | "track" | "ideas" | "mixer" | "tempo" | "tricks" | "magic"
export type ZappelButton = "record" | "play" | "stop" | "minus" | "plus" | "shift"
export type ZappelView = {
    readonly label: string
    readonly small?: string
    readonly lit?: boolean
    readonly dim?: boolean
    readonly selected?: boolean
    readonly color?: string
}
/** what a finger on a key goes on to do */
export type ZappelTouch = { readonly slides?: boolean, readonly end?: () => void }

const {Middle, Places, Steps, StepPulses, Tracks, TrickLane, isDrum, pathOf} = ZappelPattern
const {Tracks: TrackLabels, Magics, Touches, Tricks, Scales} = ZappelLabels
const TricksField = 90
const Quiet = 0.55
const Normal = 0.8

/** the state of one surface and what its buttons do, the hardware of this kind works alike */
export class ZappelMachine {
    readonly mode: DefaultObservableValue<ZappelMode>
    readonly recording: DefaultObservableValue<boolean>
    readonly track: DefaultObservableValue<int>
    readonly page: DefaultObservableValue<int>
    readonly info: InfoLine = new InfoLine()
    /** tells the surface to draw its buttons again */
    readonly changed: DefaultObservableValue<int>
    readonly marked: Set<int> = new Set()
    readonly #context: PluginEditorContext
    readonly #sounding: Map<int, int> = new Map()
    readonly #lastPlace: Array<int> = Array.from({length: Tracks}, () => Middle)
    #touchId: int = 0
    // a mode button that is held ends its mode when it is let go, if anything was pressed meanwhile
    #modeHeld: boolean = false
    #modeUsed: boolean = false
    #component: int = 1
    #heldStep: Optional<int> = undefined
    #heldUsed: boolean = false
    #cursor: int = 0
    #playing: Int32Array = new Int32Array(Tracks + 1).fill(-1)
    #copying: boolean = false
    #groove: int = -1
    #tricks: int = 0
    #copied: Optional<ReadonlyArray<int>> = undefined

    constructor(context: PluginEditorContext) {
        const {fields, parameters, project} = context
        const lifecycle = context.lifecycle.own(new Terminator())
        this.#context = context
        this.mode = lifecycle.own(new DefaultObservableValue<ZappelMode>("play"))
        this.recording = lifecycle.own(new DefaultObservableValue<boolean>(false))
        this.track = lifecycle.own(new DefaultObservableValue<int>(fields.number("track").getValue()))
        this.page = lifecycle.own(new DefaultObservableValue<int>(0))
        this.changed = lifecycle.own(new DefaultObservableValue<int>(0))
        const update = () => this.update()
        lifecycle.ownAll(
            this.mode.subscribe(update),
            this.recording.subscribe(update),
            fields.number("track").subscribe(owner => {
                this.track.setValue(owner.getValue())
                update()
            }),
            parameters.number("patternIndex").subscribe(update),
            project.isPlaying.subscribe(update),
            project.subscribeToUpdates(update),
            project.integers(1, steps => {
                if (steps.subarray(0, Tracks + 1).every((step, index) => step === this.#playing[index])) {return}
                this.#playing.set(steps.subarray(0, Tracks + 1))
                update()
            }),
            Terminable.create(() => {if (this.#tricks !== 0) {project.override(TricksField, 0)}})
        )
        this.#explainTrack()
    }

    update(): void {this.changed.setValue(this.changed.getValue() + 1)}

    /** the step that sounds, or the one step recording writes next */
    playingStep(): int {
        const {project, parameters} = this.#context
        if (!project.isPlaying.getValue()) {return this.recording.getValue() && this.mode.getValue() === "play" ? this.#cursor : -1}
        if (this.mode.getValue() === "tricks") {return Math.floor(project.position.getValue() / StepPulses) % Steps}
        // another idea of the chain may sound
        return parameters.number("chain").getValue() > 1 && this.#playing[Tracks] !== ZappelPattern.current(this.#context) ? -1 : this.#playing[this.track.getValue()]
    }

    /** the idea that sounds */
    soundingIdea(): int {return this.#context.project.isPlaying.getValue() ? this.#playing[Tracks] : -1}

    selectTrack(track: int): void {
        const {edit, fields} = this.#context
        if (track !== this.track.getValue()) {
            edit(() => fields.number("track").setValue(track))
            this.marked.clear()
            this.#cursor = 0
        }
        this.#explainTrack()
    }

    pressMode(mode: ZappelMode): void {
        this.#copying = false
        this.marked.clear()
        if (this.mode.getValue() === mode) {
            this.#modeHeld = false
            this.mode.setValue("play")
            return this.#explainTrack()
        }
        this.#modeHeld = true
        this.#modeUsed = false
        this.mode.setValue(mode)
        this.#explainMode(mode)
    }

    releaseMode(): void {
        if (this.#modeHeld && this.#modeUsed) {
            this.mode.setValue("play")
            this.marked.clear()
        }
        this.#modeHeld = false
    }

    button(name: ZappelButton): ZappelView {
        const mode = this.mode.getValue()
        const {project} = this.#context
        switch (name) {
            case "record":
                return mode === "track" ? {label: "⚄", small: "neuer Klang"} : {label: "●\uFE0E", small: "aufnehmen", lit: this.recording.getValue(), color: "#ff5a4f"}
            case "play":
                return {label: "▶\uFE0E", small: "abspielen", lit: project.isPlaying.getValue(), color: "#3fcf8e"}
            case "stop":
                return {label: "■\uFE0E", small: mode === "track" ? "Spur leeren" : mode === "ideas" ? "Idee leeren" : mode === "magic" ? "Zauber weg" : "stopp"}
            case "minus":
                return {label: "−", small: mode === "track" ? "schieben" : mode === "tempo" ? "langsamer" : "tiefer"}
            case "plus":
                return {label: "+", small: mode === "track" ? "schieben" : mode === "tempo" ? "schneller" : "höher"}
            case "shift":
                return mode === "ideas" ? {label: "⧉", small: "kopieren", lit: this.#copying, color: "#ffc83d"}
                    : {label: "✦\uFE0E", small: "Zauber", lit: mode === "magic", color: "#8ee05f"}
        }
    }

    press(name: ZappelButton): void {
        const {project} = this.#context
        const mode = this.mode.getValue()
        this.#modeUsed = true
        switch (name) {
            case "record": {
                if (mode === "track") {return this.#diceSound()}
                this.recording.setValue(!this.recording.getValue())
                this.#cursor = 0
                if (!this.recording.getValue()) {return this.info.show("Aufnahme aus", "Was du jetzt spielst, wird nicht gemerkt")}
                return this.info.show("Aufnahme an", project.isPlaying.getValue()
                    ? "Spiel auf den Tasten, es landet in den Schritten" : "Jede Taste füllt den nächsten Schritt. Mit ▶ nimmst du im Takt auf")
            }
            case "play": return project.play(!project.isPlaying.getValue())
            case "stop": {
                if (mode === "track") {return this.#clearTrack()}
                if (mode === "ideas") {return this.#clearIdea()}
                if (mode === "magic") {return this.#clearMagic()}
                this.recording.setValue(false)
                return project.play(false)
            }
            case "minus": return this.#shift(-1)
            case "plus": return this.#shift(1)
            case "shift": {
                if (mode !== "ideas") {return this.pressMode("magic")}
                this.#copying = !this.#copying
                this.info.show("Kopieren", this.#copying ? "Tipp auf die Idee, in die es soll" : "Abgebrochen")
                return this.update()
            }
        }
    }

    step(slot: int): ZappelView {
        const context = this.#context
        const {parameters} = context
        const track = this.track.getValue()
        const {color} = TrackLabels[track]
        switch (this.mode.getValue()) {
            case "play":
            case "magic": {
                const {on, place, magic, loudness, length} = ZappelPattern.stepOf(context, track, slot)
                const label = !on ? String(slot + 1) : isDrum(track) ? ["●\uFE0E", "•", "⬤"][loudness] : ZappelPattern.noteName(context, place)
                const small = !on ? "" : magic > 0 ? Magics[magic].name : length === 2 ? "lang" : length === 1 ? "kurz" : ""
                return {label, small, lit: on, color, selected: this.marked.has(slot) || this.#heldStep === slot, dim: slot >= this.#number("Length")}
            }
            case "track":
                return slot < Tracks ? {label: String(slot + 1), small: TrackLabels[slot].name, lit: slot === track, color: TrackLabels[slot].color} : this.#empty()
            case "mixer": {
                if (slot >= Tracks) {return this.#empty()}
                const muted = parameters.boolean(pathOf(slot, "Mute")).getValue()
                return {label: muted ? "aus" : "an", small: TrackLabels[slot].name, lit: !muted, color: TrackLabels[slot].color}
            }
            case "ideas": {
                const {current, isUsed, Count} = ZappelPattern
                if (slot >= Count) {
                    const chain = slot - Count + 1
                    return {label: `×${chain}`, small: chain === 1 ? "nur diese" : "im Kreis", lit: chain === parameters.number("chain").getValue(), color: "#4a9dff"}
                }
                return {
                    label: String(slot + 1), small: isUsed(context, slot) ? "voll" : "leer", lit: isUsed(context, slot), color: "#8ee05f",
                    selected: slot === current(context) || slot === this.soundingIdea()
                }
            }
            case "tempo":
                return slot < 12 ? {label: ZappelPattern.Notes[slot], small: "Grundton", lit: slot === parameters.number("root").getValue(), color: "#4a9dff"} : this.#empty()
            case "tricks": {
                const mask = ZappelPattern.wordOf(context, TrickLane, slot).getValue()
                return {label: String(slot + 1), small: mask === 0 ? "" : Tricks[Math.log2(mask & -mask)].name, lit: mask !== 0, color: "#ff5a4f"}
            }
        }
    }

    key(key: int): ZappelView {
        const context = this.#context
        const track = this.track.getValue()
        const {color, sounds} = TrackLabels[track]
        const black = ZappelKeys.blackOf(key)
        const lit = Array.from(this.#sounding.values()).includes(key)
        switch (this.mode.getValue()) {
            case "play": {
                if (isDrum(track)) {return black < 0 && key < sounds.length ? {label: sounds[key].name, lit, selected: key === this.#number("Sound"), color} : this.#empty()}
                const [place, exact] = ZappelPattern.placeOf(context, ZappelKeys.toneOf(key))
                return {label: exact ? ZappelPattern.noteName(context, place) : "", small: exact && place === Middle ? "Grundton" : "", dim: !exact, lit, color}
            }
            case "track": {
                if (black >= 0) {
                    return black < sounds.length ? {label: sounds[black].name, lit: black === this.#number("Sound"), color} : this.#empty()
                }
                const tool = this.#tools()[key]
                return isDefined(tool) ? {label: tool[0]} : this.#empty()
            }
            case "ideas": {
                const groove = black < 0 ? ZappelGrooves.All.at(key) : undefined
                if (isDefined(groove)) {return {label: groove.name, small: String(groove.bpm)}}
                return key === ZappelGrooves.All.length ? {label: "Über­raschung", small: "⚄", color: "#ffc83d", lit: true} : this.#empty()
            }
            case "tempo":
                return key < Scales.length ? {label: Scales[key].name, lit: key === context.parameters.number("scale").getValue(), color: "#4a9dff"} : this.#empty()
            case "tricks": {
                const trick = this.#trickOf(key)
                return trick < 0 ? this.#empty() : {label: Tricks[trick].name, lit: (this.#tricks >> trick & 1) === 1, color: "#ff5a4f"}
            }
            case "magic": {
                const component = this.#componentOf(this.#component)
                if (black >= 0) {
                    return black < component.values.length ? {label: component.values[black], lit: black === this.#valueShown(), color: "#8ee05f"} : this.#empty()
                }
                return {label: this.#componentOf(key + 1).name, lit: key + 1 === this.#component, color: "#8ee05f"}
            }
            case "mixer": return this.#empty()
        }
    }

    pressKey(key: int): ZappelTouch {
        const context = this.#context
        const {edit, parameters} = context
        const {color} = this.key(key)
        const track = this.track.getValue()
        const {sounds} = TrackLabels[track]
        const black = ZappelKeys.blackOf(key)
        this.#modeUsed = true
        switch (this.mode.getValue()) {
            case "play": {
                if (isDrum(track)) {
                    if (black >= 0 || key >= sounds.length) {return {}}
                    if (key !== this.#number("Sound")) {this.#chooseSound(key)}
                    this.info.show(sounds[key].name, sounds[key].hint)
                    return this.#playNote(key, Middle)
                }
                return {...this.#playNote(key, ZappelPattern.placeOf(context, ZappelKeys.toneOf(key))[0]), slides: isDefined(color)}
            }
            case "track": {
                if (black >= 0 && black < sounds.length) {
                    this.#chooseSound(black)
                    this.info.show(sounds[black].name, sounds[black].hint)
                    return this.#playNote(key, Middle)
                }
                this.#tools()[key]?.[1]()
                return {}
            }
            case "ideas": {
                const groove = black < 0 ? ZappelGrooves.All.at(key) : undefined
                if (isDefined(groove)) {
                    const again = this.#groove === key
                    this.#groove = key
                    // the song may have its own tempo, so it takes a second tap
                    if (again) {
                        edit(() => context.project.setTempo(groove.bpm))
                        this.info.show(groove.name, `Das Lied läuft jetzt mit ${groove.bpm} Schlägen pro Minute`)
                    } else {
                        ZappelGrooves.apply(context, groove)
                        this.info.show(groove.name, `Drück ▶. Nochmal antippen stellt das Lied auf sein Tempo ${groove.bpm}`)
                    }
                } else if (key === ZappelGrooves.All.length) {
                    this.#groove = -1
                    ZappelGrooves.surprise(context)
                    this.info.show("Überraschung", "Eine ganz neue Idee. Nochmal tippen würfelt neu")
                }
                return {}
            }
            case "tempo": {
                if (key < Scales.length) {
                    edit(() => parameters.number("scale").setValue(key))
                    this.info.show(Scales[key].name, Scales[key].hint)
                }
                return {}
            }
            case "tricks": return this.#holdTrick(this.#trickOf(key))
            case "magic": {
                if (black < 0) {
                    this.#component = key + 1
                    this.#applyMagic(this.#componentOf(key + 1).start)
                } else if (black < this.#componentOf(this.#component).values.length) {
                    this.#applyMagic(black)
                }
                return {}
            }
            case "mixer": return {}
        }
    }

    /** a tap in the modes where the step buttons are no steps */
    tapStep(slot: int): void {
        const context = this.#context
        const {edit, parameters} = context
        this.#modeUsed = true
        switch (this.mode.getValue()) {
            case "track": {
                if (slot >= Tracks) {return}
                this.selectTrack(slot)
                // a tapped button goes back by itself
                if (!this.#modeHeld) {this.mode.setValue("play")}
                return
            }
            case "mixer": {
                if (slot >= Tracks) {return}
                const mute = parameters.boolean(pathOf(slot, "Mute"))
                edit(() => mute.setValue(!mute.getValue()))
                return this.info.show(TrackLabels[slot].name, mute.getValue() ? "macht Pause" : "spielt wieder")
            }
            case "ideas": return this.#pressIdea(slot)
            case "tempo": {
                if (slot < 12) {edit(() => parameters.number("root").setValue(slot))}
                return
            }
            case "tricks": {
                const word = ZappelPattern.wordOf(context, TrickLane, slot)
                if (word.getValue() !== 0) {return edit(() => word.setValue(0))}
                return this.info.show("Tricks aufnehmen", "Drück ● und ▶ und halte dann Tricks, sie landen hier. Antippen löscht sie")
            }
            case "magic": {
                if (!this.marked.delete(slot)) {this.marked.add(slot)}
                const {magic} = ZappelPattern.stepOf(context, this.track.getValue(), slot)
                if (magic > 0) {this.#component = magic}
                this.info.show("Zauber", this.marked.size === 0 ? "Tipp die Schritte an, die etwas Besonderes können sollen" : "Jetzt unten einen Zauber aussuchen, darüber wie stark")
                return this.update()
            }
            case "play": return
        }
    }

    /** a finger goes down on a step of the track, true when the step is new */
    holdStep(slot: int): boolean {
        const context = this.#context
        const track = this.track.getValue()
        const {on, place} = ZappelPattern.stepOf(context, track, slot)
        // a second finger further right makes the held one long
        if (isDefined(this.#heldStep) && this.#heldStep !== slot) {
            const held = this.#heldStep
            context.edit(() => ZappelPattern.change(context, track, held, {on: true, length: slot > held + 1 ? 2 : 1}))
            this.#heldUsed = true
            return true
        }
        this.#heldStep = slot
        this.#heldUsed = !on
        if (!on) {context.edit(() => ZappelPattern.change(context, track, slot, {on: true, place: this.#lastPlace[track]}))}
        if (!context.project.isPlaying.getValue()) {
            context.project.audition(ZappelPattern.keyOf(context, track, on ? place : this.#lastPlace[track]), Normal, StepPulses)
        }
        this.update()
        return !on
    }

    /** lets it go, a tap on a lit step takes it out */
    releaseStep(slot: int, painted: boolean): void {
        if (this.#heldStep !== slot) {return}
        const context = this.#context
        if (!this.#heldUsed && !painted) {this.paintStep(slot, false, true)}
        this.#heldStep = undefined
        this.update()
        if (isDrum(this.track.getValue())) {return}
        this.info.show("Schritt", "Halten und eine Taste drücken gibt ihm einen anderen Ton. Hoch und runter ziehen geht auch")
        context.mark()
    }

    paintStep(slot: int, on: boolean, first: boolean): void {
        const context = this.#context
        const track = this.track.getValue()
        const step = on ? {on, place: this.#lastPlace[track]} : ZappelPattern.Empty
        if (ZappelPattern.stepOf(context, track, slot).on !== on) {context.edit(() => ZappelPattern.change(context, track, slot, step), first)}
    }

    /** a finger moved up or down on a step: another note, or louder and quieter on a drum */
    liftStep(slot: int, from: ZappelPattern.Step, distance: int, first: boolean): void {
        const context = this.#context
        const track = this.track.getValue()
        this.#heldUsed = true
        if (isDrum(track)) {
            const loudness = [1, 0, 2][clamp([1, 0, 2][from.loudness] + Math.sign(distance), 0, 2)]
            context.edit(() => ZappelPattern.change(context, track, slot, {loudness}), first)
            return this.info.show("Betonung", Touches[0].values[loudness])
        }
        const place = clamp(from.place + distance, 0, Places - 1)
        if (place === ZappelPattern.stepOf(context, track, slot).place) {return}
        context.edit(() => ZappelPattern.change(context, track, slot, {place}), first)
        this.#lastPlace[track] = place
        context.project.audition(ZappelPattern.keyOf(context, track, place), Quiet, StepPulses)
    }

    #empty(): ZappelView {return {label: "", dim: true}}

    #number(name: string): int {return this.#context.parameters.number(pathOf(this.track.getValue(), name)).getValue()}

    #explainTrack(): void {
        const track = this.track.getValue()
        const {name, hint, sounds} = TrackLabels[track]
        this.info.show(`${name}: ${sounds[this.#number("Sound")].name}`, hint)
    }

    #explainMode(mode: ZappelMode): void {
        const texts: Readonly<Record<ZappelMode, readonly [string, string]>> = {
            play: ["Spielen", "Oben Schritte setzen, unten Töne spielen"],
            track: ["Spur", "Oben eine Spur aussuchen, unten ihren Klang"],
            ideas: ["Ideen", "Oben acht Speicher, unten fertige Beats zum Loslegen"],
            mixer: ["Mischer", "Oben Spuren an und aus, rechts die Regler für alle zusammen"],
            tempo: ["Takt & Tonart", "Oben der Grundton, unten die Stimmung"],
            tricks: ["Tricks", "Unten halten, während es läuft. Auch mit mehreren Fingern"],
            magic: ["Zauber", "Erst oben Schritte antippen, dann unten einen Zauber"]
        }
        this.info.show(...texts[mode])
    }

    #playNote(key: int, place: int): ZappelTouch {
        const context = this.#context
        const {project} = context
        const track = this.track.getValue()
        const id = this.#touchId++
        this.#lastPlace[track] = place
        this.#sounding.set(id, key)
        const held = this.#heldStep
        if (isDefined(held)) {
            context.edit(() => ZappelPattern.change(context, track, held, {on: true, place}))
            this.#heldUsed = true
        } else {
            this.#recordNote(track, place)
        }
        const note = project.audition(ZappelPattern.keyOf(context, track, place), Normal)
        this.update()
        return {
            end: () => {
                note.terminate()
                this.#sounding.delete(id)
                this.update()
            }
        }
    }

    #recordNote(track: int, place: int): void {
        const context = this.#context
        if (!this.recording.getValue() || this.mode.getValue() !== "play") {return}
        if (context.project.isPlaying.getValue()) {
            const [slot] = ZappelPattern.nearest(context, track, this.playingStep()) ?? []
            if (isDefined(slot)) {context.edit(() => ZappelPattern.change(context, track, slot, {on: true, place}))}
            return
        }
        context.edit(() => ZappelPattern.change(context, track, this.#cursor, {on: true, place}))
        this.#cursor = (this.#cursor + 1) % this.#number("Length")
    }

    #chooseSound(sound: int): void {
        const {edit, parameters} = this.#context
        const track = this.track.getValue()
        edit(() => {
            parameters.number(pathOf(track, "Sound")).setValue(sound)
            TrackLabels[track].sounds[sound].start.forEach((value, index) =>
                parameters.number(pathOf(track, ZappelLabels.Pages[0].paths[index])).setValue(value))
        })
    }

    #diceSound(): void {
        const context = this.#context
        const {edit, parameters, project} = context
        const track = this.track.getValue()
        const {sounds} = TrackLabels[track]
        const sound = Math.floor(Math.random() * sounds.length)
        edit(() => {
            this.#chooseSound(sound)
            const near = (value: number, away: number): number => clamp(value + (Math.random() * 2 - 1) * away, 0, 1)
            sounds[sound].start.forEach((value, index) =>
                parameters.number(pathOf(track, ZappelLabels.Pages[0].paths[index])).setValue(near(value, index === 3 && isDrum(track) ? 0.3 : 0.25)))
            parameters.number(pathOf(track, "Decay")).setValue(near(0.5, 0.25))
        })
        project.audition(ZappelPattern.keyOf(context, track, Middle), Normal, StepPulses)
        this.info.show("Neuer Klang", `${sounds[sound].name}, frisch gewürfelt`)
    }

    #laneWords(): ReadonlyArray<int> {
        const track = this.track.getValue()
        return ZappelPattern.words(this.#context).slice(track * Steps, (track + 1) * Steps)
    }

    #tools(): ReadonlyArray<readonly [name: string, action: () => void]> {
        const context = this.#context
        const track = this.track.getValue()
        const write = (words: ReadonlyArray<int>, text: string) => {
            context.edit(() => ZappelPattern.setLane(context, track, words))
            this.info.show(TrackLabels[track].name, text)
        }
        return [
            ["Muster würfeln", () => write(ZappelGrooves.dice(Math.random, track), "Neue Schritte, frisch gewürfelt")],
            ["Spur kopieren", () => {
                this.#copied = this.#laneWords()
                this.info.show("Kopiert", "Such eine andere Spur oder Idee aus und tipp auf „Spur einfügen“")
            }],
            ["Spur einfügen", () => {if (isDefined(this.#copied)) {write(this.#copied, "Eingefügt")}}]
        ]
    }

    #shift(direction: int): void {
        const context = this.#context
        const {edit, parameters, project} = context
        const track = this.track.getValue()
        const mode = this.mode.getValue()
        if (mode === "tempo") {return edit(() => project.setTempo(clamp(Math.round(project.bpm.getValue()) + direction, 30, 300)))}
        const held = this.#heldStep
        if (mode === "play" && isDefined(held)) {
            this.#heldUsed = true
            const {place} = ZappelPattern.stepOf(context, track, held)
            return edit(() => ZappelPattern.change(context, track, held, {on: true, place: clamp(place + direction, 0, Places - 1)}))
        }
        if (mode === "track") {
            const length = this.#number("Length")
            const words = this.#laneWords()
            return edit(() => ZappelPattern.setLane(context, track, words.map((word, slot) => slot < length ? words[(slot - direction + length) % length] : word)))
        }
        const octave = parameters.number(pathOf(track, "Octave"))
        const next = clamp(octave.getValue() + direction, -2, 2)
        edit(() => octave.setValue(next))
        this.info.show("Oktave", next === 0 ? "normal" : next > 0 ? `${next} höher` : `${-next} tiefer`)
    }

    #clearTrack(): void {
        const context = this.#context
        const track = this.track.getValue()
        context.edit(() => ZappelPattern.setLane(context, track, Array.from({length: Steps}, () => 0)))
        this.info.show(TrackLabels[track].name, "Die Spur ist leer. Rückgängig holt sie zurück")
    }

    #clearIdea(): void {
        const context = this.#context
        context.edit(() => ZappelPattern.setWords(context, ZappelPattern.words(context).map(() => 0)))
        this.info.show(`Idee ${ZappelPattern.current(context) + 1}`, "ist leer. Rückgängig holt sie zurück")
    }

    #clearMagic(): void {
        const context = this.#context
        const track = this.track.getValue()
        const slots = this.marked.size > 0 ? Array.from(this.marked) : Array.from({length: Steps}, (_, slot) => slot)
        context.edit(() => slots.forEach(slot => ZappelPattern.change(context, track, slot, {magic: 0, value: 0, loudness: 0, length: 0})))
        this.info.show("Zauber weg", "Die Schritte spielen wieder ganz normal")
    }

    #pressIdea(slot: int): void {
        const context = this.#context
        const {edit, parameters, project} = context
        const {Count, words, setWords} = ZappelPattern
        if (slot >= Count) {
            const chain = slot - Count + 1
            edit(() => parameters.number("chain").setValue(chain))
            return this.info.show("Kette", chain === 1 ? "Nur diese Idee, immer wieder" : `${chain} Ideen hintereinander, jede einen Takt, dann von vorn`)
        }
        if (this.#copying) {
            const copied = words(context)
            this.#copying = false
            edit(() => {
                setWords(context, copied, slot)
                parameters.number("patternIndex").setValue(slot)
            })
            return this.info.show("Kopiert", `Jetzt bist du in Idee ${slot + 1}`)
        }
        edit(() => parameters.number("patternIndex").setValueAt(slot, project.nextBar()))
        this.info.show(`Idee ${slot + 1}`, project.isPlaying.getValue() ? "kommt mit dem nächsten Takt" : "ausgesucht")
    }

    #trickOf(key: int): int {
        const black = ZappelKeys.blackOf(key)
        return black < 0 ? key : ZappelKeys.Whites + black < Tricks.length ? ZappelKeys.Whites + black : -1
    }

    #holdTrick(trick: int): ZappelTouch {
        if (trick < 0) {return {}}
        const context = this.#context
        const {edit, project} = context
        const set = (mask: int) => {
            this.#tricks = mask
            project.override(TricksField, mask)
            this.update()
        }
        const recorder = new Terminator()
        const write = () => {
            const word = ZappelPattern.wordOf(context, TrickLane, Math.floor(project.position.getValue() / StepPulses) % Steps)
            if ((word.getValue() >> trick & 1) === 0) {edit(() => word.setValue(word.getValue() | 1 << trick), false)}
        }
        this.info.show(Tricks[trick].name, Tricks[trick].hint)
        set(this.#tricks | 1 << trick)
        if (this.recording.getValue() && project.isPlaying.getValue()) {
            context.mark()
            write()
            recorder.own(project.position.subscribe(write))
        }
        return {
            end: () => {
                recorder.terminate()
                set(this.#tricks & ~(1 << trick))
            }
        }
    }

    // the magic, then how loud and long
    #componentOf(component: int): ZappelLabels.Magic {return component < Magics.length ? Magics[component] : Touches[component - Magics.length]}

    #valueShown(): int {
        const [slot] = Array.from(this.marked).slice(-1)
        if (!isDefined(slot)) {return -1}
        const step = ZappelPattern.stepOf(this.#context, this.track.getValue(), slot)
        return this.#component < Magics.length ? step.magic === this.#component ? step.value : -1 : step[Touches[this.#component - Magics.length].key]
    }

    #applyMagic(value: int): void {
        const context = this.#context
        const track = this.track.getValue()
        const component = this.#component
        const {name, hint, values} = this.#componentOf(component)
        if (this.marked.size === 0) {
            this.info.show(name, `${hint}. Tipp erst oben die Schritte an, die das können sollen`)
            return this.update()
        }
        const change = component < Magics.length ? {magic: component, value} : {[Touches[component - Magics.length].key]: value}
        context.edit(() => this.marked.forEach(slot => ZappelPattern.change(context, track, slot, {on: true, ...change})))
        this.info.show(`${name}: ${values[value]}`, hint)
        this.update()
    }
}
