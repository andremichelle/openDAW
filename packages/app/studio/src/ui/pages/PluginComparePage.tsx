import css from "./PluginComparePage.sass?inline"
import {DefaultObservableValue, EmptyExec, Errors, isDefined, MutableObservableOption, Nullable, Terminator} from "@opendaw/lib-std"
import {createElement, PageContext, PageFactory} from "@opendaw/lib-jsx"
import {Events, Files, Html} from "@opendaw/lib-dom"
import {Promises} from "@opendaw/lib-runtime"
import {AudioData} from "@opendaw/lib-dsp"
import {Colors, IconSymbol} from "@opendaw/studio-enums"
import {FilePickerAcceptTypes, PluginStorage} from "@opendaw/studio-core"
import {Button} from "@opendaw/plugin-ui"
import {StudioService} from "@/service/StudioService"
import {UpdateComparison} from "@/service/UpdateComparison"
import {Icon} from "@/ui/components/Icon"
import {ProgressBar} from "@/ui/components/ProgressBar"
import {ScrollFade} from "@/ui/components/ScrollFade"
import {SamplePlayer} from "@/ui/pages/sample-editor/SamplePlayer"

const className = Html.adoptStyleSheet(css, "PluginComparePage")

export type PluginCompareResult = UpdateComparison.Result | { readonly status: "error", readonly message: string }

declare global {
    interface Window {
        // for the openDAW Community, which measures a new version before its author publishes it: both files as base64
        openDAWPluginCompare?: (format: UpdateComparison.Format, older: string, newer: string) => Promise<PluginCompareResult>
    }
}

type Slot = { readonly file: MutableObservableOption<File>, readonly name: HTMLElement }

const formatOf = ({name}: File): UpdateComparison.Format => name.toLowerCase().endsWith(PluginStorage.Extension) ? "odplug" : "wclap"

const reasonOf = (error: unknown): string => error instanceof Error ? error.message : String(error)

const decode = (base64: string): ArrayBuffer => Uint8Array.from(atob(base64), char => char.charCodeAt(0)).buffer

const audioOf = ({frames}: UpdateComparison.Rendering): AudioData => {
    const audio = AudioData.create(UpdateComparison.SampleRate, frames.at(0)?.length ?? 0, frames.length)
    frames.forEach((channel, index) => audio.frames[index].set(channel))
    return AudioData.zeroNonFinite(audio)
}

const resultOf = ({status, reason}: UpdateComparison.Report): string => {
    switch (status) {
        case "same":
            return "Sounds the same"
        case "silent":
            return "Same, the plugin does not change the sound here"
        case "different":
            return `${reason.charAt(0).toUpperCase()}${reason.slice(1)}`
        case "broken":
            return `Broken: ${reason}`
    }
}

const verdictOf = (result: UpdateComparison.Result): string => {
    switch (result.status) {
        case "same":
            return "Projects made with the older version open and sound the same with the new one."
        case "different":
            return `The new version does not sound the same. ${result.reason}.`
        case "broken":
            return `Projects made with the older version break with the new one. ${result.reason}.`
    }
}

