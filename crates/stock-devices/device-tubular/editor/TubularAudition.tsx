import css from "./TubularAudition.sass?inline"
import {byte, EmptyExec, Errors, int, isDefined, tryCatch, UUID} from "@opendaw/lib-std"
import {createElement, replaceChildren} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import {PPQN} from "@opendaw/lib-dsp"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {Dx7Sysex} from "./Dx7Sysex"
import {TubularCartridge, TubularCartridges} from "./TubularCartridges"
import {TubularPreset} from "./TubularPreset"

const className = Html.adoptStyleSheet(css, "TubularAudition")

// steps through the voices of the bundled banks, keepers persist in localStorage (development builds only)
export namespace TubularAudition {
    const StorageKey = "tubular-audition-keepers"
    const Phrase: ReadonlyArray<byte> = [48, 55, 60, 64]

    const keeperKey = (cartridge: TubularCartridge, index: int): string => `${cartridge.file}#${index}`

    const loadKeepers = (): Set<string> => {
        const stored = tryCatch(() => localStorage.getItem(StorageKey))
        if (stored.status === "failure" || !isDefined(stored.value)) {return new Set()}
        const text = stored.value
        const parsed = tryCatch((): unknown => JSON.parse(text))
        return parsed.status === "success" && Array.isArray(parsed.value)
            ? new Set(parsed.value.filter((entry: unknown): entry is string => typeof entry === "string")) : new Set()
    }

    const storeKeepers = (keepers: ReadonlySet<string>): void => {
        tryCatch(() => localStorage.setItem(StorageKey, JSON.stringify(Array.from(keepers))))
    }

