# Plugins travel with projects

**Status (2026-12-11):** done, all five phases shipped on next-release (7b551b314).

A project that uses a plugin installed from an `.odplug` file must run anywhere it goes. Today the plugin stays behind
in the browser that installed it (`PluginStorage`, OPFS `plugins/<id>.odplug`), and the project opens elsewhere with a
placeholder device (`PluginResolver.registerPlaceholder`). Samples, soundfonts and WebCLAPs already travel; `.odplug`
plugins were missed in every path.

## Rules

1. A project that leaves the browser carries every `.odplug` plugin it uses, the same file the user installed.
2. A plugin that arrives with a project is installed only after the user agrees. One dialog lists every plugin the
   project brings that is not installed yet (name, version, the sandbox warning of `PluginInstalls.install`), with
   Install and Cancel. Cancel opens nothing. A live room does not ask, joining it installs what it uses.
3. A plugin already installed under the same id stays as it is, the bundled copy is not installed over it.
4. Every installed `.odplug` is part of the cloud backup, used by a project or not, and comes back on every device the
   backup syncs to.
5. Stock plugins never travel, they ship with openDAW.

## Phases

1. ~~**Project bundle (.odb).**~~
    1. `ProjectBundle.encode` writes `plugins/<id>.odplug` for every installed plugin whose box types appear in the
       project graph (`PluginLoader.idsOf` on the graph's box names, stock ids left out), read from `PluginStorage`.
       A used plugin whose file is missing fails the export with its name, nothing is left out silently.
    2. `ProjectBundle.decode` reads the manifests of the bundled plugins before the project loads (`TarArchives.unpack`,
       no install yet), asks through `RuntimeNotifier.approve` (rule 2), then installs each through
       `PluginStorage.install`. A failed install stops the open and names the plugin.
    3. Covers every caller: Open Bundle, the demo projects, community and stage publishing (they encode the same way).
    4. Tests: encode carries a used plugin and leaves out an unused one, decode asks once, Cancel installs nothing and
       opens nothing, an installed id is not overwritten.
2. ~~**Cloud backup.**~~ `CloudBackupPlugins` beside `CloudBackupWclaps`: `plugins/<id>.odplug`, a catalogue and
   tombstones, upload of every installed plugin, download of the ones missing here, removal synced through the
   tombstones. A plugin coming down from the user's own backup was installed by the user before, it needs no new
   approval. Works for every `CloudHandler` (Dropbox, Google Drive, Nextcloud, custom server).
3. ~~**Nextcloud shared folders.**~~ `SharedFolderSync` uploads the plugins a shared project uses beside its samples and
   soundfonts (`openDAW/assets/plugins/<id>.odplug`, uploaded once). A student opening the project is asked as in
   rule 2. Check WebCLAPs on the same path, `SharedFolderSync` does not carry them either.
4. ~~**Live rooms.**~~ The asset server serves a used plugin's `.odplug` to the other participants like a WebCLAP
   (`AssetServer`, `PeerAssetProvider`, a provider like `ChainedWclapProvider`). A participant who joins installs the
   room's plugins without a dialog before the room's project opens.
5. ~~**Presets.**~~ A preset of a device from an `.odplug` plugin names its plugin (id, version). Applying it where the
   plugin is missing says so and offers to install it, cloud backup of presets keeps working as it does.
   Done as: a preset names its plugin by its box types (the version is not in the preset format). Applying it asks to
   install the plugin from its `.odplug` file, Cancel applies nothing.

## Acceptance test

1. Install an `.odplug` plugin, put its device in a project, export the bundle.
2. In a browser profile without the plugin, open the bundle: one dialog names the plugin, Install opens the project and
   the device shows its own editor and plays. Cancel opens nothing and installs nothing.
3. Remove the plugin, open the bundle again with the plugin installed under the same id: no dialog, the installed copy
   is used.
4. With a cloud backup connected: install a plugin, sync, sync a second browser profile, the plugin is installed
   there. Remove it in one profile, sync both, it is gone in both.
5. Shared folder: the second user is asked, installs, hears the device. Live room: the second user joins without a
   dialog and hears the device.
