# uFluidic Designer

Design a microfluidic chip in your browser and download the parts to 3D print.

**[Open the designer](https://jeffers97.github.io/microfluidic-chip-designer/)**. Nothing to install, and your design stays in your browser.

## What it makes

Pick a **serpentine channel** (one long winding path for mixing or reacting) or a **well plate**. You get four STL files that stack together:

| Part | What it is |
| --- | --- |
| Cover | Thin lid. For a channel, it has a hole over each port |
| Channel or well plate | The chip itself, open on top |
| Heater strips | One strip under each channel pass or column of wells, for any conductive filament |
| Heater body | The insulating plate that fills around the strips |

The two heater files share the same origin. Load them together in your slicer as one object with two materials.

As you change settings, it shows the channel length, how much liquid it holds, the flow speed, fill time, Reynolds number and the pressure you'd need. It also tells you when a design can't be made, such as channels wider than the chip or a floor that's too thin.

"Copy link" gives you a link that opens your exact design.

## Before you print

- Resin printers suit the channel plate. A 0.4 mm channel is about one line wide for a normal filament nozzle.
- Closed channels need a sealed cover. The designer doesn't choose a way to bond it.
- The heater is geometry only. It doesn't calculate temperature or current, so test yours at low voltage, watch it, and measure the heat before using it.
- Printers vary, so make a small test piece before a full chip.

## How it works

- `src/model.ts` has the settings, presets, checks and flow math
- `src/geometry.ts` cuts the parts with [Manifold](https://github.com/elalish/manifold), so every part is a closed solid
- `src/viewer.ts` draws them with Three.js

Pressure uses the exact series solution for smooth flow in a rectangular channel. The tests check it against the known answers for a square duct and for two flat plates. They also build hundreds of random settings and check that every design without a warning gives closed, one-piece plates.

```bash
npm install
npm run dev
npm test
```
