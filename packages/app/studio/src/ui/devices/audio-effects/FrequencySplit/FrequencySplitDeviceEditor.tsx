import css from "./FrequencySplitDeviceEditor.sass?inline"
import {DeviceHost, FrequencySplitBoxAdapter} from "@opendaw/studio-adapters"
import {asInstanceOf, clamp, int, Lifecycle, MutableObservableValue, ObservableValue, Observer, Option, Subscription} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import {FrequencySplitBox} from "@opendaw/studio-boxes"
import {DeviceEditor} from "@/ui/devices/DeviceEditor.tsx"
import {MenuItems} from "@/ui/devices/menu-items.ts"
import {ControlBuilder} from "@/ui/devices/ControlBuilder.tsx"
import {RadioGroup} from "@opendaw/plugin-ui"
import {SnapCommonDecibel} from "@/ui/configs.ts"
import {DevicePeakMeter} from "@/ui/devices/panel/DevicePeakMeter.tsx"
import {CompositeEntryList} from "@/ui/devices/CompositeEntryList"
import {AudioCompositeEntry} from "@/ui/devices/AudioCompositeEntry"
import {StudioService} from "@/service/StudioService"
import {CompositeOverviewButton} from "@/ui/composite-overview/CompositeOverviewButton"
import {IconSymbol} from "@opendaw/studio-enums"
import {FrequencySplitGraph} from "./FrequencySplitGraph"

const className = Html.adoptStyleSheet(css, "FrequencySplitDeviceEditor")

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
    adapter: FrequencySplitBoxAdapter
    deviceHost: DeviceHost
}

export const FrequencySplitDeviceEditor = ({lifecycle, service, adapter, deviceHost}: Construct) => {
    const {project} = service
    const {editing, midiLearning} = project
    const bandCount = (): int => adapter.entries.adapters().length
    const setBandCount = (target: int): void => {
        const {MIN_BANDS, MAX_BANDS} = FrequencySplitBoxAdapter
        if (clamp(Math.round(target), MIN_BANDS, MAX_BANDS) === bandCount()) {return}
        editing.modify(() => project.api.setFrequencySplitBandCount(asInstanceOf(adapter.box, FrequencySplitBox), target))
    }
    const rows = (rowLifecycle: Lifecycle): ReadonlyArray<Element> => adapter.entries.adapters()
        .map(entry => (
            <AudioCompositeEntry lifecycle={rowLifecycle}
                                 service={service}
                                 entry={entry}
                                 fixed={adapter.entriesFixed}/>
        ))
    const bandModel: MutableObservableValue<int> = new class implements MutableObservableValue<int> {
        getValue(): int {return bandCount()}
        setValue(value: int): void {setBandCount(value)}
        subscribe(observer: Observer<ObservableValue<int>>): Subscription {
            return adapter.entries.subscribe({
                onAdd: () => observer(this), onRemove: () => observer(this), onReorder: () => observer(this)
            })
        }
        catchupAndSubscribe(observer: Observer<ObservableValue<int>>): Subscription {
            observer(this)
            return this.subscribe(observer)
        }
    }
    return (
        <DeviceEditor lifecycle={lifecycle}
                      service={service}
                      adapter={adapter}
                      populateMenu={parent => MenuItems.forEffectDevice(parent, service, deviceHost, adapter)}
                      populateControls={() => (
                          <div className={className}>
                              <div className="main">
                                  <FrequencySplitGraph lifecycle={lifecycle} editing={editing} project={project} adapter={adapter}/>
                                  <CompositeEntryList lifecycle={lifecycle}
                                                      rows={rows}
                                                      watch={update => adapter.entries.subscribe({
                                                          onAdd: update, onRemove: update, onReorder: update
                                                      })}
                                                      footer={Option.None}
                                                      gaps={Option.None}/>
                              </div>
                              <div className="mix">
                                  {ControlBuilder.createKnob({
                                      lifecycle, editing, midiLearning, adapter,
                                      parameter: adapter.namedParameter.dry, options: SnapCommonDecibel
                                  })}
                                  {ControlBuilder.createKnob({
                                      lifecycle, editing, midiLearning, adapter,
                                      parameter: adapter.namedParameter.wet, options: SnapCommonDecibel
                                  })}
                                  <div className="bands">
                                      <span className="caption">Bands</span>
                                      <RadioGroup lifecycle={lifecycle}
                                                  appearance={{framed: true}}
                                                  model={bandModel}
                                                  elements={[
                                                      {value: 2, element: (<span>2</span>)},
                                                      {value: 3, element: (<span>3</span>)},
                                                      {value: 4, element: (<span>4</span>)}
                                                  ]}/>
                                  </div>
                              </div>
                          </div>
                      )}
                      populateMeter={() => (
                          <DevicePeakMeter lifecycle={lifecycle}
                                           receiver={project.liveStreamReceiver}
                                           address={adapter.address}/>
                      )}
                      populateHeader={() => (
                          <CompositeOverviewButton lifecycle={lifecycle} service={service} composite={adapter}
                                                   cells={adapter.entries}/>
                      )}
                      icon={IconSymbol.Charts}/>
    )
}
