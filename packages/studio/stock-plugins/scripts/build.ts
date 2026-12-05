import * as path from "node:path"
import {buildEditors, buildImports} from "./editors"
import {buildMigrations, buildScriptModules} from "./plugin-modules"
import {writePluginDocs} from "./docs"
import {buildDsp} from "./dsp"
import {buildTypes} from "./types"
import {buildPackages} from "./pack"
import {Catalogue} from "./catalogue"

// in order: the packages pack the files built before them
const written = [...buildDsp(), ...await buildEditors(), ...await buildImports(), ...await buildScriptModules(), ...await buildMigrations(), ...buildTypes(), writePluginDocs(), ...buildPackages(), ...Catalogue.writeCatalogue()]
written.forEach(file => console.log(`built ${path.relative(process.cwd(), file)}`))
