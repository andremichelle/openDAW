# Migrating to 0.1.0, the plugin system

Every stock device of openDAW is now a plugin: a module with a `plugin.json`, a `schema.json`, a DSP module and an
editor, the same format as a third-party plugin (see the [plugin manual](https://opendaw.community/manuals/create-a-plugin)). The
devices sound the same and projects, presets and automation load unchanged. What changed is how code reaches them:
a stock device has no generated box class and no adapter class of its own any more. Its box is a schema box and its
fields are addressed by name.

This page lists every export that 0.1.0 removed since 0.0.192 and what to use instead.

## Serving the stock devices

The DSP modules, editors and workers of the stock devices are files of `@opendaw/stock-plugins`. The build tool
wrappers and `npx opendaw-sdk copy` put them in place with the other runtime files, and `SdkAssets.install()` installs
their catalogue. A worker of your own that decodes projects installs the catalogue too, see Runtime files in the
README.

## Creating a device

The factories keep their names. `EffectFactories.Reverb`, `InstrumentFactories.Nano` and the others create the same
devices as before, through `project.api.insertEffect` and `project.api.createInstrument`.

`InstrumentFactories.Sorted` is now the function `InstrumentFactories.sorted()`, and `EffectFactory.boxName` is a
`string` instead of a key of `BoxIO.TypeMap`.

## Reading and writing a field

Before, a field was a typed getter of the box class. Now it is looked up by its name, with `DeviceFields.typed` from
`@opendaw/lib-box`:

```ts
// before
reverb.decay.setValue(0.8)
reverb.preDelay.setValue(0.02)

// after
import {DeviceFields, Float32Field} from "@opendaw/lib-box"

DeviceFields.typed(reverb, "decay", Float32Field).setValue(0.8)
DeviceFields.typed(reverb, "preDelay", Float32Field).setValue(0.02)
```

The name is the old getter's name: the field's `name` in `schema.json`, with a hyphenated name camel cased (`pre-
delay` is `preDelay`). The schema of every stock device is in `crates/stock-devices/device-<name>/schema.json` of the
repository. Nested objects and arrays take a dotted path with `PluginBoxes.fieldAt(box, "patterns.3.groove")` from
`@opendaw/studio-adapters`. The common fields (`host`, `index`, `label`, `enabled`, `minimized`) are getters of
`EffectDeviceSchemaBox` and `InstrumentDeviceSchemaBox`, and `PluginFields` reaches them on any plugin box.

## Telling devices apart

The box classes are gone, so `instanceof ReverbDeviceBox` and the visitor methods (`visitReverbDeviceBox` and the
others) are gone too. Compare the box's name instead:

```ts
// before
if (box instanceof ReverbDeviceBox) {...}
box.accept({visitReverbDeviceBox: reverb => ...})

// after
if (box.name === "ReverbDeviceBox") {...}
```

The box names did not change. `PluginCatalogue.byBoxType(box.name)` returns the device's manifest: its key, name,
kind, icon and manual. The unions `EffectBox` and `InstrumentBox` now contain `EffectDeviceSchemaBox` and
`InstrumentDeviceSchemaBox` in place of the removed classes.

## Parameters

Before, a device adapter had a typed `namedParameter` object. Now every stock device has the adapter of its kind
(`PluginAudioEffectAdapter`, `PluginMidiEffectAdapter`, `PluginInstrumentAdapter`) and its parameters come from its
schema. Look one up by the field name:

```ts
// before
const adapter = project.boxAdapters.adapterFor(reverb, ReverbDeviceBoxAdapter)
adapter.namedParameter.decay

// after
import {PluginAudioEffectAdapter, SchemaParameters} from "@opendaw/studio-adapters"

const adapter = project.boxAdapters.adapterFor(reverb, PluginAudioEffectAdapter)
SchemaParameters.knob(adapter.parameters, "decay")
```

`knob` returns a number parameter, `toggle` a boolean one. Both are the same `AutomatableParameterFieldAdapter` as
before, with automation, modulation and MIDI learn.

## Manual links

`DeviceManualUrls` keeps the links of the devices that are not plugins (audio units, Tape, Playfield, the composites
and the script devices). The manual of a stock device is in its manifest:
`PluginCatalogue.byBoxType(box.name).map(manifest => manifest.manual)`.

## Removed exports

### `@opendaw/studio-boxes`

The box class and its `Fields` type of every stock device, and the classes of their nested objects. The visitor loses
the matching `visit…` methods and `BoxIO.TypeMap` the matching keys.

1. Audio effects: `CompressorDeviceBox`, `ConvolverDeviceBox`, `CorrodeDeviceBox`, `CrusherDeviceBox`,
   `DattorroReverbDeviceBox`, `DelayDeviceBox`, `FoldDeviceBox`, `GateDeviceBox`, `MaximizerDeviceBox`,
   `NeuralAmpDeviceBox`, `RevampDeviceBox` (with `RevampBell`, `RevampPass`, `RevampShelf`), `ReverbDeviceBox`,
   `StereoToolDeviceBox`, `TidalDeviceBox`, `TunerDeviceBox`, `VocoderDeviceBox`, `WaveshaperDeviceBox`.
2. MIDI effects: `ArpeggioDeviceBox`, `AutotuneDeviceBox`, `ChordKeysDeviceBox`, `EuclidDeviceBox` (with
   `EuclidLaneBox`, `EuclidPattern`), `NoteFilterDeviceBox`, `PitchDeviceBox`, `ScaleMatrixDeviceBox`,
   `VelocityDeviceBox`, `ZeitgeistDeviceBox`.
3. Instruments: `CubedDeviceBox` (with `CubedPattern`), `GuitarDeviceBox` (with `GuitarPattern`), `KorpusDeviceBox`,
   `NanoDeviceBox`, `NeonDeviceBox` (with `NeonEnvelope`, `NeonLine`, `NeonVibrato`), `OpenDrumBellDeviceBox`,
   `OpenDrumClapDeviceBox`, `OpenDrumCymbalDeviceBox`, `OpenDrumHatDeviceBox`, `OpenDrumKickDeviceBox`,
   `OpenDrumPercDeviceBox`, `OpenDrumRimDeviceBox`, `OpenDrumShakerDeviceBox`, `OpenDrumSnareDeviceBox`,
   `OpenDrumTomDeviceBox`, `SamplerDeviceBox` (with `SamplerGroupBox`, `SamplerZoneBox`, `SamplerModulationBox`,
   `SamplerAmpEnvelope`, `SamplerModEnvelope`, `SamplerLfoA`, `SamplerLfoB`), `SoundfontDeviceBox`,
   `SurgeonDeviceBox` (with `SurgeonPattern`, `SurgeonSound`), `TubularDeviceBox` (with `TubularOperator`,
   `TubularLfo`, `TubularPitchEnvelope`), `VaporisateurDeviceBox` (with `VaporisateurOsc`, `VaporisateurLFO`,
   `VaporisateurNoise`).

### `@opendaw/studio-adapters`

1. The adapter of every device above (`ReverbDeviceBoxAdapter` and the others, `OpenDrumDeviceBoxAdapter`,
   `SamplerGroupBoxAdapter`, `SamplerZoneBoxAdapter`, `SamplerModulationBoxAdapter`). Use the adapter of the kind, see
   Parameters.
2. Device helpers, now part of the device's editor and no longer exported: `Euclid`, `GuitarPatterns`, `OpenDrum`,
   `Neon`, `NeonPreset`, `CzSysex` (with `CzTone`, `CzLine`, `CzEnvelope`), `Tubular`, `TubularPreset`, `Dx7Sysex`
   (with `Dx7Voice`), `Surgeon`, `SurgeonModel`, `CubedPatternNotes`, `CubedPatternTransform`, `CubedRandomize`
   (with `CubedRandomizeOptions`, `CubedContour`, `CubedStep`, `CubedPatternData`, `AblPattern`), `SamplerZones`,
   `SamplerImport`, `SamplerSfz`, `SamplerSoundfont`, `SamplerSoundfontExport`, `SamplerModulation` (with
   `ModulatorMode`), and the Revamp types `Parameters`, `BellParameters`, `PassParameters`, `ShelfParameters`.
3. Migrations, now run by each plugin's own migration: `migrateArpeggioDeviceBox`, `migrateArpeggioModeDepth`,
   `migrateArpeggioModeUnit`, `migrateDelayDeviceBox`.
4. `DeviceManualUrls` loses the entries of the stock devices, see Manual links.
5. `InstrumentFactories.Sorted`, see Creating a device.
6. `Grooves.User` loses the `zeitgeist` case. A Zeitgeist that uses a groove is now the `other` case, with the
   plugin box as `box`.

### Changed signatures

1. `PlayfieldPads.nanoBoxOf` returns `Option<InstrumentDeviceSchemaBox>`, `PlayfieldPads.nanoOf` returns
   `Option<NanoFields.View>`, `PlayfieldPads.applyPadMode` and `PlayfieldPads.resetParameters` take the Nano as a
   schema box.
2. `migrateAutomation` takes any `Field`, without a type parameter.

# Migrating from 0.1.13, plugin versions

A project now stores which version of an .odplug its devices were made with, and two versions of a plugin run side by
side. A box type of such a plugin ends with the content address of its file: `acme.tremolo:DeviceBox:<build>`. Stock
devices keep their names. Projects from before load unchanged.

1. An app that installs one version of its own plugin needs no change: a project of another version opens with the
   installed one, as before. `PluginResolver.install(load, true)` turns that off, a missing version is then an
   unavailable device. A bundle that brings another version of a plugin its user installed from a file asks before that
   version installs beside it. Live rooms are the exception: everybody in a room needs the same version of the app's
   plugin, a device of another one is unavailable there.
2. Do not compare `box.name` of an added plugin with the name in its `schema.json`. Use
   `PluginCatalogue.byBoxType(box.name)`, or `PluginBoxNames.plainOf(box.name)` for the name as its author wrote it.
3. `PluginTravel.usedBy`, `archivesOf`, `idOfAsset`, `installRemote`, `PluginLoader.idsOf` and
   `PluginStorage.readLoaded` still speak of plugins by id, one version each. For a project with several versions of a
   plugin use `PluginTravel.versionsUsedBy`, `carry`, `versionOfAsset`, `installRemoteVersions` and `PluginLoader.keysOf`.
4. `PluginPackages.Installation` has no `next-start` case any more, a new version always installs at once.
5. Decode the bytes `PluginResolver.resolveOffline` returns, it adds the versions to names that have none.
6. Pass `PluginTravel.bindingsOf(archives)` to `Project.loadAnyVersion` for a project that came with its plugin files.
