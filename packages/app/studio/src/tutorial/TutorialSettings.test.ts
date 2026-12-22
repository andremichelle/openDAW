import {describe, expect, it} from "vitest"
import {DefaultObservableValue} from "@opendaw/lib-std"
import {TutorialSettings} from "./TutorialSettings"

describe("TutorialSettings", () => {
    it("puts back what it changed, also after several changes", () => {
        const settings = new TutorialSettings()
        const visible = new DefaultObservableValue(true)
        const search = new DefaultObservableValue("reverb")
        settings.set(visible, false)
        settings.set(search, "")
        settings.set(search, "vapo")
        settings.restore()
        expect(visible.getValue()).toBe(true)
        expect(search.getValue()).toBe("reverb")
    })

    it("leaves a setting alone that was changed since", () => {
        const settings = new TutorialSettings()
        const visible = new DefaultObservableValue(false)
        settings.set(visible, false)
        visible.setValue(true) // a project with clips was opened
        settings.restore()
        expect(visible.getValue()).toBe(true)
    })

    it("does not take what the user typed during the tutorial for the setting from before", () => {
        const settings = new TutorialSettings()
        const search = new DefaultObservableValue("")
        settings.set(search, "")
        search.setValue("vapo")
        settings.set(search, "")
        settings.restore()
        expect(search.getValue()).toBe("")
    })

    it("restores only once", () => {
        const settings = new TutorialSettings()
        const visible = new DefaultObservableValue(true)
        settings.set(visible, false)
        settings.restore()
        visible.setValue(false)
        settings.restore()
        expect(visible.getValue()).toBe(false)
    })
})
