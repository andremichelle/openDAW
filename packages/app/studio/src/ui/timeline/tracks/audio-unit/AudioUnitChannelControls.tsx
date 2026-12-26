import css from "./AudioUnitChannelControls.sass?inline"
import {Arrays, isDefined, isInstanceOf, Lifecycle, Nullable, Terminable, Terminator, tryCatch} from "@opendaw/lib-std"
import {Button, Checkbox, Knob, RelativeUnitValueDragging} from "@opendaw/plugin-ui"
import {SnapCenter, SnapCommonDecibel} from "@/ui/configs.ts"
import {Icon} from "@/ui/components/Icon.tsx"
import {createElement} from "@opendaw/lib-jsx"
import {EditWrapper} from "@/ui/wrapper/EditWrapper.ts"
import {ExclusiveSolo} from "@/ui/wrapper/ExclusiveSolo"
import {AudioUnitBoxAdapter} from "@opendaw/studio-adapters"
import {Colors, IconSymbol} from "@opendaw/studio-enums"
import {AutomationControl} from "@/ui/components/AutomationControl"
import {Html} from "@opendaw/lib-dom"
import {CaptureAudio} from "@opendaw/studio-core"
import {HorizontalPeakMeter} from "@/ui/components/HorizontalPeakMeter"
import {gainToDb} from "@opendaw/lib-dsp"
import {StudioService} from "@/service/StudioService"
import {TextTooltip} from "@/ui/surface/TextTooltip"
import {TutorialTargets} from "@/tutorial/TutorialTargets"

const className = Html.adoptStyleSheet(css, "AudioUnitChannelControls")

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
    adapter: AudioUnitBoxAdapter
}

