// removes the dist folders of the packages `npm run build-sdk` builds, so no file of a removed class is published
import {execFileSync} from "node:child_process"
import {rmSync} from "node:fs"

const filters = ["--filter=@opendaw/studio-sdk...", "--filter=@opendaw/plugin-kit..."]
const plan = JSON.parse(execFileSync("npx", ["turbo", "run", "build", ...filters, "--dry=json"], {encoding: "utf8", maxBuffer: 256 * 1024 * 1024}))
const folders = [...new Set(plan.tasks.map(task => task.directory))]
folders.forEach(folder => rmSync(`${folder}/dist`, {recursive: true, force: true}))
console.log(`removed dist in ${folders.length} packages`)