// Two versions of a plugin against each other: for authors before they publish, and for the openDAW Community, which opens this
// page in a browser of its own
export const PluginComparePage: PageFactory<StudioService> = ({lifecycle, service}: PageContext<StudioService>) => {
    const player = lifecycle.own(new SamplePlayer(service.audioContext))
    const rows = lifecycle.own(new Terminator())
    const progress = lifecycle.own(new DefaultObservableValue(0.0))
    const running = lifecycle.own(new DefaultObservableValue(false))
    const verdict: HTMLElement = <p className="verdict" role="status"/>
    const list: HTMLElement = <div className="list"/>
    const slotOf = (): Slot => ({
        file: lifecycle.own(new MutableObservableOption<File>()), name: <span className="file">No file</span>
    })
    const [older, newer] = [slotOf(), slotOf()]
    const say = (text: string, kind: Nullable<UpdateComparison.Result["status"]> = null): void => {
        verdict.textContent = text
        verdict.className = isDefined(kind) ? `verdict ${kind}` : "verdict"
    }
    const clear = (): void => {
        rows.terminate()
        player.stop()
        Html.empty(list)
        progress.setValue(0.0)
        list.append(<h4>Test project</h4>, <h4>Result</h4>, <h4>Older</h4>, <h4>New</h4>)
    }
    const choose = async ({file, name}: Slot): Promise<void> => {
        if (running.getValue()) {return}
        const picked = await Promises.tryCatch(Files.open(FilePickerAcceptTypes.AnyPluginFiles))
        if (picked.status === "rejected") {
            if (!Errors.isAbort(picked.error)) {throw picked.error}
            return
        }
        const chosen = picked.value.at(0)
        if (!isDefined(chosen)) {return}
        file.wrap(chosen)
        name.textContent = chosen.name
        clear()
        say(older.file.nonEmpty() && newer.file.nonEmpty() ? "Ready to compare." : "Choose the other file.")
    }
    const listen = (rendering: UpdateComparison.Rendering): HTMLElement => {
        const element: HTMLElement = <span className="listen" title="Play / Stop"><Icon symbol={IconSymbol.Play}/></span>
        if (rendering.frames.length === 0) {
            element.classList.add("absent")
            return element
        }
        rows.own(Events.subscribe(element, "click", () => {
            const active = element.classList.contains("playing")
            player.stop()
            if (active) {return}
            const audio = audioOf(rendering)
            service.audioContext.resume().then(() => {
                player.play(audio, {from: 0, to: audio.numberOfFrames}, false)
                element.classList.add("playing")
            }, EmptyExec)
        }))
        rows.own(player.isPlaying.subscribe(owner => {if (!owner.getValue()) {element.classList.remove("playing")}}))
        return element
    }
    const compare = async (): Promise<void> => {
        if (running.getValue()) {return}
        const [before, after] = [older.file.unwrapOrNull(), newer.file.unwrapOrNull()]
        if (!isDefined(before) || !isDefined(after)) {return say("Choose both files first.")}
        const format = formatOf(before)
        if (format !== formatOf(after)) {return say("Both files must be of the same kind, two odPlugs or two WebCLAPs.")}
        clear()
        running.setValue(true)
        say("Comparing…")
        const count = {planned: 0, done: 0}
        const result = await Promises.tryCatch(Promise.all([before.arrayBuffer(), after.arrayBuffer()])
            .then(([before, after]) => UpdateComparison.compare(service, format, before, after, {
                onPlan: cases => {count.planned += cases},
                onReport: report => {
                    count.done++
                    progress.setValue(count.done / count.planned)
                    list.append(<div className="label">{report.label}</div>,
                        <div className={`result ${report.status}`}>{resultOf(report)}</div>, listen(report.older), listen(report.newer))
                }
            })))
        running.setValue(false)
        progress.setValue(1.0)
        if (result.status === "rejected") {return say(`These files could not be compared. ${reasonOf(result.error)}`, "broken")}
        say(verdictOf(result.value), result.value.status)
    }
    const row = (label: string, slot: Slot): ReadonlyArray<HTMLElement> => [
        <span>{label}</span>,
        <Button lifecycle={lifecycle} onClick={() => choose(slot).then(EmptyExec)} appearance={{framed: true, color: Colors.blue}}>
            <span>Choose…</span>
        </Button>,
        slot.name
    ]
    window.openDAWPluginCompare = async (format, older, newer): Promise<PluginCompareResult> => {
        const result = await Promises.tryCatch(UpdateComparison.compare(service, format, decode(older), decode(newer)))
        return result.status === "resolved" ? result.value : {status: "error", message: reasonOf(result.error)}
    }
    lifecycle.own({terminate: () => {delete window.openDAWPluginCompare}})
    clear()
    say("Choose both files.")
    const wrapper: HTMLElement = <div className="list-wrapper">{list}</div>
    ScrollFade.install(lifecycle, wrapper)
    return (
        <div className={className}>
            <h1>Compare Two Plugin Versions</h1>
            <p className="note">
                Makes short test projects with the older version, updates them to the new one and measures the difference. The
                openDAW Community does the same before a new version is published. The files stay on this computer, their code
                runs here: only compare plugins from people you trust.
            </p>
            <div className="files">
                {row("Older version", older)}
                {row("New version", newer)}
            </div>
            <div className="run">
                <Button lifecycle={lifecycle} onClick={() => compare().then(EmptyExec)} appearance={{framed: true, color: Colors.green}}>
                    <span>Compare</span>
                </Button>
                <ProgressBar lifecycle={lifecycle} progress={progress}/>
            </div>
            {verdict}
            {wrapper}
        </div>
    )
}
