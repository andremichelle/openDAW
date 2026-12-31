# Custom Plugins

Instruments, audio effects and MIDI effects made by others, or by you, work in openDAW next to its own devices. You can
automate and modulate them, and save presets. This page explains how to install and update them, and how to make
your own with an AI agent, without knowing how to program.

## Two formats

| | odPlug | WebCLAP |
|---|---|---|
| File | `.odplug` | `.wclap.tar.gz` |
| Made for | openDAW | every host that supports [WebCLAP](https://github.com/free-audio/web-clap) |
| Written in | Rust and TypeScript | C++, or any language that builds a CLAP plugin for WebAssembly |
| In the studio | a device of its own, built like the stock devices | runs in the [WebCLAP](/manuals/devices/audio/wclap) device |

Both are installed, listed and updated the same way.

## Installing a plugin

Plugins shared on the [openDAW Community](/manuals/community) are listed in the [Device Browser](/manuals/device-browser).
Click one to try it, **Enter** keeps it. You do not need an account.

The **Plugins** tab on the dashboard lists the plugins of both formats with type, vendor, license, version and size.
Its three buttons switch between the plugins hosted by openDAW, those shared on the Community and those on this device.
Click a plugin to install it.

For a file you got elsewhere:

1. Click **Import Plugin...** next to the search and choose the file.
2. Confirm the dialog. Only install plugins from people you trust.

An installed plugin stays on this device and is there again at every start.

## Updating plugins

An update never changes a project without your consent, unless the new version was measured to sound the same.

### New versions for new devices

**Updates available** appears at the **Plugins** tab when there are newer versions of your plugins. Click it and choose **Update**.
Devices you add from then on use the new version. Your projects keep the versions they have, and two versions of a
plugin can play in one project.

### Updating a device in a project

1. Open the menu of the device and choose **Update to …**. When several devices use the plugin, **Update in the Whole
   Project** updates all of them.
2. The dialog shows what the author changed and whether both versions sound the same. If that was not measured before,
   the studio compares them first, which takes a moment. Choose **Update**.
3. Listen. If you do not like the result, undo it.

Settings, automation, modulation and MIDI mappings move along. If the new version cannot take them over, nothing changes
and the studio tells you why.

Before every update the studio keeps a copy of the project. **Go Back** in the device menu lists these copies and opens
one as a project of its own, also days later.

A newer `.odplug` file you import is offered in the device menu the same way. For a WebCLAP file, import the new one and
pick it in the device under **Load Plugin > Local**.

### Updates that sound the same

When a plugin gets a new version on the Community, openDAW renders test projects with the old and the new version and
compares them. If they sound the same and the author says so too, your projects get the new version by themselves the
next time you open them. If it cannot be downloaded, the project keeps its version. In a live room, devices only change when
someone updates them.

## Removing a plugin

In the **Plugins** tab, select the plugins on this device, right-click one and choose **Remove Plugin…**. The studio
names the projects that use it before it deletes anything. A plugin the open project uses cannot be removed.

Older versions of a plugin that nothing uses are deleted with it. A version that a project still uses stays, also one that
only **Go Back** needs. You can delete a single older version on the Storage page.

## Missing plugins

When an odPlug is not on this device and cannot be downloaded, its device shows **Plugin missing**. A WebCLAP device
shows **Failed** with the reason. Both keep their place and their settings. Install the plugin and open the project again.

To give a project to someone else, export it as a bundle. It carries the plugins it uses. In a live room, everyone gets
them automatically.

## Make a plugin with AI

You describe what you want, an AI coding agent builds it, and you listen and ask for changes. The agent needs a skill, a set
of instructions about how openDAW plugins are built, look and are tested. There is one for each format:

| | odPlug | WebCLAP |
|---|---|---|
| Repository | [open-odplugs](https://github.com/andremichelle/open-odplugs) | [open-webclap](https://github.com/andremichelle/open-webclap) |
| Skill | `npx skills add andremichelle/open-odplugs -g` | `npx skills add https://webclap.opendaw.studio -g` |
| Plugins to try | [odplugs.opendaw.studio](https://odplugs.opendaw.studio) | [webclap.opendaw.studio](https://webclap.opendaw.studio) |

Take odPlug for a plugin made for openDAW. Take WebCLAP if it should also run in other hosts, or if you port an existing
CLAP or JUCE plugin.

### What you need

1. A coding agent, for example [Claude Code](https://claude.com/claude-code), Codex or Cursor.
2. A Mac or Linux computer. On Windows, run the agent in [WSL](https://learn.microsoft.com/windows/wsl/install).
3. An account on the [openDAW Community](https://opendaw.community), only to share the plugin.

### 1. Teach your agent

Send this message to your agent once. For a WebCLAP, use the other command from the table.

```
Please set up the openDAW plugin skill on this computer.
If Node.js is not installed yet, install it for me first.
Then run: npx skills add andremichelle/open-odplugs -g
```

Start a new chat afterwards, so that the agent uses the skill. The first plugin takes longer, because the agent installs its
build tools first.

### 2. Describe the plugin

Start the agent in an empty folder and describe the plugin and its controls:

```
Make an openDAW audio effect: a tape saturation with Drive, Tone, Wow and Mix.
```

```
Make an openDAW instrument: a soft pad synth with two detuned saws, a slow filter and a long release.
```

```
Make an openDAW MIDI effect: an arpeggiator that follows the song tempo, up, down or random, in sixteenths.
```

### 3. Try it

The agent opens a test page in your browser. It runs the plugin in openDAW's audio engine and shows its panel. Play an
instrument with the keyboard on the page or with a MIDI keyboard. For an effect, pick an input, such as a test tone, an audio
file or your microphone.

Tell the agent what you hear and what you want instead: "the drive is too harsh", "add a low cut", "the release should go up to
ten seconds". The page loads every new build by itself.

### 4. Use it in openDAW

The agent tells you where the finished file is. Install it with **Import Plugin...** in the **Plugins** tab on the dashboard.
Ask the agent to raise the version for every build you install.

### 5. Share it

1. On the Community, open **Settings > Publishing > Agent keys** and make a key for your agent. It is shown once.
2. Ask the agent to share the plugin. The first time it gives you a command for the key. Run it in your own terminal and
   paste the key there. Never paste it into the chat.
3. The agent uploads the plugin and your browser opens its page, filled in. Look at it and choose **Publish plugin** within 30
   minutes. Nothing is public before that.

Without an agent, open [New plugin](https://opendaw.community/plugins/new) and pick the file, up to 64 MB. Only share what you built yourself,
or ported as its license allows.

## Publishing a new version

Raise the version in the plugin, build it and choose **Upload new version** on its page, or ask your agent to publish it.
The page, the likes and the comments stay, and earlier versions can still be downloaded.

1. The form asks whether the new version sounds the same and what changed. Users read this before they update.
2. openDAW compares the new version with the ones before. This can take some minutes.
3. A version that would break existing projects cannot be published, for example one without a control that the previous version
   had. The site names what is missing.

So keep every control you once shared, and add new ones.

## Programming it yourself

The [plugin manual](https://opendaw.community/manuals/create-a-plugin) explains every part of an odPlug, with the
[API reference](/docs/plugins/) for its functions. For a WebCLAP, read
[building a WebCLAP for openDAW](https://github.com/andremichelle/open-webclap/blob/main/docs/building-for-opendaw.md).

If you only need a small effect, instrument or MIDI effect, you can also write a script inside the studio, without any
tools: [Werkstatt](/manuals/devices/audio/werkstatt), [Apparat](/manuals/devices/instruments/apparat) and
[Spielwerk](/manuals/devices/midi/spielwerk).
