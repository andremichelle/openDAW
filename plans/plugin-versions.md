# Plugin versions: an update must not break or change a project

Covers odPlug and WebCLAP the same way. Goes to `plans/plugin-versions.md` on the new branch.
"Build" means one exact plugin file, named by its content address. Status: built on the branches `plugin-versions` of openDAW and of the
Community (own checkout `opendaw-community-versions`), not committed. Open: the tests in the browser and the release.

## Requirements

1. An update that keeps the sound reaches all projects without approval.
2. An update that breaks projects never reaches them: the Community refuses one that lost settings, and the studio does not
   update a device to one that was measured as broken for its version.
3. Every update comes with a message on what changed and a checkbox, whether it is backwards compatible. The measurement goes into
   the update's data beside that, and the studio reacts to it (André, 2026-12-30).
4. WebCLAP and odPlug are imported, listed and updated the same way, in one Plugins tab.
5. Every other update: each device keeps its version until the user updates it.

## 1. The version is part of the odPlug box

1. The box type stored in a project names the build: `acme.tremolo:TremoloDeviceBox:<content address>`, also for the plugin's
   other boxes. One namespace, `PluginBoxNames`, joins and splits these names. (`@` is not allowed in box names.)
2. The Rust engine, module loading, workers and offline render look up by box type and need no change. lib-box needs none.
3. Work, because it is keyed by plugin id today: `PluginPackages`, `PluginLoader`, `PluginPresetFiles`, `PluginCatalogue`,
   `PluginResolver`, `StudioScriptHost`. They hold several builds per id. `PluginCatalogue.added` stays the newest
   build per plugin (device browser, shortcuts, scripts), a second list holds all builds for lookups by box type.
4. The plugin's own code sees plain names. Translated in: the migration snapshot, the editor frame's messages in both directions,
   the editor contexts, `PluginBoxes.append`, `createBoxes`, script modules and the plugin clipboard. Stock devices are untouched.
5. Older projects have plain names. The name gets its build in the raw bytes before decoding, so all ids stay: the build from the
   project's own bundle, else the build that was installed when this studio version first started. That build is recorded once
   per plugin and never changed, a later update does not alter it. JSON imports are renamed and their plugins loaded before decoding.
6. A live room: guests never rename. The host's names count, a guest fetches exactly that build.

## 2. Storage and travel, all by content address

1. `plugins/<id>.odplug` stays the newest version, older builds go to `plugins/builds/<content address>.odplug`.
2. Bundles, shared folders, live rooms and cloud backup carry every build a project uses. The hash is checked on arrival.
   Old bundles and backups stay readable.
3. Removing a plugin and deleting an old build are two separate removals in the backup.
4. A build that is missing here: bundle, Community, live room guest, else unavailable with its data kept. When another version is installed, the device's menu and a question at opening offer to switch to it. The sound cannot be compared then (the project's version is missing), the question says so, and a copy of the project is kept for Go Back.
5. `StorageScan` counts the builds that projects, templates, presets, before-update copies and the open project use. A plain name counts
   as a use of the recorded build.

## 3. Updating a device

1. First a trial on a copy of the whole project: load the new build, replace the boxes, collect the migration's answers and any
   failure. Then the same in the project in one undo step: new boxes, every pointer (automation, modulation, MIDI, side chain) moved
   to the same field, the answers applied (also to automation and modulation depths), old boxes deleted. `PluginMigrations` gets
   a variant that runs inside an open transaction and returns its failures.
   New ids are derived from the old id and the new build, so two people updating at once in a room get one device.
2. If the new build does not load, a migration fails or a pointer has no field to go to, nothing changes and the user is told.
3. Open windows and preset origin follow the device to its new id. The device is deselected before and selected after,
   selection boxes are not moved.
4. A WebCLAP device changes its `url` as today, but the new build's parameters are read first: the update is refused when a
   parameter with automation, modulation or MIDI is gone, hidden or read-only (today its automation is deleted, undo does not
   bring it back). A refused state gets a status of its own and the device returns to its old build.
5. Device menu: "Update to 1.3.0…" and "Update in the Whole Project…". The dialog shows the author's message, whether it is
   backwards compatible, and a warning where openDAW measured something else. A device whose version was measured as broken is not
   updated, the user is told. No update without a measurement: where the list has none, the studio measures both versions first,
   and does not update when that fails.
6. Before the first update the studio writes a copy of the project as it is at that moment, with full names, also when it was
   never saved. "Go Back…" opens it as "… (before update)".
7. A preset keeps its build. On a device of a newer build its values are read through the migration first and copied, the device and
   its automation stay. When that is not possible (the preset is newer, the migration fails), the device is replaced and the user is told.
8. The WebCLAP dialog that rewrites every project, template and preset is removed.

## 4. Updates that keep the sound

1. The Community's lists carry `changes`, `compatible` (the author's word) and `measured` (per older build: same, different, broken,
   with the reason), all optional. Each listed build is compared directly with the newest, up to the last five. Nothing is concluded
   from a chain. "Such a build" below: the author says compatible and it was measured as the same.
