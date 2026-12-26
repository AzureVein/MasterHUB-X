# 3D-printed stand

A desk stand for the MasterHUB in two parts, without screws or hinges: a low base (126 × 150 × 20 mm) and a slim frame with two hooks. The base has four slots, so the hub can lean at 30°, 45°, 60° or 75°, horizontally or vertically.

**[Open the interactive project](https://claude.ai/artifact/7eT5PZXhYBLt4RprnjJpxB)** to turn the model around, put the hub on a desk and push it, watch the load tests and see how the parts are printed. The page is always the newest version of the design. A part of it is in Polish.

> [!IMPORTANT]
> The design has been checked only by calculation. It has not been printed yet or tried with a real hub. Print the fit test first.

## Files

| File | Contents |
|---|---|
| [1-fit-test.3mf](https://github.com/AzureVein/MasterHUB-X/raw/main/stand/1-fit-test.3mf) | Two small pieces for checking the fit, about 45 g |
| [2-frame.3mf](https://github.com/AzureVein/MasterHUB-X/raw/main/stand/2-frame.3mf) | The frame, about 111 g |
| [3-base.3mf](https://github.com/AzureVein/MasterHUB-X/raw/main/stand/3-base.3mf) | The base, about 198 g |
| [stand.step](https://github.com/AzureVein/MasterHUB-X/raw/main/stand/stand.step) | Both parts for changes in a CAD program |

## Printing

Layer 0.2 mm, nozzle 0.4 mm, PLA, no supports. The slicer may not take the walls and the infill from the file, so check them.

| | Frame | Base |
|---|---|---|
| Position | Flat on its back, hooks up | Bottom on the bed |
| Walls | 6 | 4 |
| Infill | 100% | 40% |

PLA becomes soft at about 55 °C. Keep the stand away from full sun, radiators and a hot car.

## Assembly

1. Print the fit test. The frame should slide into the slot by hand without play, and the hub with its modules should fit on the hook in front of its tip.
2. Stick four rubber feet of 10 mm into the round seats under the base. Without them the stand may slide.
3. Turn the base so that the number of the chosen angle is close to you and can be read.
4. Push the frame all the way in, with the hooks towards you, and put the hub on the hooks. If the USB-C socket meets a hook, turn the hub by 180°.

## Calculated limits

The force on the upper edge of the hub, at a right angle to it, at which the stand starts to tip back. 10 N is about the weight of 1 kg.

| Angle | Horizontal | Vertical |
|---|---|---|
| 30° | 14.6 N | 4.0 N |
| 45° | 12.0 N | 4.7 N |
| 60° | 6.0 N | 3.1 N |
| 75° | 7.0 N | 4.3 N |

The weakest case is a vertical hub at 60°. In the load tests of the PLA parts at room temperature, the frame pressed with 40 N keeps a margin of about 7 times and the hooks of about 6 times.
