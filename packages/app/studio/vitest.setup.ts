import {PluginCatalogue} from "@opendaw/studio-adapters"
import {Catalogue} from "../../studio/stock-plugins/scripts/catalogue"

PluginCatalogue.install(Catalogue.readCatalogue())