export const AudioUnitChannelControls = ({lifecycle, service, adapter}: Construct) => {
    const {project} = service
    const {captureDevices, editing, midiLearning} = project
    const {volume, panning, mute, solo} = adapter.namedParameter
    const tracks = adapter.tracks
    const volumeControl: HTMLElement = (
        <AutomationControl lifecycle={lifecycle} editing={editing} midiLearning={midiLearning}
                           tracks={tracks} parameter={volume} offset={2}>
            <RelativeUnitValueDragging lifecycle={lifecycle}
                                       editing={project.editing}
                                       parameter={volume}
                                       options={SnapCommonDecibel}>
                <Knob lifecycle={lifecycle} value={volume} anchor={0.0} color={Colors.yellow}/>
            </RelativeUnitValueDragging>
        </AutomationControl>
    )
    TutorialTargets.offerControl(lifecycle, volume.address, volumeControl)
    const panningControl = (
        <AutomationControl lifecycle={lifecycle} editing={editing} midiLearning={midiLearning}
                           tracks={tracks} parameter={panning} offset={2}>
            <RelativeUnitValueDragging lifecycle={lifecycle}
                                       editing={editing}
                                       parameter={panning}
                                       options={SnapCenter}>
                <Knob lifecycle={lifecycle} value={panning} anchor={0.5} color={Colors.green}/>
            </RelativeUnitValueDragging>
        </AutomationControl>
    )
    const muteControl = (
        <AutomationControl lifecycle={lifecycle} editing={editing} midiLearning={midiLearning}
                           tracks={tracks} parameter={mute}>
            <Checkbox lifecycle={lifecycle}
                      model={EditWrapper.forAutomatableParameter(editing, mute)}
                      appearance={{color: Colors.shadow, activeColor: Colors.orange, framed: true}}>
                <Icon symbol={IconSymbol.Mute}/>
            </Checkbox>
        </AutomationControl>
    )
    const exclusiveSolo = ExclusiveSolo.create(editing, adapter, () => project.rootBoxAdapter.audioUnits.adapters())
    const soloControl = (
        <AutomationControl lifecycle={lifecycle} editing={editing} midiLearning={midiLearning}
                           tracks={tracks} parameter={solo}>
            <Checkbox lifecycle={lifecycle}
                      model={exclusiveSolo.model}
                      onInit={exclusiveSolo.onInit}
                      appearance={{color: Colors.shadow, activeColor: Colors.yellow, framed: true}}>
                <Icon symbol={IconSymbol.Solo}/>
            </Checkbox>
        </AutomationControl>
    )
    const peaksInDb = new Float32Array(Arrays.create(() => Number.NEGATIVE_INFINITY, 2))
    let streamRunning = false
    const captureOption = captureDevices.get(adapter.uuid)
    lifecycle.ownAll(
        captureOption.match({
            none: () => Terminable.Empty,
            some: capture => {
                if (!isInstanceOf(capture, CaptureAudio)) {return Terminable.Empty}
                const meterLifeCycle = lifecycle.own(new Terminator())
                let metered: Nullable<{ node: AudioNode, channels: number }> = null
                const connectMeter = () => {
                    const next = capture.outputNode.unwrapOrNull()
                    const numberOfChannels = capture.effectiveChannelCount
                    if (isDefined(metered) && metered.node === next && metered.channels === numberOfChannels) {return}
                    streamRunning = false
                    metered = null
                    meterLifeCycle.terminate()
                    if (!isDefined(next)) {return}
                    const meterWorklet = service.audioWorklets.createMeter(numberOfChannels)
                    next.connect(meterWorklet)
                    streamRunning = true
                    metered = {node: next, channels: numberOfChannels}
                    meterLifeCycle.ownAll(
                        meterWorklet.subscribe(({peak}) => {
                            peaksInDb[0] = gainToDb(peak[0])
                            peaksInDb[1] = gainToDb(peak[1] ?? peak[0])
                        }),
                        Terminable.create(() => tryCatch(() => next.disconnect(meterWorklet))),
                        meterWorklet
                    )
                }
                return Terminable.many(
                    capture.stream.catchupAndSubscribe(() => connectMeter()),
                    capture.subscribeOutputNode(() => connectMeter()),
                    capture.captureBox.requestChannels.subscribe(() => connectMeter()),
                    capture.captureBox.leftInputs.subscribe(() => connectMeter()),
                    capture.captureBox.rightInputs.subscribe(() => connectMeter())
                )
            }
        }),
        project.liveStreamReceiver.subscribeFloats(adapter.address, values => {
            if (streamRunning) {return}
            peaksInDb[0] = gainToDb(values[0])
            peaksInDb[1] = gainToDb(values[1] ?? values[0])
        })
    )
    return (
        <div className={className} title="" data-track-controls data-no-auto-scroll>
            <header>
                <div className="channel-mix">
                    {volumeControl}
                    {panningControl}
                </div>
                <div className={Html.buildClassList("channel-isolation", adapter.isOutput && "solo-hidden")}>
                    {muteControl}
                    {/* The output is the master: it can't be soloed (mirrors the mixer strip). The control
                        stays for layout, hidden via `solo-hidden`, so the mute keeps its position. */}
                    {soloControl}
                </div>
                <div className="channel-capture">
                    {captureOption.ifSome(capture => {
                        const button: HTMLElement = (
                            <Button lifecycle={lifecycle}
                                    onClick={({shiftKey}) => captureDevices.setArm(capture, !shiftKey)}
                                    appearance={{color: Colors.shadow, activeColor: Colors.red, framed: true}}>
                                <Icon symbol={IconSymbol.Record}/>
                            </Button>)
                        lifecycle.ownAll(
                            TextTooltip.default(button, () => capture.label),
                            capture.armed.catchupAndSubscribe(owner =>
                                button.classList.toggle("active", owner.getValue()))
                        )
                        return button
                    })}
                </div>
            </header>
            <HorizontalPeakMeter lifecycle={lifecycle} peaksInDb={peaksInDb}/>
        </div>
    )
}