#!/usr/bin/env node
import * as path from "node:path"
import {PluginBuild} from "./PluginBuild.js"
import {PluginTemplate} from "./PluginTemplate.js"

const usage = "usage: opendaw-plugin init <folder> <id> <name> | opendaw-plugin build [folder]"
const [command, ...rest] = process.argv.slice(2)
if (command === "init" && rest.length === 3) {
    const [folder, id, name] = rest
    PluginTemplate.create(path.resolve(folder), id, name)
    console.log(`${name} is in ${folder}: npm install, then npm run build`)
} else if (command === "build" && rest.length <= 1) {
    const archive = await PluginBuild.run(path.resolve(rest[0] ?? "."))
    console.log(`built ${path.relative(process.cwd(), archive)}`)
} else {
    console.error(usage)
    process.exit(1)
}
