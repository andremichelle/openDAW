#!/usr/bin/env node
import {resolve} from "node:path"
import {SdkAssetFiles} from "./SdkAssetFiles.js"

// opendaw-sdk copy <folder>: the runtime files into a folder the app serves, for any build tool
const [command, folder] = process.argv.slice(2)
if (command !== "copy" || folder === undefined) {
    console.error("usage: opendaw-sdk copy <folder>   (for example: opendaw-sdk copy public/opendaw)")
    process.exit(1)
}
const target = resolve(process.cwd(), folder)
const copied = SdkAssetFiles.copy(process.cwd(), target)
console.log(copied ? `openDAW SDK files copied to ${target}` : `openDAW SDK files in ${target} are up to date`)
