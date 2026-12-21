# Spectrogram fades at fractional browser zoom (#609)

**Status:** fixed on this branch.
**Type:** bug
**Scope:** small

## What is asked

The Spectrogram card in the Mixer's Analysis panel looks faded. The report came from Firefox on Arch Linux; the same project looked normal on a MacBook Pro. It turned out to depend on browser zoom: 100% was slightly faded, 90% looked normal and 80% showed the original faded image.

## Root cause

`SpectrogramCard.pushSpectroColumn` sizes its offscreen buffer with the fractional `painter.actualWidth`, but the canvas element truncates that to an integer width. The new 1px column is drawn at `width - 1` with the same fractional width, so at fractional scales its right part lies outside the bitmap and is clipped. The column keeps `1 - frac(width)` of its alpha; every column is drawn this way, so the whole spectrogram loses the same fraction of opacity while its hue stays correct. `round(cssWidth) * devicePixelRatio` determines the fraction, and integer values look normal. That is the non-monotonic zoom behaviour; the main/dev difference was only the scale.

## Fix

Draw the new column at the actual integer bitmap width:

```ts
ctx.fillRect(spectro.canvas.width - 1, y, 1, 1)
```

## Acceptance test

Reproduced on the dev build in Firefox 162 with WebRender and accelerated Canvas2D enabled (2x display), playing the Vapor Run demo:

| zoom | actualWidth | bitmap width | max spectrogram alpha before |
| --- | --- | --- | --- |
| 100% | 400 | 400 | 235 |
| 90% | 363.636 | 363 | 85 |
| 80% | 315.789 | 315 | 49 |
| 67% | 268 | 268 | 235 |

At 1x effective scale, 80% gives 47 instead of 235; 90% gives 210 because only 10% of the column is clipped. A minimal `fillRect(width - 1, ...)` canvas test gives the same clipped alpha values in Firefox and Chromium; drawing at the actual bitmap width keeps 235.
