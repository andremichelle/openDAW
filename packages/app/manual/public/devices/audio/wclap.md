# WebCLAP

Hosts a WebCLAP plugin inside openDAW. A WebCLAP is a CLAP plugin compiled to WebAssembly, so synthesizers and effects built for desktop DAWs run right in the browser, together with their own user interface.

---

![screenshot](wclap-screenshot.webp)

---

## 0. Overview

_WebCLAP_ comes in three flavours:

- **WebCLAP** in the _Instruments_ list plays notes like any other instrument
- **WebCLAP** in the _Audio Effects_ list processes the signal of a track or bus
- **WebCLAP** in the _MIDI Effects_ list changes the notes before they reach the instrument

All share the same editor. Most plugins have their controls in a window of their own, which floats above the studio. A plugin made for openDAW can show them right in the device instead. Then **Load Plugin**, **Parameters** and, if it also has a window, **Open Window** are in the device menu.

Plugins come from the openDAW cloud, from the [openDAW Community](/manuals/community) or from a file on your disk. [Custom Plugins](/manuals/custom-plugins) explains how to install and update them, and how to make your own. You can learn about the format at [github.com/free-audio/web-clap](https://github.com/free-audio/web-clap).

---

## 1. The Device

![device](wclap.webp)

### 1.1 Plugin

The box at the top shows the name and the vendor of the loaded plugin. While a plugin downloads or starts, the second line shows the progress ("Downloading… 42%", "Loading..."). If a plugin cannot be loaded, it reads **Failed** with the reason, and the device passes the audio through unchanged.

### 1.2 Load Plugin

Opens the plugin menu. It only lists plugins that fit the device: instruments in an instrument, audio effects in an audio effect, MIDI effects in a MIDI effect.

- **Cloud** lists the plugins hosted by openDAW, arranged in folders. A plugin is downloaded the first time you pick it and stays on your computer afterwards.
- **Community** lists the WebCLAPs shared by members of the openDAW Community, see [openDAW Community](/manuals/community), downloaded and kept the same way.
- **Local** lists the plugins you imported yourself.
- **Import WebCLAP...** loads a `.wclap.tar.gz` or `.wasm` file from your disk. If the file holds several plugins, pick one from the dropdown in the dialog that follows, the first plugin is preselected.

### 1.3 Open UI

Shows the plugin's own window. While the window is open the button reads **Close UI**. The button is available once the plugin is ready. It reads **No UI** when the plugin has no window, use **Parameters** then.

### 1.4 Parameters

Lists every parameter the plugin publishes, grouped the way the plugin groups them. Each parameter offers:

- **Enter Percentage...** to type an exact value
- **Create Automation** to add an automation lane for it
- **Learn Midi Control...** to map a hardware knob or fader
- **Modulate** to connect a modulator
- **Reset Value**

Moving a control in the plugin's own window puts it at the top of the menu under **Last touched**, newest first (up to five). Clicking one creates its automation lane, clicking an automated one removes the lane again.

### 1.5 Audio In

Appears on instruments with an audio input. Pick the track or device that feeds it.

### 1.6 Update

Appears when there is a newer version of the plugin. Your project keeps the version it has until you update the device, see [Custom Plugins](/manuals/custom-plugins).

---

## 2. The Plugin Window

Each plugin opens in its own floating window. You can open several at once.

- **Move** the window by dragging its title bar.
- **Zoom** it with the menu in the title bar: 50%, 75%, 100% or 125%. Plugins of a fixed size do not have this menu.
- **Popout** moves the plugin into a browser window of its own, and back.
- **Bring to front** by clicking a window. The first click on a window in the background only brings it forward, so it never turns a knob by accident.
- **Close** with the × button or with **Close UI** in the device.

### 2.1 Default Zoom

Plugins that can be resized open at 75% of their own size. Change this in **Preferences › WebCLAP › Default plugin window zoom**. Once you pick a zoom for a plugin, openDAW remembers it for that plugin.

### 2.2 Inside the Plugin

Plugins that tell openDAW which control is under the mouse get two extras inside their window:

- **Right-click** a control for the same menu as in **Parameters** (automation, MIDI learn, modulation)
- **Double-click** a control to type a value

Keyboard shortcuts keep working while you use the plugin: key combinations with ⌘ (or Ctrl) reach the studio, so you can save or undo without clicking outside the plugin first. Plain keys reach the plugin and the studio, so the computer keyboard still plays notes.

---

## 3. Saving and Sharing

- The plugin's settings (its sound, its current program) are saved with your project.
- Plugins you load are stored in your browser and listed in the **Plugins** tab of the dashboard, under the plugins on this device. Right-click one there and choose **Remove Plugin…** to delete it from this device and your cloud backup. Projects that use it still open, the device then passes the audio through.
- **Save Bundle File to Disk (.odb)** includes the plugins a project uses, so the bundle opens on another computer with everything in place.
- Cloud backup stores your imported plugins along with your projects.
- In a live room, the other participants receive the plugins of the project automatically.
