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

## Controls

| Value | Control | Like |
|---|---|---|
| a continuous parameter | `factory.knob(parameter)`, titled with the parameter's name | Reverb |
| a few named choices | `factory.radioGroup(target, choices, {framed: false})` in `factory.column(title, ...)` | Tuner |
| many named choices | `factory.parameterDropDown(parameter, names)` | Chord Keys |
| a switch | `factory.checkbox(parameter, {icon: "Checkbox"}, {framed: false, color: "cream", title, rows: [0.625]})` | Stereo Tool |
| a parameter heavy device | `factory.parameterLabel(parameter)` under a 9 pixel title, in rows | Delay, Gate |

1. A radio group of text choices has no frame. The active choice is coloured, the others stay plain text. Give its
   labels `font-size: 10px`, like the oversampling choice of Fold.
2. An unchecked switch without a frame shows its tick at 0.3 opacity, so it reads as off and still shows where to
   click. The checkbox does that by itself, do not restyle it.
3. A value with a few named choices is picked from a radio group or a menu. It is not a knob.
4. Controls that make no sense in the current state are disabled, not hidden.
5. Every control keeps the default cursor. No custom cursors, hover effects or transitions.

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

## Before you publish

1. Put the device next to a stock device of the same kind and compare: title sizes, colours, spacing.
2. Check every state: each choice selected, the switch on and off, the display idle and busy. Nothing moves.
3. Look for empty space. A blank cell or a gap at the bottom means the grid has the wrong number of columns or rows.
