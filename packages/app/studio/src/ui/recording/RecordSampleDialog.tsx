import css from "./RecordSampleDialog.sass?inline"
import {WheelScrolling} from "@/ui/timeline/WheelScrolling"
import {
    ByteArrayInput,
    DefaultObservableValue,
    EmptyExec,
    int,
    MutableObservableOption,
    Option,
    Progress,
    RuntimeNotifier,
    RuntimeSignal,
    Terminable,
    Terminator,
    tryCatch,
    UUID
} from "@opendaw/lib-std"
import {AudioData, gainToDb} from "@opendaw/lib-dsp"
import {Peaks, SamplePeaks} from "@opendaw/lib-fusion"
import {Promises} from "@opendaw/lib-runtime"
import {createElement, replaceChildren} from "@opendaw/lib-jsx"
import {AnimationFrame, Events, Html} from "@opendaw/lib-dom"
import {Sample} from "@opendaw/studio-adapters"
import {
    AudioDevices,
    CanvasPainter,
    ProjectSignals,
    ResourceStructures,
    SampleStorage,
    StructureFile,
    Workers
} from "@opendaw/studio-core"
import {Colors, IconSymbol} from "@opendaw/studio-enums"
import {Button, Checkbox} from "@opendaw/plugin-ui"
import {Dialog} from "@/ui/components/Dialog"
import {Icon} from "@/ui/components/Icon"
import {HorizontalPeakMeter} from "@/ui/components/HorizontalPeakMeter"
import {DropDown} from "@/ui/composite/DropDown"
import {Surface} from "@/ui/surface/Surface"
import {StudioService} from "@/service/StudioService"
import {SampleRange} from "@/ui/pages/sample-editor/SampleDocument"
import {SamplePainter} from "@/ui/pages/sample-editor/SamplePainter"
import {SamplePlayer} from "@/ui/pages/sample-editor/SamplePlayer"
import {SampleViewport} from "@/ui/pages/sample-editor/SampleViewport"
import {SampleRecorder} from "./SampleRecorder"
import {RecordingTake} from "./RecordingTake"

const className = Html.adoptStyleSheet(css, "RecordSampleDialog")

const DefaultInput = ""
const EdgeDistance = 6 // css px around a trim edge that grab it
const TabWidth = 3
const TabHeight = 8
const MinSeconds = 0.01
const remembered: { deviceId: string, channels: 1 | 2, normalize: boolean, fade: boolean } =
    {deviceId: DefaultInput, channels: 2, normalize: false, fade: false}
const running = new MutableObservableOption<Promise<Option<Sample>>>()

