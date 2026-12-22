import css from "./TimelineHeader.sass?inline"
import {Lifecycle} from "@opendaw/lib-std"
import {StudioService} from "@/service/StudioService.ts"
import {SnapSelector} from "@/ui/timeline/SnapSelector.tsx"
import {createElement} from "@opendaw/lib-jsx"
import {Checkbox, FlexSpacer, RadioGroup} from "@opendaw/plugin-ui"
import {Icon} from "@/ui/components/Icon.tsx"
import {Colors, IconSymbol} from "@opendaw/studio-enums"
import {Html} from "@opendaw/lib-dom"
import {MenuButton} from "@/ui/components/MenuButton"
import {MenuItem} from "@opendaw/studio-core"
import {GlobalShortcuts} from "@/ui/shortcuts/GlobalShortcuts"
import {ShortcutTooltip} from "@/ui/shortcuts/ShortcutTooltip"
import {CreateTrack} from "@/ui/browse/CreateTrackButtons"
import {TutorialTargets} from "@/tutorial/TutorialTargets"

const className = Html.adoptStyleSheet(css, "TimelineHeader")

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
}

export const TimelineHeader = ({lifecycle, service}: Construct) => {
    const {snapping, followCursor, tool, primaryVisibility: {markers, tempo, signature, key, chords}, clips} = service.timeline
    const snapSelector: HTMLElement = <SnapSelector lifecycle={lifecycle} snapping={snapping}/>
    TutorialTargets.offer(lifecycle, TutorialTargets.timelineSnap, snapSelector)
    return (
        <div className={className}>
            {snapSelector}
            <MenuButton
                style={{marginLeft: "8px"}}
                appearance={{color: Colors.shadow, tooltip: "Add track"}}
                root={MenuItem.root().setRuntimeChildrenProcedure(parent => parent.addMenuItem(
                    MenuItem.default({
                        label: "Add Instrument…", icon: IconSymbol.Piano, selectable: service.hasProfile,
                        shortcut: GlobalShortcuts["add-instrument"].shortcut.format()
                    }).setTriggerProcedure(() => CreateTrack.instrument(service)),
                    MenuItem.default({
                        label: "Add Audio Track", icon: IconSymbol.Tape, selectable: service.hasProfile,
                        shortcut: GlobalShortcuts["add-audio-track"].shortcut.format()
                    }).setTriggerProcedure(() => CreateTrack.audioTrack(service))
                ))}>
                <Icon symbol={IconSymbol.Add} style={{fontSize: "1.25em"}}/>
            </MenuButton>
            <FlexSpacer/>
            <RadioGroup lifecycle={lifecycle}
                        model={tool}
                        elements={[
                            {
                                value: "pointer", element: <Icon symbol={IconSymbol.Pointer} style={{fontSize: "1.25em"}}/>,
                                tooltip: ShortcutTooltip.create("Pointer", GlobalShortcuts["tool-pointer"].shortcut)
                            },
                            {
                                value: "time-selection", element: <Icon symbol={IconSymbol.TimeSelection} style={{fontSize: "1.25em"}}/>,
                                tooltip: ShortcutTooltip.create("Time Selection", GlobalShortcuts["tool-time-selection"].shortcut)
                            }
                        ]}
                        appearance={{color: Colors.shadow, activeColor: Colors.green}}/>
            <FlexSpacer/>
            <Checkbox lifecycle={lifecycle}
                      model={followCursor}
                      appearance={{
                          color: Colors.shadow,
                          activeColor: Colors.orange,
                          tooltip: ShortcutTooltip.create("Follow Cursor", GlobalShortcuts["toggle-follow-cursor"].shortcut)
                      }}>
                <Icon symbol={IconSymbol.Run}/>
            </Checkbox>
            <MenuButton
                style={{paddingLeft: "3px"}}
                appearance={{color: Colors.orange, tinyTriangle: true, tooltip: "Primary Tracks"}}
                root={MenuItem.root().setRuntimeChildrenProcedure(parent => parent.addMenuItem(
                    MenuItem.header({
                        label: "Primarily Tracks",
                        icon: IconSymbol.Primary,
                        color: Colors.orange
                    }),
                    MenuItem.default({
                        label: "Markers",
                        checked: markers.getValue(),
                        shortcut: GlobalShortcuts["toggle-markers-track"].shortcut.format()
                    }).setTriggerProcedure(() => markers.setValue(!markers.getValue())),
                    MenuItem.default({
                        label: "Tempo",
                        checked: tempo.getValue(),
                        shortcut: GlobalShortcuts["toggle-tempo-track"].shortcut.format()
                    }).setTriggerProcedure(() => tempo.setValue(!tempo.getValue())),
                    MenuItem.default({
                        label: "Signature",
                        checked: signature.getValue(),
                        shortcut: GlobalShortcuts["toggle-signature-track"].shortcut.format()
                    }).setTriggerProcedure(() => signature.setValue(!signature.getValue())),
                    MenuItem.default({
                        label: "Key",
                        checked: key.getValue(),
                        shortcut: GlobalShortcuts["toggle-key-track"].shortcut.format()
                    }).setTriggerProcedure(() => key.setValue(!key.getValue())),
                    MenuItem.default({
                        label: "Chords",
                        checked: chords.getValue(),
                        shortcut: GlobalShortcuts["toggle-chord-track"].shortcut.format()
                    }).setTriggerProcedure(() => chords.setValue(!chords.getValue()))
                ))}>
                <Icon symbol={IconSymbol.Primary}/>
            </MenuButton>
            <Checkbox lifecycle={lifecycle}
                      model={clips.visible}
                      appearance={{
                          activeColor: Colors.yellow,
                          tooltip: ShortcutTooltip.create("Clips", GlobalShortcuts["toggle-clips"].shortcut)
                      }}>
                <Icon symbol={IconSymbol.Clips}/>
            </Checkbox>
        </div>
    )
}