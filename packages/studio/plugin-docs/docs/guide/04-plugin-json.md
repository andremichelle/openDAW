---
title: plugin.json
group: Guide
order: 4
---

# plugin.json

The manifest. openDAW reads it when the plugin is installed and lists the device by it. Its type is `PluginManifest`.

```json
{
    "id": "com.example.gain",
    "key": "MyGain",
    "version": "1.0.0",
    "kind": "audio-effect",
    "name": "My Gain",
    "icon": "Waveform",
    "brief": "Gain",
    "description": "Changes the level of the signal",
    "manual": "",
    "tags": ["utility"],
    "boxType": "com.example.gain:MyGainDeviceBox",
    "module": "com_example_gain.wasm",
    "editor": "editor.js"
}
```

## Fields

| Field | Required | Meaning |
|---|---|---|
| `id` | yes | yours for life: a letter, then lower case letters, digits, `.`, `_`, `-`, at most 128 characters |
| `key` | yes | the name scripts and presets use (`unit.addAudioEffect("MyGain")`) |
| `version` | yes | `major.minor.patch` |
| `kind` | yes | `instrument`, `audio-effect` or `midi-effect` |
| `name` | yes | shown in the device browser and on the device |
| `icon` | yes | the name of one of openDAW's icons |
| `brief` | yes | a few words in the device browser |
| `description` | yes | a sentence or two in the device browser |
| `manual` | yes | the url of the plugin's manual, `""` without one |
| `tags` | yes | words the device browser filters by |
| `boxType` | yes | the device box type in schema.json, `<id>:<Key>DeviceBox` |
| `module` | yes | the DSP module file |
| `editor` | no | the editor file. Without it the device shows generic controls for its parameters |
| `workers` | no | worker modules the DSP hands jobs to, see [Workers](./09-workers.md) |
| `editorWorkers` | no | worker modules the editor calls, see [Workers](./09-workers.md) |
| `migrate` | no | the module upgrading older boxes, see [Migrations](./14-migrations.md) |
| `script` | no | the script module, see [Scripts](./13-scripts.md) |
| `accepts` | no | what the studio hands the import module, only `["soundfont"]` today |
| `import` | no | the import module, see [The Import Module](./12-import.md) |
| `shortcuts` | no | the editor's keyboard shortcuts by id |
| `create` | no | the values a new device starts with |
| `createBoxes` | no | the plugin's own boxes a new device starts with |

## File names

`module`, `editor`, `migrate`, `import`, `script` and every worker name a plain file: a lower case letter, then lower
case letters, digits and `_`, ending in `.wasm` or `.js` (`com_example_gain.wasm`, `editor.js`). The kit builds each
from its folder:

| Field | Built from |
|---|---|
| `module` | `Cargo.toml` and `src/` |
| `editor` | `editor/index.tsx` or `editor/index.ts` |
| `import` | `import/index.ts` |
| `script` | `script/index.ts` |
| `migrate` | `migrate/index.ts` |
| a worker `my_worker.wasm` | the crate `workers/my-worker/` |

## shortcuts

Keys the editor handles, listed in openDAW's shortcuts so users can rebind them. The id is the plugin's own, the
editor binds it with `context.shortcuts.on(element, id, action)`. `code` is a `KeyboardEvent.code` (`"KeyA"`,
`"ArrowUp"`) or `"DeleteAction"` (Delete and Backspace). The type is `PluginShortcut`.

```json
"shortcuts": {
    "delete-lane": {"code": "DeleteAction", "description": "Delete the focused lane"},
    "next-step": {"code": "ArrowRight", "alt": true, "description": "Select the next step"}
}
```

## create

Values a new device starts with, by field path (schema names joined with `.`, list elements by their index). A value
is written as it is. Three forms do more. The type is `PluginCreateValue`.

| Form | Meaning |
|---|---|
| `12`, `true`, `"saw"` | the value |
| `{"type": "init", "value": 12}` | the value, also kept as the field's initial value |
| `{"type": "random", "min": 0, "max": 65536}` | a random integer from `min` up to `max`, `max` excluded (a seed) |
| `{"type": "refer", "target": "groove"}` | a pointer refers to a box of the project. `groove` is the project's global groove |

```json
"create": {
    "version": 1,
    "seed": {"type": "random", "min": 0, "max": 2147418112},
    "patterns.1.steps": 12
}
```

## createBoxes

The plugin's own boxes a new device starts with, in this order. `box` is the box type, `into` the path of the
collection field of the device box the new box points into, `values` its starting values like `create`. The type is
`PluginCreateBox`. See [schema.json](./05-schema-json.md) for collections.

```json
"createBoxes": [
    {"box": "com.example.steps:StepBox", "into": "steps", "values": {"label": "Step 1"}}
]
```
