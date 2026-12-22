import css from "./CreateTrackButtons.sass?inline"
import {Lifecycle, Procedure} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import {Colors, IconSymbol} from "@opendaw/studio-enums"
import {InstrumentFactories} from "@opendaw/studio-adapters"
import type {StudioService} from "@/service/StudioService"
import {Button} from "@opendaw/plugin-ui"
import {Icon} from "@/ui/components/Icon"
import {SpotlightCreate} from "@/ui/spotlight/SpotlightCreate"
import {DeviceDialog} from "@/ui/browse/DeviceDialog"

const className = Html.adoptStyleSheet(css, "CreateTrackButtons")

export namespace CreateTrack {
    // a new track goes right below the one in edit mode
    export const instrument = (service: StudioService): void =>
        DeviceDialog.open(service, {type: "new-instrument", insertion: SpotlightCreate.insertionAfterEditing(service.project)})

    export const audioTrack = (service: StudioService): void => {
        const {project} = service
        const insertion = SpotlightCreate.insertionAfterEditing(project)
        project.editing.modify(() => project.api.createInstrumentAt(InstrumentFactories.Tape, insertion))
    }
}

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
    onInstrumentButton?: Procedure<HTMLElement>
}

export const CreateTrackButtons = ({lifecycle, service, onInstrumentButton}: Construct): HTMLElement => {
    const instrumentButton: HTMLElement = (
        <Button lifecycle={lifecycle}
                onClick={() => CreateTrack.instrument(service)}
                appearance={{color: Colors.green, cursor: "pointer"}}>
            <span>Add instrument</span> <Icon symbol={IconSymbol.Add}/>
        </Button>
    )
    onInstrumentButton?.(instrumentButton)
    return (
        <div className={className}>
            {instrumentButton}
            <Button lifecycle={lifecycle}
                    onClick={() => CreateTrack.audioTrack(service)}
                    appearance={{color: Colors.blue, cursor: "pointer"}}>
                <span>Add audio track</span> <Icon symbol={IconSymbol.Add}/>
            </Button>
        </div>
    )
}
