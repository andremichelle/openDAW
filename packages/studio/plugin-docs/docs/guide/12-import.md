---
title: The Import Module
group: Guide
order: 12
---

# The Import Module

An instrument can take a soundfont the user drops on it and turn it into its own boxes: zones of a sampler, a list of
presets, settings read from the file. The import module does this work. It is a TypeScript module of its own, next to
the editor.

## Declaring it

plugin.json names what the plugin accepts and the module's file:

```json
{
    "kind": "instrument",
    "editor": "editor.js",
    "accepts": ["soundfont"],
    "import": "import.js"
}
```

`"accepts"` lists what the studio hands over, `"soundfont"` is the one kind there is. The kit builds
`import/index.ts` into import.js the same way as the editor: TSX, sass with `?inline`, and the shared libraries
`@opendaw/lib-std`, `@opendaw/lib-jsx`, `@opendaw/lib-dom` and `@opendaw/plugin-ui` handed over by the host.

## When it runs

The editor takes the drop. An element with `context.ui.sampleDrop` accepts a soundfont from the studio's soundfont
browser when the plugin accepts soundfonts, and hands it to the import module with this device as the target:

```tsx
lifecycle.own(context.ui.sampleDrop(element, element, () => samples => addSamples(samples)))
```

Samples and audio files dropped on the same element still go to `locate` (see
[Samples and Soundfonts in the Editor](./11-samples-soundfonts-in-the-editor.md#samples-in-your-own-boxes)).

The studio reads the soundfont first. When it cannot be loaded or has no presets, the user is told and the module
does not run.

## The module

The default export is a `PluginImport`. Its `soundfont(services, bank, name, existing)` gets:

1. `services`: the studio's `PluginEditorContext.Services`, the same the editor has.
2. `bank`: the soundfont, read as a `SoundfontBank.Bank`.
3. `name`: the soundfont's name.
4. `existing`: true when the soundfont goes into a device that is already there, false for a new device.

It resolves with `Option.wrap(procedure)`, a procedure that writes the soundfont into the device, or with
`Option.None` when the user cancelled. The procedure gets the device's `PluginEditorContext` and runs inside an edit,
so it writes fields and boxes directly, without `context.edit`:

```ts
import {Option} from "@opendaw/lib-std"
import type {PluginImport} from "@opendaw/studio-adapters"

const plugin: PluginImport = {
    soundfont: async (_services, bank, name) => Option.wrap(context => {
        context.fields.string("soundfont").setValue(name)
        context.fields.number("presets").setValue(bank.presets.length)
    })
}

export default plugin
```

Do the slow work before resolving: ask the user, convert the samples, store them in the library. The procedure only
writes. A longer example that asks for a preset and stores its samples:

```ts
import {Option, Procedure} from "@opendaw/lib-std"
import type {PluginEditorContext, PluginImport, Sample, SoundfontBank} from "@opendaw/studio-adapters"

const choosePreset = (services: PluginEditorContext.Services, bank: SoundfontBank.Bank, name: string,
                      existing: boolean): Promise<Option<number>> => bank.presets.length === 1
    ? Promise.resolve(Option.wrap(0))
    : services.select({
        headline: "Import Soundfont",
        message: `Choose the preset of '${name}'.${existing ? " It replaces the zones of this device." : ""}`,
        choices: bank.presets.map(({header}, value) => ({text: header.name, value})),
        okText: "Import"
    })

const plugin: PluginImport = {
    soundfont: async (services, bank, name, existing): Promise<Option<Procedure<PluginEditorContext>>> => {
        const choice = await choosePreset(services, bank, name, existing)
        if (choice.isEmpty()) {return Option.None}
        const preset = bank.presets[choice.unwrap()]
        const stored: Array<Sample> = []
        for (const {instrument} of preset.zones) {
            for (const {sample} of instrument.zones) {
                stored.push(await services.importSample(`${sample.header.name}.wav`, encodeWav(sample)))
            }
        }
        await services.fileSamples(["My Sampler", name], stored)
        return Option.wrap(context => writeZones(context, preset, stored))
    }
}

export default plugin
```

`encodeWav` and `writeZones` are the plugin's own. `writeZones` appends the plugin's boxes with `context.boxes.append`
and refers their audio file pointers with `context.boxes.refer(pointer, context.project.useSample(sample))`.

An editor that also lets the user pick a soundfont from the disk (with `services.openFiles` and
`services.readSoundfont`) can share this code with the import module. It then applies the procedure itself, inside
`context.edit`.

## The sandbox

The import module of an installed plugin runs in a hidden sandboxed frame of its own, with the same context and
services as the editor. The drop is the user's gesture, so `services.select` and `services.openFiles` work without a
click of their own. Some requests are refused there:

1. `context.ui.dialog` and `context.ui.window`.
2. `context.ui.recordSample`.

The frame is stopped when the import does not finish in time:

1. After 30 seconds in which it waits for no dialog and no request of the studio.
2. After 5 minutes while its worker calls (`context.wasmWorker`) compute without the user taking part.

A select dialog that waits for the user, or a pending request such as storing samples, keeps it alive.

## One undo step

The import and the device it goes into are one undo step. When the soundfont makes a new device, the device is added
and stays pending until the procedure has written it. When the module resolves with none, or fails, the new device
goes again. A failure is reported to the user as "Import Failed" and its reason is logged.

Check `context.box.isAttached()` in the procedure when the work before it took long, the user may have deleted the
device meanwhile.

## What a bank holds

`SoundfontBank.Bank` is plain data, read from an SF2, SF3 or DLS file:

1. `metaData`: the soundfont's `name` and its `copyright`, when it has one.
2. `presets`: the presets in the order the file lists them. Each has a `header` (`name`, `bank`, `preset`, the
   program number) and `zones`. A preset zone has `generators` and an `instrument`, which has a `name` and zones of
   its own, each with `generators` and a `sample`.
3. `samples`: every sample of the file. A sample has a `header` (`name`, `sampleRate`, `startLoop`, `endLoop`,
   `originalPitch`, `pitchCorrection`, `type`, `link`, the index of the linked sample of a stereo pair) and `data`,
   its frames as an `Int16Array`.

`generators` holds the SF2 generators of a zone by their generator number. Each has a `value`, the key range (43)
and the velocity range (44) have a `range` with `lo` and `hi`:

```ts
const KeyRange = 43
const keysOf = (zone: SoundfontBank.InstrumentZone): SoundfontBank.Range =>
    zone.generators[KeyRange]?.range ?? {lo: 0, hi: 127}
```

Combine a preset zone's generators with its instrument zone's as the SF2 specification describes.
