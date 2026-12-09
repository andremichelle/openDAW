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

## What openDAW draws

openDAW draws the device's header (icon, name, power, presets, menu), the frame around it and the meter of its
output. The editor fills the controls area only.

1. No title, logo or version in the editor. The header shows the name.
2. No output meter. openDAW meters every device. Draw a meter only for a value openDAW does not show, like gain
   reduction.
3. No preset selector. The header has one.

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
| a few named choices | `factory.radioGroup(target, choices, {framed: false})` in `factory.column(title, ...)` | Tuner |
| many named choices | `factory.parameterDropDown(parameter, names)` in `factory.column(title, ...)` | Chord Keys |
| a switch | `factory.checkbox(parameter, {icon: "Checkbox"}, {framed: false, color: "cream", title, rows: [0.625]})` | Stereo Tool |
| a parameter heavy device | `factory.parameterLabel(parameter)` under a 9 pixel title, in rows | Delay, Gate |

1. A radio group of text choices has no frame. The active choice is coloured, the others stay plain text. Give its
   labels `font-size: 10px`, like the oversampling choice of Fold.
2. An unchecked switch without a frame shows its tick at 0.3 opacity, so it reads as off and still shows where to
   click. The checkbox does that by itself, do not restyle it.
3. A value with a few named choices is picked from a radio group or a menu. It is not a knob.
4. A radio group puts its choices in one row. It never wraps or stacks, so it needs the width of all its labels side
   by side. Two or three short names fit in a column of two cells (112 pixels). More choices, or longer names, go into
   `parameterDropDown`.
5. Two named alternatives (Sine and Square) are a radio group, of a `boolean` or `int32` field with `labels`, like Mono
   and Poly of Nano. A switch is for on and off only.
6. A drop-down has the size of the one in Chord Keys: its `button` gets `font-size: 12px`, so the frame is 18 pixels
   high with 9 pixel text, and `width: 100%` of its cell. Scale the whole button, never only its text. In a column the
   button stretches to the 32 pixel row of a knob, so give it `align-self: center`, which centres it on the knob next
   to it.
7. A single switch in a cell of a knob row has the Nano size, an 18 pixel box with a 13 pixel check, centred on the
   knob like the drop-down. Give its checkbox `rows: [0.625, 2]` and style it:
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

Ping Pong is a tempo synced delay with feedback, mix, a note length and a switch. Two columns, three rows, the same
size as the stock Reverb:

```
Feedback   Mix
   Time
1/4 1/8 1/16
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
            <div className="time">
                {factory.column("Time", factory.radioGroup(parameters.number("time"), [
                    {value: 0, label: "1/4"}, {value: 1, label: "1/8"}, {value: 2, label: "1/16"}
                ], {framed: false, className: "choices"}))}
            </div>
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
  grid-template: repeat(3, 56px) / repeat(2, 56px)
  row-gap: 4px
  align-items: start

  > div.time
    grid-column: 1 / -1

    .choices
      font-size: 10px

  > div.switches
    grid-column: 1 / -1
    display: grid
    align-content: start
    padding: 8px 12px
```

A smaller device needs fewer rows. Tremolo has a depth, a rate of five note lengths and a shape of two names. Depth
is a knob and Rate a drop-down, each in one cell of the first row. Shape is a radio group, so it takes the whole
second row. The two rows spread evenly over the height of the body:

```tsx
export default (context: PluginEditorContext): HTMLElement => {
    const factory = DefaultFactory.of(context)
    const {parameters} = context
    return (
        <div className={className}>
            <div className="depth">{factory.knob(parameters.number("depth"))}</div>
            <div className="rate">
                {factory.column("Rate", factory.parameterDropDown(parameters.number("rate"), ["1/2", "1/4", "1/8", "1/16", "1/32"]))}
            </div>
            <div className="shape">
                {factory.column("Shape", factory.radioGroup(parameters.number("shape"),
                    [{value: 0, label: "Sine"}, {value: 1, label: "Square"}], {framed: false, className: "choices"}))}
            </div>
        </div>
    )
}
```

```sass
component
  display: grid
  grid-template: repeat(2, 56px) / repeat(2, 56px)
  height: 100%
  align-content: space-evenly
  align-items: start

  > div.shape
    grid-column: 1 / -1

  .choices
    font-size: 10px

  > div.rate button
    align-self: center
    width: 100%
    font-size: 12px
```

## Before you publish

1. Put the device next to a stock device of the same kind and compare: title sizes, colours, spacing.
2. Check every state: each choice selected, the switch on and off, the display idle and busy. Nothing moves.
3. Look for empty space. A blank cell between controls means the grid has the wrong number of columns. A gap at the
   bottom means the rows are not spread over the height.
