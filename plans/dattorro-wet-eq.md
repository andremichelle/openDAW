# Dattorro Reverb: wet low cut and high cut

## Problem

The stock Dattorro Reverb offers no native high-pass or low-pass control on its wet
signal. Shaping the tail therefore takes an external filter after the device, which
also filters the dry signal and adds another device to the chain. A wet tone control
is standard on reverbs: it decides how much low-end rumble and high-frequency air the
space keeps without touching the source.

## Design

Add two parameters to the existing device:

| Field | Name | Mapping | Default | Bypass |
| --- | --- | --- | --- | --- |
| `lowCut` (22) | Low Cut | 20 Hz to 2 kHz, exponential | 20 Hz | 20 Hz |
| `highCut` (23) | High Cut | 1 kHz to 20 kHz, exponential | 20 kHz | 20 kHz |

Both filters are 12 dB/oct Butterworth high-pass and low-pass sections on the wet path
only. The dry path stays sample-for-sample unchanged. Their open ends are exact
bypasses, so a project that never moves either control renders as before.

The filters run after the plate and before the existing wet/dry mix. They use the
kit's zero-delay-feedback SVF, with smoothed cutoff changes and a fixed Butterworth
Q. The Dattorro DSP does not expose its wet signal separately, so the device
separates it from the mixed output with the current dry gain, filters it, and adds the
dry signal back. At both open ends the device leaves the DSP output untouched.

The editor remains one page. The six-column grid widens the display by one column:
Low Cut sits above High Cut in the fourth column, next to Wet and Dry, and the three
existing parameter groups keep their positions on the right.

## Acceptance

- `lowCut` and `highCut` appear in the schema, editor, parameter mapping and manual.
- Native tests cover the 12 dB/oct response, exact open-end bypass, supported sample
  rates, a full-range sweep and non-finite input values.
- An engine test renders the stock plugin and checks that Low Cut attenuates low wet
  energy, High Cut attenuates high wet energy, and neither changes a dry-only signal.
- `StockPluginParity` records the new fields for the stock device, and the stock
  plugin builds and type-checks with the rest of the device set.

![Dattorro Reverb with Low Cut and High Cut](dattorro-wet-eq.png)

The screenshot above is the built stock device after this change.
