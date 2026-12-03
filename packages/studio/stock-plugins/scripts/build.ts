import * as path from "node:path"
import {buildEditors} from "./editors"

const written = await buildEditors()
written.forEach(file => console.log(`built ${path.relative(process.cwd(), file)}`))
