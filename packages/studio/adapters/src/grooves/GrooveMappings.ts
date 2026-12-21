import {int, Optional, StringMapping, unitValue, ValueMapping} from "@opendaw/lib-std"

// The groove parameters' mappings, shared by the adapters and a plugin editor's frame
export namespace GrooveMappings {
    export type Mapping<T extends number> = {
        readonly name: string
        readonly valueMapping: ValueMapping<T>
        readonly stringMapping: StringMapping<T>
        readonly anchor: Optional<unitValue>
    }

    export const Amount: Mapping<unitValue> = {
        name: "Amount", valueMapping: ValueMapping.unipolar(), stringMapping: StringMapping.percent({fractionDigits: 0}), anchor: 0.5
    }
    export const Roughness: Mapping<unitValue> = {
        name: "Roughness", valueMapping: ValueMapping.unipolar(), stringMapping: StringMapping.percent({fractionDigits: 0}), anchor: undefined
    }
    export const Steps: Mapping<int> = {
        name: "Steps", valueMapping: ValueMapping.linearInteger(2, 64), stringMapping: StringMapping.numeric({fractionDigits: 0}), anchor: undefined
    }

    export type Name = "amount" | "roughness" | "steps"

    export const of = (name: Name): Mapping<number> => {
        switch (name) {
            case "amount":
                return Amount
            case "roughness":
                return Roughness
            case "steps":
                return Steps
        }
    }
}
