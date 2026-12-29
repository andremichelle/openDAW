# openDAW Plugins

An openDAW plugin is an instrument, audio effect or MIDI effect made by someone else, shared as one `.odplug` file.
Once installed, it appears in the [Device Browser](/manuals/device-browser) next to the stock devices and works like
one: its own panel in the device chain, presets, automation and modulation.

## Installing a plugin

Plugins from the [openDAW Community](https://opendaw.community) are listed in the Device Browser. A click installs one, see
[Community Plugins](/manuals/community-webclaps). For a file you got elsewhere:

1. Open the **odPlug** tab on the dashboard.
2. Click **Install openDAW Plugin...** below the list and choose the `.odplug` file.
3. Confirm the dialog. It reminds you that the plugin's code runs sandboxed, with no access to the internet or your
   other projects, and that you should only install plugins from people you trust.

openDAW keeps the plugin on this computer and loads it again at every start. The tab lists every installed plugin
with its name, type, id and version.

## Updating a plugin

Install the newer `.odplug` file the same way. It takes the place of the installed version, and projects that use the
plugin open with the new version.

If the new version changes the plugin's fields while the old one is loaded, openDAW keeps the new version and asks you to
reload. After the reload the new version is in use.

## Removing a plugin

Right-click the plugin in the odPlug tab and choose **Remove Plugin...**. The plugin stays loaded until you reload
openDAW.

## Unavailable devices

A project that uses a plugin which is not installed shows its devices as **Plugin missing**, with the plugin's id.
They keep their place and their settings, but they make no sound. Install the plugin and reopen the project to bring
them back.

## Building your own

Plugins are built with openDAW's plugin kit: the sound in Rust, the panel in TypeScript. The
[plugin manual](https://opendaw.community/manuals/create-a-plugin) explains every part. An AI agent that supports skills builds one from your
description after one line in the terminal:

```
npx skills add andremichelle/open-odplugs -g
```
