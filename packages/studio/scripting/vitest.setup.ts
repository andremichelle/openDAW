import {PluginCatalogue} from "@opendaw/studio-adapters"
import {Catalogue} from "../stock-plugins/scripts/catalogue"

PluginCatalogue.install(Catalogue.readCatalogue())