2. On open, devices on such a build move to the newest through the steps of section 3, outside the undo history. The file on disk
   changes with the next save. Any failure or no connection: the device keeps its build.
3. In a live room only an explicit update moves a device.

## 5. The Community check (own checkout and branch)

1. Settings, compared recursively with every published version. Refused:
   1.1 odPlug: another kind or content type, a box type or key gone, another field, element or pointer type, a shorter list, a pointer
       rule that accepts less, a pointer that becomes mandatory or exclusive, a new mandatory pointer, a changed `device-type` or
       `content` tag, a parameter turned into `reserved`. Changed ranges, `deprecated` and `reserved` need a `migrate.js`.
   1.2 WebCLAP: a plugin of the bundle or a parameter gone or turned hidden or read-only. Older versions are read again from their
       files. The reader's wrong flag for hidden parameters (`wclap-host.worker.mjs:190`) is corrected.
2. Opening: the new version must open test projects made with older ones. A crash, a refused state or a value that is not finite
   counts as broken. A studio that does not answer or cannot compare yet is asked again every hour.
3. Sound: openDAW's page `/plugin-compare` makes short test projects with an old build (defaults, bundled presets,
   seeded settings, automation) and renders them for a fixed time. A fresh page installs both builds, opens the same bytes and
   moves the devices through section 3, so `migrate.js` is tested too.
   Both sides render twice. Same sound: no sample differs by more than -120 dB, neither side differs from itself,
   not silent, every device reported ready, and the old build differs from a render with the device switched off (else nothing was
   tested). Everything else counts as a sound change. The offline render passes device failures on, today it drops them.
4. It runs after the file is checked and before it is published. The form shows the result in a section of its own, apart
   from the checkbox (the two are independent), and Publish waits for it. No outcome refuses the version. The same page takes two files from anyone and plays both sounds of every test project.
5. The form asks "What changed?" (needed) and has the checkbox "This version is backwards compatible.".
6. Readers of the new names: `publish/bundle.ts`, Live Preview, `presets/inspect.ts`, the preset picture (exact build).
7. The studio applies 1.1 to an .odplug installed from a file: a warning, old devices keep their version.
8. Open, not in this plan: WebCLAPs from the openDAW cloud (admin tool) and the commons do not pass this check. They carry
   neither the author's word nor a measurement, so they never move by themselves.

## 6. One Plugins tab

1. "WebCLAP" and "odPlug" become "Plugins": name, type, format, vendor, license, version, size.
2. Sources: openDAW cloud, Community, this device. A click installs, for both formats.
3. One "Import Plugin…" for `.odplug`, `.wclap`, `.tar.gz` and `.wasm`, same warning and result. An imported WebCLAP is listed in
   the device browser at once.
4. One update bubble and dialog: newest versions for new devices, projects keep theirs.
5. Removing a build in use names the projects and is refused for the open one.

## Built differently

1. The windows of a device close when it is updated, they do not follow it to its new id.
2. A copy of the project is kept before every update, not only before the first.
3. A plugin's script module that prints `box.name` sees the name with the build. No published plugin compares it.
4. What an older version already lost to the newest one is not asked of the next version again, else its author could never publish.
5. A comparison that takes too long (4 minutes a
   version, 10 in all) counts as a changed sound too.
6. The settings check is one file in openDAW (`PluginCompatibility.ts`) and a copy in the Community, which uses the published SDK. An
   .odplug from a file that cannot replace the installed version says so in the "Plugin Installed" dialog.
7. The openDAW cloud's plugins are one flat list, without its folders.
8. Remove Plugin deletes the older versions nothing uses too, a kept copy counts as a use. When a file could not be read they stay.

## Order

1. ~~Names, several builds, storage and travel.~~ 2. ~~Update, undo, Go Back.~~ 3. ~~Render function.~~ 4. ~~Community check, form,
lists, readers.~~ 5. ~~Same sound on open.~~ 6. ~~Plugins tab.~~
7. Release order, by you: SDK, then the Community with its readers, then the studio. Otherwise Live Preview plays new projects
   without their odPlugs. With the new SDK, Live Preview hands `PluginTravel.bindingsOf(archives)` to `Project.loadAnyVersion`, so
   projects with plain names find the build in their bundle.
8. The manual of open-odplugs (what an update has to keep, `migrate.js`, how versions are compared) and its
   `npm run share` (`changes`, `compatible`). The share command has to send
   `changes` before the Community is released, else its updates are refused.

## Tests

1. Node: two builds in one project, save and load, undo and redo of an update with automation and child boxes, failed migration, a
   WebCLAP parameter gone, two people updating at once, plain names, bundle, shared folder, backup, presets, copy and paste, missing build, a real pair of live room documents.
2. Engine in node: two builds sound at once, each like alone, a replaced device gets the new module, an old project renders sample
   for sample as before.
3. Community: one test per refusal, sound equal, different, random, silent, not finite, studio not answering.
4. Browser at the end: install 1.0, save, update to 1.1, listen, undo, Go Back, the Plugins tab in all its states.
