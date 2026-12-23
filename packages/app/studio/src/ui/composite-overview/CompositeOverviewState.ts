import {isInstanceOf, Nullable, Option} from "@opendaw/lib-std"
import {Pointers} from "@opendaw/studio-enums"
import {
    AudioEffectCompositeCellBoxAdapter,
    CompositeCell,
    DeviceBoxAdapter,
    IndexedBoxAdapter,
    IndexedBoxAdapterCollection,
    InstrumentCompositeCellBoxAdapter
} from "@opendaw/studio-adapters"
import {Workspace} from "@/ui/workspace/Workspace"

export type CompositeOverviewState = Readonly<{
    type: "composite"
    composite: DeviceBoxAdapter
    cells: IndexedBoxAdapterCollection<IndexedBoxAdapter & CompositeCell, Pointers>
    previousScreen: Nullable<Workspace.ScreenKeys>
}>

export namespace CompositeOverviewState {
    export const parentOf = (state: CompositeOverviewState): Option<CompositeOverviewState> =>
        state.composite.deviceHost().asCompositeCell().flatMap((cell): Option<CompositeOverviewState> => {
            if (isInstanceOf(cell, AudioEffectCompositeCellBoxAdapter)) {
                const composite = cell.compositeDevice()
                return Option.wrap({...state, composite, cells: composite.entries})
            }
            if (isInstanceOf(cell, InstrumentCompositeCellBoxAdapter)) {
                const composite = cell.compositeDevice()
                return Option.wrap({...state, composite, cells: composite.cells})
            }
            return Option.None
        })
}