    // the dialog's body, it loads the bundled banks itself
    export const view = (context: PluginEditorContext): PluginEditorContext.DialogBody => {
        const {ui, project, fields} = context
        const factory = DefaultFactory.of(context)
        const keepers = loadKeepers()
        const banks: Array<TubularCartridge> = []
        const cursor = {bank: 0, index: 0}
        const audition = (): void => {
            Phrase.forEach((pitch, step) => setTimeout(() => project.audition(pitch, 0.8, PPQN.Quarter), step * 110))
            setTimeout(() => Phrase.forEach(pitch => project.audition(pitch + 12, 0.7, PPQN.Bar)), 600)
        }
        const bankLabel: HTMLElement = <span/>
        const status: HTMLElement = <span className="status"/>
        const list: HTMLElement = <ol className="voices"/>
        const content: HTMLElement = <div className={className} tabIndex={0}/>
        const select = (nextBank: int, nextIndex: int, play: boolean): void => {
            cursor.bank = (nextBank + banks.length) % banks.length
            const count = banks[cursor.bank].voices.length
            cursor.index = (nextIndex + count) % count
            context.edit(() => TubularPreset.apply(fields, banks[cursor.bank].voices[cursor.index].data))
            render()
            if (play) {audition()}
        }
        const toggleKeeper = (): void => {
            const key = keeperKey(banks[cursor.bank], cursor.index)
            if (keepers.has(key)) {keepers.delete(key)} else {keepers.add(key)}
            storeKeepers(keepers)
            render()
        }
        const loadFile = (): Promise<void> => context.services.openFiles({types: [{description: "DX7 SysEx", accept: {"application/octet-stream": [".syx"]}}]})
            .then(async ([file]) => {
                const bytes = new Uint8Array(await file.arrayBuffer())
                const decoded = tryCatch(() => Dx7Sysex.decode(bytes))
                if (decoded.status === "failure") {
                    ui.notify(`Not a DX7 dump: ${file.name}`, "Warning")
                    return
                }
                const name = file.name.replace(/\.syx$/i, "")
                banks.push({name, file: file.name, author: name, license: "loaded from file", source: "", voices: decoded.value})
                select(banks.length - 1, 0, true)
            }, (error: unknown) => {if (!Errors.isAbort(error)) {ui.notify(String(error), "Warning")}})
        const render = (): void => {
            const cartridge = banks[cursor.bank]
            bankLabel.textContent = cartridge.name
            status.textContent = `${cursor.bank + 1} / ${banks.length}  ·  keepers: ${keepers.size}`
            const items: ReadonlyArray<HTMLElement> = cartridge.voices.map((voice, voiceIndex) => {
                const key = keeperKey(cartridge, voiceIndex)
                const classes = Html.buildClassList("voice", voiceIndex === cursor.index && "current", keepers.has(key) && "keeper")
                return (
                    <li className={classes} onclick={() => select(cursor.bank, voiceIndex, true)}>
                        <span className="index">{String(voiceIndex + 1).padStart(2, "0")}</span>
                        <span className="name">{voice.name}</span>
                        <span className="star" onclick={(event: MouseEvent) => {
                            event.stopPropagation()
                            select(cursor.bank, voiceIndex, false)
                            toggleKeeper()
                        }}>{keepers.has(key) ? "★" : "☆"}</span>
                    </li>
                )
            })
            replaceChildren(list, ...items)
            items.at(cursor.index)?.scrollIntoView({block: "nearest"})
        }
        content.addEventListener("keydown", (event: KeyboardEvent) => {
            if (banks.length === 0) {return}
            switch (event.code) {
                case "ArrowRight": select(cursor.bank, cursor.index + 1, true); break
                case "ArrowLeft": select(cursor.bank, cursor.index - 1, true); break
                case "ArrowDown": select(cursor.bank + 1, 0, true); break
                case "ArrowUp": select(cursor.bank - 1, 0, true); break
                case "Space": audition(); break
                case "KeyK": toggleKeeper(); break
                default: return
            }
            event.preventDefault()
            event.stopPropagation()
        })
        const keeperEntries = (): ReadonlyArray<{ cartridge: TubularCartridge, index: int }> => banks.flatMap(cartridge =>
            cartridge.voices.map((_, voiceIndex) => ({cartridge, index: voiceIndex}))
                .filter(({cartridge: owner, index}) => keepers.has(keeperKey(owner, index))))
        // every keeper becomes an instrument preset: the voice is written into this device, the current voice comes back
        const savePresets = async (): Promise<void> => {
            const entries = keeperEntries()
            if (entries.length === 0) {
                ui.notify("No keepers marked.", "Warning")
                return
            }
            const restore = TubularPreset.read(fields)
            const restoreLoad = fields.number("voiceLoad").getValue()
            const saved = {count: 0}
            for (const {cartridge, index} of entries) {
                const voice = cartridge.voices[index]
                context.edit(() => TubularPreset.apply(fields, voice.data), false)
                const uuid = UUID.toString(await UUID.sha256(voice.data.slice().buffer))
                const failure = await project.savePreset({uuid, name: voice.name, description: cartridge.credit ?? ""})
                    .then(() => null, (error: unknown) => error)
                if (isDefined(failure)) {
                    ui.notify(`Failed at ${voice.name}: ${failure}`, "Warning")
                    break
                }
                keepers.delete(keeperKey(cartridge, index))
                saved.count++
            }
            storeKeepers(keepers)
            context.edit(() => {
                TubularPreset.apply(fields, restore)
                fields.number("voiceLoad").setValue(restoreLoad + 1)
            }, false)
            render()
            ui.notify(`${saved.count} preset(s) saved.`, "Checkbox")
        }
        const exportList = (): void => {
            const json = JSON.stringify(keeperEntries().map(({cartridge, index}) =>
                ({file: cartridge.file, index, name: cartridge.voices[index].name})), null, 2)
            context.services.saveFile(new TextEncoder().encode(json).buffer, {
                suggestedName: "tubular-keepers.json",
                types: [{description: "JSON", accept: {"application/json": [".json"]}}]
            }).then(EmptyExec, (error: unknown) => {if (!Errors.isAbort(error)) {ui.notify(String(error), "Warning")}})
        }
        const bankEntries = (): ReadonlyArray<PluginEditorContext.MenuEntry> => [
            ...banks.map((cartridge, bankIndex) => ({
                label: cartridge.name, checked: bankIndex === cursor.bank, action: () => {
                    select(bankIndex, 0, true)
                    content.focus()
                }
            })),
            {label: "Load DX7 .syx…", separatorBefore: true, action: () => {loadFile().finally(() => content.focus())}}
        ]
        TubularCartridges.load().then(list => {
            banks.push(...list)
            select(cursor.bank, cursor.index, false)
            content.focus()
        }, (error: unknown) => ui.notify(String(error), "Warning"))
        replaceChildren(content,
            <div className="bank">
                {factory.menuButton(bankLabel, bankEntries, {colored: false})}
                {status}
            </div>,
            list,
            <div className="help">← → voice · ↑ ↓ bank · space play · K keep · click a row to play, the star to keep</div>)
        return {
            element: content, buttons: [
                {text: "Export list", action: () => {
                    exportList()
                    content.focus()
                }},
                {text: "Save keepers as presets", action: () => {
                    savePresets().then(() => content.focus(), (error: unknown) => ui.notify(String(error), "Warning"))
                }},
                {text: "Close", primary: true, action: close => close()}
            ]
        }
    }
}