export namespace RecordSampleDialog {
    export const open = (service: StudioService): Promise<Option<Sample>> => {
        if (running.nonEmpty()) {return Promise.resolve(Option.None)}
        const lifecycle = new Terminator()
        const inputLifecycle = lifecycle.own(new Terminator())
        const {resolve, promise} = Promise.withResolvers<Option<Sample>>()
        const context = service.audioContext
        const player = lifecycle.own(new SamplePlayer(context))
        const viewport = new SampleViewport()
        const deviceId = new DefaultObservableValue<string>(remembered.deviceId)
        const channels = new DefaultObservableValue<1 | 2>(remembered.channels)
        const recorder = new MutableObservableOption<SampleRecorder>()
        const take = new MutableObservableOption<AudioData>()
        const peaks = new MutableObservableOption<Peaks>()
        const view = new MutableObservableOption<AudioData>()
        const normalize = new DefaultObservableValue<boolean>(remembered.normalize)
        const fade = new DefaultObservableValue<boolean>(remembered.fade)
        const options = (): RecordingTake.Options => ({normalize: normalize.getValue(), fade: fade.getValue()})
        const range = new DefaultObservableValue<SampleRange>({from: 0, to: 0})
        const isRecording = new DefaultObservableValue(false)
        const saving = new DefaultObservableValue(false)
        const noTake = new DefaultObservableValue(true)
        const cannotUse = new DefaultObservableValue(true)
        const hint = new DefaultObservableValue("Opening the input...")
        const peaksInDb = new Float32Array(2).fill(Number.NEGATIVE_INFINITY)
        const history: Array<number> = []
        const opening = {count: 0}
        const hintLabel: HTMLElement = <div className="hint"/>
        const recordLabel: HTMLElement = <span>Record</span>
        const playLabel: HTMLElement = <span>Play</span>
        const recordIcon: HTMLElement = <div className="icons"><Icon symbol={IconSymbol.Record}/><Icon symbol={IconSymbol.Stop}/></div>
        const playIcon: HTMLElement = <div className="icons"><Icon symbol={IconSymbol.Play}/><Icon symbol={IconSymbol.Stop}/></div>
        const inputCell: HTMLElement = <div className="input"/>
        const inputsLifecycle = lifecycle.own(new Terminator())
        const dragLifecycle = lifecycle.own(new Terminator())
        const pending: { open: Promise<boolean>, busy: boolean, start: boolean } =
            {open: Promise.resolve(false), busy: false, start: false}
        const listedInputs = {ids: ""}
        const timeLabel: HTMLElement = <span className="time"/>
        const canvas: HTMLCanvasElement = <canvas/>
        const display: HTMLElement = <div className="display">{canvas}{hintLabel}</div>
        const inputLabel = (id: string): string => {
            if (id === DefaultInput) {
                return Option.wrap(AudioDevices.inputs.find(device => device.deviceId === "default"))
                    .mapOr(device => device.label, "Default Input")
            }
            return Option.wrap(AudioDevices.inputs.find(device => device.deviceId === id))
                .mapOr(device => device.label, "Unavailable Input")
        }
        const inputIds = (): ReadonlyArray<string> => [DefaultInput, ...AudioDevices.inputs
            .filter(device => device.deviceId !== "default" && device.deviceId !== "communications")
            .map(device => device.deviceId)]
        const renderInputs = (): void => {
            const ids = inputIds().join("|") + inputIds().map(inputLabel).join("|")
            if (ids === listedInputs.ids) {return}
            listedInputs.ids = ids
            inputsLifecycle.terminate()
            replaceChildren(inputCell,
                <DropDown lifecycle={inputsLifecycle} owner={deviceId} provider={inputIds} mapping={inputLabel}
                          width="100%"/>,
                <DropDown lifecycle={inputsLifecycle} owner={channels} provider={() => [1, 2] as const}
                          mapping={count => count === 1 ? "Mono" : "Stereo"} width="6em"/>)
        }
        const playhead = (): Option<int> => player.position().map(frame => range.getValue().from + frame)
        const painter = lifecycle.own(new CanvasPainter(canvas, painter => {
            const {context, actualWidth, actualHeight, devicePixelRatio} = painter
            context.clearRect(0, 0, actualWidth, actualHeight)
            if (isRecording.getValue()) {
                const columns = Math.min(history.length, actualWidth)
                context.fillStyle = Colors.blue.toString()
                for (let x = 0; x < columns; x++) {
                    const i0 = Math.floor(x * history.length / columns)
                    const i1 = Math.max(i0 + 1, Math.floor((x + 1) * history.length / columns))
                    let peak = 0.0
                    for (let index = i0; index < i1; index++) {peak = Math.max(peak, history[index])}
                    const height = Math.max(devicePixelRatio, Math.min(1.0, peak) * actualHeight)
                    context.fillRect(x, (actualHeight - height) * 0.5, 1, height)
                }
                return
            }
            view.ifSome(audio => {
                const selection = range.getValue()
                const audioPeaks: Option<Peaks> = peaks.nonEmpty() && peaks.unwrap().numFrames === audio.numberOfFrames
                    ? Option.wrap(peaks.unwrap()) : Option.None
                SamplePainter.waveform(painter, {audio, peaks: audioPeaks, viewport, selection, playhead: playhead()})
                const x0 = Math.round(viewport.xOf(selection.from) * devicePixelRatio)
                const x1 = Math.round(viewport.xOf(selection.to) * devicePixelRatio)
                context.fillStyle = Colors.background.toString()
                context.globalAlpha = 0.6
                context.fillRect(0, 0, x0, actualHeight)
                context.fillRect(x1, 0, actualWidth - x1, actualHeight)
                context.globalAlpha = 1.0
                const tabWidth = TabWidth * devicePixelRatio
                const tabHeight = TabHeight * devicePixelRatio
                context.fillStyle = Colors.bright.toString()
                context.fillRect(x0, 0, devicePixelRatio, actualHeight)
                context.fillRect(x1 - devicePixelRatio, 0, devicePixelRatio, actualHeight)
                const tabY = Math.round((actualHeight - tabHeight) * 0.5)
                context.fillRect(x0, tabY, tabWidth, tabHeight)
                context.fillRect(x1 - tabWidth, tabY, tabWidth, tabHeight)
            })
        }))
        const updatePeaks = (audio: AudioData): void => {
            peaks.clear()
            Workers.Peak.generateAsync(Progress.Empty, SamplePeaks.findBestFit(audio.numberOfFrames),
                audio.frames, audio.numberOfFrames, audio.numberOfChannels)
                .then(buffer => {
                    if (!view.contains(audio)) {return}
                    peaks.wrap(SamplePeaks.from(new ByteArrayInput(buffer)))
                    painter.requestUpdate()
                }, console.warn)
        }
        const seconds = (frames: number): string => SamplePainter.formatTime(frames / context.sampleRate, 0.1)
        const updateTime = (): void => {
            const {from, to} = range.getValue()
            timeLabel.textContent = seconds(isRecording.getValue()
                ? recorder.mapOr(active => active.numberOfFrames, 0)
                : take.nonEmpty() ? to - from : 0)
        }
        const closeInput = (): void => {
            inputLifecycle.terminate()
            recorder.clear()
            isRecording.setValue(false)
            peaksInDb.fill(Number.NEGATIVE_INFINITY)
        }
        const reopenInput = async (): Promise<boolean> => {
            closeInput()
            const ticket = ++opening.count
            hint.setValue(take.isEmpty() ? "Opening the input..." : "")
            const resumed = await Promises.tryCatch(context.resume())
            if (resumed.status === "rejected") {
                if (ticket === opening.count) {hint.setValue(`No input available. ${String(resumed.error)}`)}
                return false
            }
            if (ticket !== opening.count || !dialog.open) {return false}
            const id = deviceId.getValue()
            const {status, value, error} = await Promises.tryCatch(
                SampleRecorder.start(context, id === DefaultInput ? undefined : id, channels.getValue()))
            if (status === "rejected") {
                if (ticket !== opening.count) {return false}
                if (id !== DefaultInput && !inputIds().includes(id)) {
                    const chosen = remembered.deviceId
                    deviceId.setValue(DefaultInput)
                    remembered.deviceId = chosen
                    return false
                }
                hint.setValue(`No input available. ${String(error)}`)
                return false
            }
            if (ticket !== opening.count || !dialog.open) {
                value.terminate()
                return false
            }
            inputLifecycle.own(value)
            const metered = tryCatch(() => {
                const created = service.audioWorklets.createMeter(2)
                value.output.connect(created)
                return created
            })
            if (metered.status === "failure") {
                inputLifecycle.terminate()
                hint.setValue(`Could not open the level meter. ${String(metered.error)}`)
                return false
            }
            const meter = metered.value
            inputLifecycle.ownAll(...value.tracks.map(track => Events.subscribeAny(track, "ended", () => {
                stopRecording()
                closeInput()
                hint.setValue(take.isEmpty() ? "The input was disconnected. Press Record to open it again." : "")
                AudioDevices.updateInputList().then(renderInputs, console.warn)
            })))
            inputLifecycle.ownAll(
                meter.subscribe(({peak}) => {
                    peaksInDb[0] = gainToDb(peak[0])
                    peaksInDb[1] = gainToDb(peak[1] ?? peak[0])
                    if (isRecording.getValue()) {history.push(Math.max(peak[0], peak[1] ?? peak[0]))}
                }),
                Terminable.create(() => {
                    meter.disconnect()
                    meter.terminate()
                })
            )
            recorder.wrap(value)
            renderInputs()
            hint.setValue(take.isEmpty() ? "Press Record to start." : "")
            return true
        }
        const openInput = (): Promise<boolean> => {
            const open = reopenInput()
            pending.open = open
            pending.busy = true
            const settle = (): void => {if (pending.open === open) {pending.busy = false}}
            open.then(settle, settle)
            return open
        }
        const startRecording = async (): Promise<void> => {
            player.stop()
            pending.start = true
            if (recorder.isEmpty() && !await (pending.busy ? pending.open : openInput()) && !await pending.open) {
                pending.start = false
                return
            }
            if (!pending.start) {return}
            pending.start = false
            recorder.ifSome(active => {
                take.clear()
                history.length = 0
                active.record()
                isRecording.setValue(true)
                hint.setValue("")
            })
        }
        const stopRecording = (): void => recorder.ifSome(active => {
            if (!isRecording.getValue()) {return}
            const audio = active.finish()
            isRecording.setValue(false)
            if (audio.numberOfFrames === 0) {return hint.setValue("Press Record to start.")}
            viewport.setLength(audio.numberOfFrames)
            viewport.fit()
            range.setValue(RecordingTake.fullRange(audio))
            take.wrap(audio)
        })
        const toggleRecording = (): void => {
            if (saving.getValue()) {return}
            if (pending.start) {
                pending.start = false
            } else if (isRecording.getValue()) {
                stopRecording()
            } else {
                startRecording().then(EmptyExec, console.warn)
            }
        }
        const togglePlayback = (): void => {
            if (player.isPlaying.getValue()) {return player.stop()}
            take.ifSome(audio => {
                const rendered = RecordingTake.render(audio, range.getValue(), options())
                player.play(rendered, RecordingTake.fullRange(rendered), false)
            })
        }
        const updateView = (): void => take.match({
            none: () => view.clear(),
            some: audio => view.wrap(normalize.getValue()
                ? RecordingTake.scaled(audio, RecordingTake.normalizeGain(audio, range.getValue())) : audio)
        })
        const store = async (audio: AudioData): Promise<Sample> => {
            const sample = await service.sampleService.importRecording(UUID.generate(), audio, 0,
                RecordingTake.nameOf(new Date()))
            const {structure} = SampleStorage.get()
            const filed = await Promises.tryCatch(structure.load().then(current => structure.save(
                ResourceStructures.place(current.unwrapOrElse(StructureFile.Empty), [RecordingTake.FolderName], [sample.uuid]))))
            if (filed.status === "rejected") {
                RuntimeNotifier.info({headline: `Could not file the recording under ${RecordingTake.FolderName}`, message: String(filed.error)})
            }
            RuntimeSignal.dispatch(ProjectSignals.StorageUpdated)
            return sample
        }
        const use = async (): Promise<void> => {
            if (saving.getValue()) {return}
            stopRecording()
            if (take.isEmpty()) {return}
            player.stop()
            saving.setValue(true)
            const audio = RecordingTake.render(take.unwrap("take"), range.getValue(), options())
            const {status, value, error} = await Promises.tryCatch(store(audio))
            saving.setValue(false)
            if (!dialog.open) {running.clear()}
            if (status === "rejected") {
                return RuntimeNotifier.info({headline: "Could not save the recording", message: String(error)})
            }
            if (!dialog.open) {return}
            resolve(Option.wrap(value))
            dialog.close()
        }
        const distanceTo = (edgeX: number, x: number, inward: 1 | -1): number => {
            const into = (x - edgeX) * inward
            return into >= 0 && into <= TabWidth ? 0 : Math.abs(x - edgeX)
        }
        const zoomBy = (factor: number): void => {if (take.nonEmpty()) {viewport.zoom(factor)}}
        const dragEdge = (event: PointerEvent): void => {
            if (isRecording.getValue() || event.button !== 0) {return}
            take.ifSome(audio => {
                const {from, to} = range.getValue()
                const x = event.clientX - canvas.getBoundingClientRect().left
                const toFrom = distanceTo(viewport.xOf(from), x, +1)
                const toTo = distanceTo(viewport.xOf(to), x, -1)
                if (Math.min(toFrom, toTo) > EdgeDistance) {return}
                const edge = toFrom < toTo || (toFrom === toTo && x < viewport.xOf(from)) ? "from" : "to"
                const minFrames = Math.ceil(MinSeconds * audio.sampleRate)
                canvas.setPointerCapture(event.pointerId)
                dragLifecycle.terminate()
                const move = Events.subscribe(canvas, "pointermove", (moveEvent: PointerEvent) => {
                    const frame = viewport.frameAt(moveEvent.clientX - canvas.getBoundingClientRect().left)
                    const moved = RecordingTake.moveEdge(range.getValue(), edge, frame, audio.numberOfFrames, minFrames)
                    if (moved.from === range.getValue().from && moved.to === range.getValue().to) {return}
                    range.setValue(moved)
                })
                const release = (): void => {
                    dragLifecycle.terminate()
                    if (normalize.getValue()) {updateView()}
                }
                dragLifecycle.ownAll(move,
                    Events.subscribe(canvas, "pointerup", release),
                    Events.subscribe(canvas, "pointercancel", release))
            })
        }
        const hoverEdge = (event: PointerEvent): void => {
            const x = event.clientX - canvas.getBoundingClientRect().left
            const {from, to} = range.getValue()
            const near = take.nonEmpty() && !isRecording.getValue()
                && Math.min(distanceTo(viewport.xOf(from), x, +1), distanceTo(viewport.xOf(to), x, -1)) <= EdgeDistance
            canvas.classList.toggle("edge", near)
        }
        const dialog: HTMLDialogElement = (
            <Dialog headline="Record Sample"
                    icon={IconSymbol.Microphone}
                    cancelable={true}
                    buttons={[{
                        text: "Cancel",
                        disabled: saving,
                        onClick: handler => {if (!saving.getValue()) {handler.close()}}
                    }, {
                        text: "Use",
                        primary: true,
                        disabled: cannotUse,
                        onClick: () => use().then(EmptyExec, console.warn)
                    }]}>
                <div className={className}>
                    <label>Input</label>
                    {inputCell}
                    <label>Level</label>
                    <HorizontalPeakMeter lifecycle={lifecycle} peaksInDb={peaksInDb}/>
                    <div className="transport">
                        <Button lifecycle={lifecycle} onClick={toggleRecording} className="record"
                                appearance={{color: Colors.shadow, cursor: "pointer", tooltip: "Record or stop"}}>
                            {recordIcon}{recordLabel}
                        </Button>
                        <Button lifecycle={lifecycle} onClick={togglePlayback} disabled={noTake}
                                appearance={{color: Colors.shadow, cursor: "pointer", tooltip: "Listen to the kept part"}}>
                            {playIcon}{playLabel}
                        </Button>
                        {timeLabel}
                    </div>
                    {display}
                    <div className="controls">
                        <Button lifecycle={lifecycle} onClick={() => zoomBy(2.0)} disabled={noTake}
                                appearance={{color: Colors.shadow, cursor: "pointer", tooltip: "Zoom out"}}>
                            <span>−</span>
                        </Button>
                        <Button lifecycle={lifecycle} onClick={() => zoomBy(0.5)} disabled={noTake}
                                appearance={{color: Colors.shadow, cursor: "pointer", tooltip: "Zoom in"}}>
                            <span>+</span>
                        </Button>
                        <Button lifecycle={lifecycle} onClick={() => viewport.fit()} disabled={noTake}
                                appearance={{color: Colors.shadow, cursor: "pointer", tooltip: "Fit"}}>
                            <Icon symbol={IconSymbol.ZoomFit}/>
                        </Button>
                        <Checkbox lifecycle={lifecycle} model={normalize} className="normalize"
                                  appearance={{color: Colors.shadow, activeColor: Colors.blue, cursor: "pointer",
                                      tooltip: "Set the peak of the kept part to -1 dB"}}>
                            <span>Normalize</span>
                            <Icon symbol={IconSymbol.Checkbox}/>
                        </Checkbox>
                        <Checkbox lifecycle={lifecycle} model={fade}
                                  appearance={{color: Colors.shadow, activeColor: Colors.blue, cursor: "pointer",
                                      tooltip: "Fade the kept part in and out over 1 ms"}}>
                            <span>Auto Fade</span>
                            <Icon symbol={IconSymbol.Checkbox}/>
                        </Checkbox>
                    </div>
                </div>
            </Dialog>
        )
        const updateState = (): void => {
            const recording = isRecording.getValue()
            recordLabel.textContent = recording ? "Stop" : "Record"
            recordIcon.classList.toggle("active", recording)
            if (recording || take.isEmpty()) {canvas.classList.remove("edge")}
            noTake.setValue(take.isEmpty() || recording)
            cannotUse.setValue((take.isEmpty() && !recording) || saving.getValue())
            painter.requestUpdate()
            updateTime()
        }
        lifecycle.ownAll(
            hint.catchupAndSubscribe(owner => hintLabel.textContent = owner.getValue()),
            isRecording.subscribe(updateState),
            take.subscribe(() => {
                updateView()
                updateState()
            }),
            view.subscribe(owner => owner.ifSome(updatePeaks)),
            normalize.subscribe(owner => {
                remembered.normalize = owner.getValue()
                player.stop()
                updateView()
            }),
            fade.subscribe(owner => {
                remembered.fade = owner.getValue()
                player.stop()
            }),
            saving.subscribe(updateState),
            range.subscribe(() => {
                player.stop()
                painter.requestUpdate()
                updateTime()
            }),
            player.isPlaying.catchupAndSubscribe(owner => {
                playLabel.textContent = owner.getValue() ? "Stop" : "Play"
                playIcon.classList.toggle("active", owner.getValue())
                painter.requestUpdate()
            }),
            AudioDevices.available
                ? Events.subscribeAny(navigator.mediaDevices, "devicechange", () =>
                    AudioDevices.updateInputList().then(renderInputs, console.warn))
                : Terminable.Empty,
            deviceId.subscribe(owner => {
                remembered.deviceId = owner.getValue()
                stopRecording()
                openInput().then(EmptyExec, console.warn)
            }),
            channels.subscribe(owner => {
                remembered.channels = owner.getValue()
                stopRecording()
                openInput().then(EmptyExec, console.warn)
            }),
            AnimationFrame.add(() => {
                if (isRecording.getValue()) {
                    painter.requestUpdate()
                    updateTime()
                } else if (player.isPlaying.getValue()) {
                    painter.requestUpdate()
                }
            }),
            Html.watchResize(canvas, ({contentRect: {width}}) => {
                viewport.resize(width)
                painter.requestUpdate()
            }),
            Events.subscribe(canvas, "pointerdown", dragEdge),
            viewport.subscribe(() => painter.requestUpdate()),
            Events.subscribe(canvas, "wheel", (event: WheelEvent) => {
                if (take.isEmpty() || isRecording.getValue()) {return}
                event.preventDefault()
                if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
                    viewport.scrollBy(WheelScrolling.x(event))
                } else {
                    viewport.zoom(Math.exp(event.deltaY * 0.01), event.clientX - canvas.getBoundingClientRect().left)
                }
            }, {passive: false}),
            Events.subscribe(canvas, "pointermove", hoverEdge),
            Terminable.create(closeInput)
        )
        renderInputs()
        updateState()
        const forced = {close: false}
        dialog.addEventListener("cancel", event => {
            if (!saving.getValue()) {return}
            event.preventDefault()
            // Chrome closes anyway when there was no user activation since the last close request
            forced.close = !event.cancelable
        })
        dialog.addEventListener("close", event => {
            if (!forced.close) {return}
            forced.close = false
            event.stopImmediatePropagation()
            dialog.showModal()
        }, {capture: true})
        dialog.addEventListener("close", () => {
            ++opening.count
            resolve(Option.None)
            if (!saving.getValue()) {running.clear()}
            lifecycle.terminate()
        })
        Surface.get().flyout.appendChild(dialog)
        dialog.showModal()
        AudioDevices.updateInputList()
            .then(() => {
                if (!dialog.open) {return}
                renderInputs()
                if (recorder.nonEmpty() || pending.busy) {return}
                openInput().then(EmptyExec, console.warn)
            }, error => {
                console.warn(error)
                if (dialog.open && recorder.isEmpty()) {openInput().then(EmptyExec, console.warn)}
            })
        running.wrap(promise)
        return promise
    }
}
