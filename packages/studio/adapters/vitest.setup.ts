import {PluginCatalogue} from "./src/plugins/PluginCatalogue"
import {Catalogue} from "../stock-plugins/scripts/catalogue"

PluginCatalogue.install(Catalogue.readCatalogue())
