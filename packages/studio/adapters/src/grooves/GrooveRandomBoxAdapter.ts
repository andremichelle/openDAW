import {GrooveRandomBox} from "@opendaw/studio-boxes"
import {int, unitValue} from "@opendaw/lib-std"
import {GrooveCurves, GrooveFunction, QuantisedGrooveFunction} from "@opendaw/lib-dsp"
import {BoxAdaptersContext} from "../BoxAdaptersContext"
import {AutomatableParameterFieldAdapter} from "../AutomatableParameterFieldAdapter"
import {GrooveKind} from "./GrooveBoxAdapter"
import {CellGrooveBoxAdapter} from "./CellGrooveBoxAdapter"
import {GrooveMappings} from "./GrooveMappings"

export class GrooveRandomBoxAdapter extends CellGrooveBoxAdapter<GrooveRandomBox> {
    static readonly MaxSeed = 999999

    readonly roughness: AutomatableParameterFieldAdapter<unitValue>
    readonly steps: AutomatableParameterFieldAdapter<int>

    constructor(context: BoxAdaptersContext, box: GrooveRandomBox) {
        super(context, box)
        this.roughness = this.parametric.createParameter(box.roughness,
            GrooveMappings.Roughness.valueMapping, GrooveMappings.Roughness.stringMapping, GrooveMappings.Roughness.name)
        this.steps = this.parametric.createParameter(box.steps,
            GrooveMappings.Steps.valueMapping, GrooveMappings.Steps.stringMapping, GrooveMappings.Steps.name)
    }

    get kind(): GrooveKind {return "random"}

    reseed(): void {this.box.seed.setValue(1 + Math.floor(Math.random() * GrooveRandomBoxAdapter.MaxSeed))}

    protected createFunction(): GrooveFunction {
        const {seed, steps, roughness, amount} = this.box
        const values = GrooveCurves.randomValues(seed.getValue(), steps.getValue(), roughness.getValue())
        return GrooveCurves.blend(new QuantisedGrooveFunction(values), amount.getValue())
    }
}
