import {DefaultObservableValue} from "@opendaw/lib-std"

// tells the studio that a tutorial runs without loading the player
export namespace TutorialSession {
    export const active = new DefaultObservableValue(false)
}
