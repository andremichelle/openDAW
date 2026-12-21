import {isNull, panic} from "@opendaw/lib-std"
import {Pointers} from "@opendaw/studio-enums"
import {AudioFxBundlerBox, FxBundlerMacroBox, FxBundlerMappingBox, MidiFxBundlerBox} from "@opendaw/studio-boxes"
import {FxBundler} from "@opendaw/studio-adapters"
import {Automatable, FxBundlerMacro, FxBundlerMapping, ParameterPath} from "../../Api"
import {Context} from "../Context"
import {Facade, Parameters, Props} from "../Common"
import {Guard} from "../Guard"

export class FxBundlerMappingImpl extends Facade<FxBundlerMappingBox> implements FxBundlerMapping {
    static wrap(context: Context, box: FxBundlerMappingBox): FxBundlerMappingImpl {
        return context.facade(box, () => new FxBundlerMappingImpl(context, box))
    }

    declare min: number
    declare max: number

    private constructor(context: Context, box: FxBundlerMappingBox) {
        super(context, box)
        this.bind({min: box.min, max: box.max})
    }
}

export class FxBundlerMacroImpl extends Facade<FxBundlerMacroBox> implements FxBundlerMacro {
    static wrap(context: Context, box: FxBundlerMacroBox): FxBundlerMacroImpl {
        return context.facade(box, () => new FxBundlerMacroImpl(context, box))
    }

    declare label: string
    declare value: number

    private constructor(context: Context, box: FxBundlerMacroBox) {
        super(context, box)
        this.bind({label: box.label, value: box.value})
    }

    get mappings(): ReadonlyArray<FxBundlerMapping> {
        return this.box.mappings.pointerHub.incoming().map(({box}) => box)
            .filter((box): box is FxBundlerMappingBox => box instanceof FxBundlerMappingBox)
            .toSorted((left, right) => left.index.getValue() - right.index.getValue())
            .map(box => FxBundlerMappingImpl.wrap(this.context, box))
    }

    map<T extends Automatable>(target: T, parameter: ParameterPath<T>,
                               range?: Partial<Pick<FxBundlerMapping, "min" | "max">>): FxBundlerMapping {
        if (typeof target !== "object" || isNull(target)) {
            return panic(new TypeError(`Expected a device inside the bundler, got ${Guard.describe(target)}`))
        }
        const field = Parameters.resolve(target, Guard.string(parameter, "parameter"))
        if (!field.pointerRules.accepts.includes(Pointers.MacroMapping)) {
            return panic(new RangeError(`'${parameter}' cannot be mapped to a macro`))
        }
        const bundler = this.box.bundler.targetVertex.unwrap("macro has no bundler").box
        if (!FxBundler.ownerOf(field.box).mapOr(owner => owner === bundler, false)) {
            return panic(new RangeError(`'${parameter}' does not belong to a device in this bundler's chain`))
        }
        return this.context.edit(() => Props.apply(FxBundlerMappingImpl.wrap(this.context,
            FxBundler.mappingOf(this.box, field).unwrapOrElse(() => FxBundler.map(this.box, field))), range, "range"))
    }

    remove(): void {
        this.context.edit(() => this.box.delete())
    }
}

export namespace FxBundlerMacros {
    export const list = (context: Context, bundler: AudioFxBundlerBox | MidiFxBundlerBox): ReadonlyArray<FxBundlerMacro> =>
        bundler.macros.pointerHub.incoming().map(({box}) => box)
            .filter((box): box is FxBundlerMacroBox => box instanceof FxBundlerMacroBox)
            .toSorted((left, right) => left.index.getValue() - right.index.getValue())
            .map(box => FxBundlerMacroImpl.wrap(context, box))

    export const add = (context: Context, bundler: AudioFxBundlerBox | MidiFxBundlerBox,
                        props?: Partial<Pick<FxBundlerMacro, "label" | "value">>): FxBundlerMacro =>
        context.edit(() => Props.apply(FxBundlerMacroImpl.wrap(context, FxBundler.createMacro(bundler)), props))
}
