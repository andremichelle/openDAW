import {PluginCatalogue} from "@opendaw/studio-adapters"
import {Catalogue} from "./scripts/catalogue"

PluginCatalogue.install(Catalogue.readCatalogue())
