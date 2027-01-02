import {describe, expect, it} from "vitest"
import {CommunityDashboardAPI} from "./CommunityDashboardAPI"

const track = {
    id: "a", title: "Song", artist: "Someone", artistColor: "hsl(1, 2%, 3%)", url: "https://x.test/track/a",
    streamUrl: "https://x.test/stream/a", coverUrl: null, durationSeconds: 10, bundleUrl: "https://x.test/a.odb"
}
const plugin = {
    name: "Synth", description: "Plays", author: "Someone", authorColor: "hsl(1, 2%, 3%)",
    url: "https://x.test/@someone/plugins/synth", imageUrl: "https://x.test/synth.webp"
}
const answer = {contests: []}

describe("CommunityDashboardAPI.parse", () => {
    it("reads an answer without demos and plugins", () => {
        const view = CommunityDashboardAPI.parse(answer).unwrap()
        expect(view.demos).toEqual([])
        expect(view.plugins).toEqual([])
    })
    it("reads plugins and the kept demos", () => {
        const view = CommunityDashboardAPI.parse({...answer, demos: [track], plugins: [plugin]}).unwrap()
        expect(view.demos).toEqual([track])
        expect(view.plugins).toEqual([plugin])
        expect(CommunityDashboardAPI.parse(JSON.parse(JSON.stringify(view))).unwrap()).toEqual(view)
    })
    it("drops plugins of another shape and pictures of another kind of address", () => {
        const view = CommunityDashboardAPI.parse({...answer, plugins: [
            null, {...plugin, name: 1}, {...plugin, url: "javascript:alert(1)"}, {...plugin, imageUrl: "data:x", authorColor: "red"}
        ]}).unwrap()
        expect(view.plugins).toEqual([{...plugin, imageUrl: null, authorColor: "hsl(162, 60%, 62%)"}])
    })
})
