---
title: House Design
group: Guide
order: 11
---

# House Design

A plugin sits in the device panel next to the stock devices. Users should not see where openDAW ends and the plugin
begins. These rules are the ones the stock devices follow. Their editors are written with the same `DefaultFactory`
and are the best reference: [crates/stock-devices](https://github.com/andremichelle/openDAW/tree/next-release/crates/stock-devices),
each device in its `editor/` folder.

## Start from a stock device

If a stock device already does the job of your plugin, or a part of it, copy its layout and its kind of controls.
Open its editor before you draw anything. A tremolo looks like Tidal: a display of the wave across the top and a knob
for every value, the wave shape drawn from knobs, not picked from names. What the user asked for wins: when they name
the choices (Sine, Triangle, Square), keep them as named choices and keep the rest of the stock layout.

| The job | Stock device |
|---|---|
| tremolo, auto-pan, a volume or pan LFO | [Tidal](https://github.com/andremichelle/openDAW/tree/next-release/crates/stock-devices/device-tidal/editor) |
| echo, tempo synced delay | [Delay](https://github.com/andremichelle/openDAW/tree/next-release/crates/stock-devices/device-delay/editor) |
| reverb | [Free Reverb](https://github.com/andremichelle/openDAW/tree/next-release/crates/stock-devices/device-reverb/editor), [Dattorro Reverb](https://github.com/andremichelle/openDAW/tree/next-release/crates/stock-devices/device-dattorro-reverb/editor) |
| compressor, limiter, gate | [Compressor](https://github.com/andremichelle/openDAW/tree/next-release/crates/stock-devices/device-compressor/editor), [Maximizer](https://github.com/andremichelle/openDAW/tree/next-release/crates/stock-devices/device-maximizer/editor), [Gate](https://github.com/andremichelle/openDAW/tree/next-release/crates/stock-devices/device-gate/editor) |
| distortion, saturation, bit reduction | [Waveshaper](https://github.com/andremichelle/openDAW/tree/next-release/crates/stock-devices/device-waveshaper/editor), [Fold](https://github.com/andremichelle/openDAW/tree/next-release/crates/stock-devices/device-fold/editor), [Crusher](https://github.com/andremichelle/openDAW/tree/next-release/crates/stock-devices/device-crusher/editor) |
| equaliser, filter | [Revamp](https://github.com/andremichelle/openDAW/tree/next-release/crates/stock-devices/device-revamp/editor) |
| stereo width, panning, phase | [Stereo Tool](https://github.com/andremichelle/openDAW/tree/next-release/crates/stock-devices/device-stereo-tool/editor) |
| synthesizer | [Vaporisateur](https://github.com/andremichelle/openDAW/tree/next-release/crates/stock-devices/device-vaporisateur/editor), [Neon](https://github.com/andremichelle/openDAW/tree/next-release/crates/stock-devices/device-neon/editor), [Tubular](https://github.com/andremichelle/openDAW/tree/next-release/crates/stock-devices/device-tubular/editor) |
| sample player | [Nano](https://github.com/andremichelle/openDAW/tree/next-release/crates/stock-devices/device-nano/editor) |
| velocity, pitch or key range of notes | [Velocity](https://github.com/andremichelle/openDAW/tree/next-release/crates/stock-devices/device-velocity/editor), [Pitch](https://github.com/andremichelle/openDAW/tree/next-release/crates/stock-devices/device-pitch/editor), [Filter](https://github.com/andremichelle/openDAW/tree/next-release/crates/stock-devices/device-note-filter/editor) |
| arpeggiator, rhythm generator | [Arpeggio](https://github.com/andremichelle/openDAW/tree/next-release/crates/stock-devices/device-arpeggio/editor), [Euclid](https://github.com/andremichelle/openDAW/tree/next-release/crates/stock-devices/device-euclid/editor) |

## What openDAW draws

openDAW draws the device's header (icon, name, power, presets, menu), the frame around it and the meter of its
output. The editor fills the controls area only.

1. No title, logo or version in the editor. The header shows the name.
2. No output meter. openDAW meters every device. Draw a meter only for a value openDAW does not show, like gain
   reduction.
3. No preset selector. The header has one.
4. The header is reserved for the button that opens a bigger editor window (`ui.header`). Parameters and mode
   switches like Mono and Poly stay in the body.

## The body

1. The body is 192 pixels high, with 8 pixels of padding at the top and bottom. The content has exactly 176 pixels.
2. Make the device as narrow as possible. The panel scrolls sideways and every pixel counts.
3. The editor never scrolls and never changes its size while it is used.
4. The width of the root element is `min-content`. A grid with fixed columns measures right. A grid or flex layout
   with `auto` columns can report less than its controls need, give it `width: max-content` then.

## The grid

The stock devices lay out their controls on a grid of 56 pixel cells, three rows high. Three rows of 56 pixels with
two gaps of 4 pixels fill the 176 pixels exactly.

```sass
component
  display: grid
  grid-template: repeat(3, 56px) / repeat(2, 56px)
  row-gap: 4px
  align-items: start
```

1. One knob takes one cell. A wider control spans columns (`grid-column: 1 / -1` spans all of them).
   Controls fill the cells in order. To put one into a certain cell, wrap it in a `div` and place the `div`. Some
   controls draw no box of their own, so `grid-row` on them has no effect.
2. Choose the number of columns from the controls, so every row is filled. Do not leave a single control alone in a
   row when it fits into another one.
3. Text never sets a width. A longer or shorter label must not move a column.
4. Equal controls have equal sizes: two switches the same size, two drop-downs in one row the same width, wide
   enough for the longest choice.
5. Every row has a fixed height. Nothing that changes while the device runs (a value, a note name, a highlighted
   step) moves the layout. Reserve the space instead of showing and hiding elements.
6. A knob, a drop-down and a single switch take one cell. A radio group or a row of switches takes a whole row, all
   columns. A control never spans rows, only a display does.
7. Every cell aligns its content to its top (`align-items: start`), so the titles of a row sit on one line. A control
   in a cell has its title above it: the knob titles itself, other controls go into `factory.column(title, ...)`.
8. Leave no empty space at the bottom. A device that needs fewer rows than three has only those rows
   (`repeat(2, 56px)`) and spreads the spare height as equal gaps above, between and below them
   (`height: 100%` and `align-content: space-evenly`).

## Controls

| Value | Control | Like |
|---|---|---|
| a continuous parameter | `factory.knob(parameter)`, titled with the parameter's name | Reverb |
| a value with an order that steps (note lengths, octaves, steps) | `factory.knob(parameter)` of a `float32` with `labels` | Rate of Tidal |
| a few named choices without an order | `factory.radioGroup(target, choices, {framed: false})` in `factory.column(title, ...)` | Tuner |
| many named choices without an order | `factory.parameterDropDown(parameter, names)` in `factory.column(title, ...)` | Chord Keys |
| a switch | `factory.checkbox(parameter, {icon: "Checkbox"}, {framed: false, color: "cream", title, rows: [0.625]})` | Stereo Tool |
| a parameter heavy device | `factory.parameterLabel(parameter)` under a 9 pixel title, in rows | Delay, Gate |

1. A radio group of text choices has no frame. The active choice is coloured, the others stay plain text. Its labels
   are 10 pixels: pass `className: "choices"` to `radioGroup`, the class lands on the group, and give it
   `font-size: 10px`. The labels inherit it. Fold sets the same size on the `div` around its oversampling choice.
2. An unchecked switch without a frame shows its tick at 0.3 opacity, so it reads as off and still shows where to
   click. The checkbox does that by itself, do not restyle it.
3. A value with an order is a knob, even when it steps. Note lengths are a knob that snaps from 1/2 to 1/32: a
   `float32` from 0 to the last index with the lengths as `labels`, like Rate of Tidal. A radio group or a drop-down
   is only for names without an order, like the waveforms of an oscillator or Mono and Poly of Nano.
4. A radio group takes a whole row and puts its choices side by side. It never wraps or stacks, so the row must be as
   wide as all its labels. Two or three short names fit into the row of a device two cells wide (112 pixels). More
   choices, or longer names than the row holds, go into `parameterDropDown`.
5. Two named alternatives (Sine and Square) are a radio group, of a `boolean` or `int32` field with `labels`, like Mono
   and Poly of Nano. A switch is for on and off only.
6. A drop-down has the size of the one in Chord Keys: its `button` gets `font-size: 12px`, so the frame is 18 pixels
   high with 9 pixel text, and `width: 100%` of its cell. Scale the whole button, never only its text. In a column the
   button stretches to the 32 pixel row of a knob, so give it `align-self: center`, which centres it on the knob next
   to it.
7. A single switch in a cell of a knob row has the Nano size, an 18 pixel box with a 13 pixel check, centred on the
   knob like the drop-down. Wrap the checkbox in a `div` named after it (here `swap`), give it `rows: [0.625, 2]`,
   so its title stays above the box, and style it:
   ```sass
   > div.swap [data-class="checkbox"]
     align-self: center

     > label
       width: 18px
       height: 18px
       min-width: 0
       font-size: 13px
   ```
   A row of switches below the knobs keeps `rows: [0.625]`, like Stereo Tool and Ping Pong.
8. Controls that make no sense in the current state are disabled, not hidden.
9. Every control keeps the default cursor. No custom cursors, hover effects or transitions.

## Displays

1. A display fills the width of the device and its edges line up with the controls above or below it. It never keeps
   a fixed aspect ratio that leaves empty space at the sides or at the bottom.
2. Natural proportions: piano keys about 1 to 4, never stretched.
3. A display sitting directly on the device needs no outline. Round its corners by 2 pixels.
4. Draw with the theme: `theme.display(opacity)` for strokes, `theme.displayFill()` for dots and marks,
   `theme.grid(opacity)` for the grid, `theme.color(name)` for the device colours (see [Formats](./18-formats.md)
   for the names). No colours of your own.
5. Text in a canvas is sized in CSS pixels, `theme.font(9)` like the 9 pixel labels of the controls. When labels get
   too dense, draw fewer of them instead of smaller ones.
6. A meter colours by position: green, yellow and red over the full height of its track, revealed up to the level.
   Never recolour the whole bar when a threshold is crossed.

## Text and colour

1. Titles are 9 pixels, cream, capitalised, never italic. The controls draw them, keep their style.
2. Group colours follow the rising hue in reading order: orange, yellow, green, blue, purple, cream last. Neighbours
   never share a colour. No red for a group, it is far heavier than the others.
3. Take every colour from the theme or a colour name. No hex values in your styles.

## An example

Tremolo has a depth, a rate of five note lengths and a shape that morphs a sine into a square. It follows Tidal: the
wave is drawn across the top two rows, the three knobs fill the row below. Rate is a knob, because note lengths have
an order:

```
┌──────────────────┐
│      ∿∿∿∿∿       │
└──────────────────┘
Depth  Rate  Shape
```

```json
"11": {
  "type": "float32", "name": "rate", "value": 1,
  "constraints": {"min": 0, "max": 4, "scaling": "linear"}, "unit": "",
  "parameter": {"name": "Rate", "labels": ["1/2", "1/4", "1/8", "1/16", "1/32"]}
}
```

```tsx
export default (context: PluginEditorContext): HTMLElement => {
    const {lifecycle, parameters, theme} = context
    const factory = DefaultFactory.of(context)
    const [depth, rate, shape] = ["depth", "rate", "shape"].map(name => parameters.number(name))
    const display = factory.canvas(({context: graphics, width, height}) => {
        const gain = (phase: number) => {
            const sine = Math.sin(TAU * phase)
            const wave = sine + (Math.sign(sine) - sine) * shape.getControlledValue()
            return 1.0 - depth.getControlledValue() * (0.5 - 0.5 * wave)
        }
        graphics.beginPath()
        for (let x = 0; x <= width; x++) {graphics.lineTo(x, 2 + (height - 4) * (1.0 - gain(x / width)))}
        graphics.strokeStyle = theme.display(0.75)
        graphics.lineWidth = 2.0
        graphics.stroke()
    })
    lifecycle.ownAll(depth.subscribe(display.update), shape.subscribe(display.update))
    return (
        <div className={className}>
            <div className="display">{display.element}</div>
            {factory.knob(depth)}
            {factory.knob(rate)}
            {factory.knob(shape)}
        </div>
    )
}
```

```sass
component
  display: grid
  grid-template: repeat(3, 56px) / repeat(3, 56px)
  row-gap: 4px
  align-items: start

  > div.display
    grid-column: 1 / -1
    grid-row: 1 / 3
    height: 100%

    > canvas
      display: block
      width: 100%
      height: 100%
      border-radius: 2px
```

Ping Pong is a tempo synced delay with feedback, mix, a note length and a switch. The three knobs fill the first row,
Time among them, because note lengths have an order. The switch takes the row below, and the two rows spread over
the height:

```
Feedback  Mix  Time
     Ping Pong
         ✓
```

```tsx
export default (context: PluginEditorContext): HTMLElement => {
    const {parameters} = context
    const factory = DefaultFactory.of(context)
    return (
        <div className={className}>
            {factory.knob(parameters.number("feedback"))}
            {factory.knob(parameters.number("mix"))}
            {factory.knob(parameters.number("time"))}
            <div className="switches">
                {factory.checkbox(parameters.boolean("width"), {icon: "Checkbox"},
                    {framed: false, color: "cream", title: "Ping Pong", rows: [0.625]})}
            </div>
        </div>
    )
}
```

```sass
component
  display: grid
  grid-template: repeat(2, 56px) / repeat(3, 56px)
  height: 100%
  align-content: space-evenly
  align-items: start

  > div.switches
    grid-column: 1 / -1
    display: grid
    align-content: start
    padding: 8px 12px
```

## Before you publish

1. Put the device next to the stock device that does the same job and compare: the layout, the kind of controls,
   title sizes, colours, spacing.
2. Check every state: each choice selected, the switch on and off, the display idle and busy. Nothing moves.
3. Look for empty space. A blank cell between controls means the grid has the wrong number of columns. A gap at the
   bottom means the rows are not spread over the height.
