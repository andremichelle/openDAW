import * as path from "node:path"
import {buildEditors} from "./editors"
import {writePluginDocs} from "./docs"
import {buildDsp} from "./dsp"
import {buildTypes} from "./types"

const written = [...buildDsp(), ...await buildEditors(), ...buildTypes(), writePluginDocs()]
written.forEach(file => console.log(`built ${path.relative(process.cwd(), file)}`))
