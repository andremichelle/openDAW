import {existsSync, readdirSync, readFileSync} from "node:fs"
import {dirname, resolve} from "node:path"
import {fileURLToPath} from "node:url"
import {describe, expect, it} from "vitest"
import {collectManualPages, isManualsIndex, manualsMarkdownHref, Manuals} from "./Manuals"

const contentDir = resolve(dirname(fileURLToPath(import.meta.url)), "../public")

describe("Manuals nav", () => {
    it("points every page at a markdown file", () => {
        const missing = collectManualPages(Manuals)
            .map(page => manualsMarkdownHref(page.path).replace(/^\/manuals\//, ""))
            .filter(relative => !existsSync(resolve(contentDir, relative)))
        expect(missing).toEqual([])
    })
    it("links only to manuals that exist", () => {
        const broken = readdirSync(contentDir, {recursive: true, encoding: "utf8"})
            .filter(file => file.endsWith(".md"))
            .flatMap(file => Array.from(readFileSync(resolve(contentDir, file), "utf8")
                .matchAll(/]\((\/manuals(?:\/[^)#\s]*)?)/g), ([_, path]) => ({file, path})))
            .filter(({path}) => !existsSync(resolve(contentDir, manualsMarkdownHref(path).replace(/^\/manuals\//, ""))))
        expect(broken).toEqual([])
    })
    it("resolves the manuals index to index.md", () => {
        expect(isManualsIndex("/manuals")).toBe(true)
        expect(isManualsIndex("/manuals/")).toBe(true)
        expect(isManualsIndex("/manuals/mixer")).toBe(false)
        expect(manualsMarkdownHref("/manuals/")).toBe("/manuals/index.md")
        expect(manualsMarkdownHref("/manuals/mixer")).toBe("/manuals/mixer.md")
    })
    it("ships the index markdown used at /manuals/", () => {
        expect(existsSync(resolve(contentDir, "index.md"))).toBe(true)
    })
})
