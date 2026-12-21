import {describe, expect, it} from "vitest"
import {CommunityLink} from "./CommunityLink"

describe("CommunityLink", () => {
    it("accepts the community origin always and localhost only in dev builds", () => {
        expect(CommunityLink.acceptOrigin("https://opendaw.community", false).unwrapOrNull())
            .toBe("https://opendaw.community")
        // the former address: connections made before the move keep working
        expect(CommunityLink.acceptOrigin("https://community.opendaw.studio", false).unwrapOrNull())
            .toBe("https://community.opendaw.studio")
        expect(CommunityLink.acceptOrigin("https://localhost:8090", false).isEmpty()).toBe(true)
        expect(CommunityLink.acceptOrigin("https://localhost:8090", true).unwrapOrNull()).toBe("https://localhost:8090")
    })
    it("refuses every other origin", () => {
        for (const from of ["https://evil.example", "https://community.opendaw.studio.evil.example",
            "http://community.opendaw.studio", "https://community.opendaw.studio/", "https://opendaw.community.evil.example",
            "http://opendaw.community", "https://opendaw.community/", "https://www.opendaw.community", "",
            "javascript:alert(1)"]) {
            expect(CommunityLink.acceptOrigin(from, true).isEmpty()).toBe(true)
        }
        expect(CommunityLink.acceptOrigin(null, true).isEmpty()).toBe(true)
    })
    it("checks the shape of a connect code", () => {
        expect(CommunityLink.isCode("abcdefghijklmnopqrstuvwxyzABCDEF0123456789_-")).toBe(true)
        expect(CommunityLink.isCode("short")).toBe(false)
        expect(CommunityLink.isCode("has spaces in it, not a code")).toBe(false)
        expect(CommunityLink.isCode(null)).toBe(false)
    })
    it("reads a connection from the server answer", () => {
        const connection = CommunityLink.fromAnswer({token: "t0ken", handle: "ada", community: "x"}, "https://localhost:8090")
        expect(connection.unwrapOrNull()).toEqual({token: "t0ken", apiBase: "https://localhost:8090", handle: "ada"})
        expect(CommunityLink.fromAnswer({token: "t0ken"}, "https://localhost:8090").isEmpty()).toBe(true)
        expect(CommunityLink.fromAnswer(null, "https://localhost:8090").isEmpty()).toBe(true)
    })
    it("parses a stored connection only for an allowed origin", () => {
        const stored = JSON.stringify({token: "t0ken", apiBase: "https://localhost:8090", handle: "ada"})
        expect(CommunityLink.parse(stored, true).nonEmpty()).toBe(true)
        expect(CommunityLink.parse(stored, false).isEmpty()).toBe(true)
        expect(CommunityLink.parse("not json", true).isEmpty()).toBe(true)
        expect(CommunityLink.parse(null, true).isEmpty()).toBe(true)
    })
    // every studio reads what members shared (founder, 2026-12-17): a connected one at its address with its token,
    // any other at the site's, anonymously
    it("asks a connected studio's address with its token, else the site's without one", () => {
        const connection = {token: "abc", apiBase: "https://community.opendaw.studio", handle: "ana"}
        expect(CommunityLink.apiBaseOf(connection)).toBe("https://community.opendaw.studio")
        expect(CommunityLink.requestOf(connection)).toEqual({headers: {Authorization: "Bearer abc"}, credentials: "omit"})
        expect(CommunityLink.apiBaseOf(null)).toBe(CommunityLink.SiteOrigin)
        expect(CommunityLink.requestOf(null)).toEqual({credentials: "omit"})
    })
})
