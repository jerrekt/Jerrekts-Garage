# Kaizen: a home-made BMW log and diagnostics program

One page for four BMWs (E36 M3, E46 330Ci, E90 328i, F30 328i). It keeps a history of logs, changes and fault codes per car, and reads the car through a K+DCAN cable.

**Status (2026-12-24): read only, and never tried on a car.** Everything below was tested on made-up logs, a simulated car and a fake cable. Treat it as unproven until a real read is logged here.


> Update, 2026-12-24 evening: after this page was written the branch gained fixes to the D-CAN framing, a cable test that needs no BMW files, and a fallback engine, and the name shown in the program became "Jerrekt's Tuning". Folders and file names still say `e46-kaizen`. Still tested on simulations only, never on a car. Check the branch head for the current state.

## What it does
- **Logs:** reads an engine logger's CSV and flags lean, rich, misfires, knock, idle hunting, sensor dropouts, overheating and low voltage. Keeps numbered revisions (what changed, why, keep or revert), compares each with the one before, and draws control charts against the baseline.
- **Codes:** paste fault codes, get plain English, what to check first, and what changed since the last scan.
- **Car:** asks each module who it is, reads stored faults, shows live values (with a CSV for the Logs tab) and reads the vehicle order.

The name comes from the loop it is built around: log, find what is off, change one thing, log again, compare.

## Why build it
The owner wanted one program that translates codes into plain words and, later, offers simple settings, with every change kept in a per-car history. The usual tools stay in the picture: the first write on any module type is planned to go through BMW's own routine, not this program.

## Where the source is
Folder `tools/e46-kaizen` on two branches of this repo. **Neither is merged.**

| Branch | Holds |
|---|---|
| `claude/project-thread-2iqcee` | Log page, car profiles, Codes tab |
| `claude/project-thread-2llwpd` | All of the above plus the Car tab, the bridge, and `CAR-LINK.md` (settings and findings per car) |

## How it is built
```
page (Car tab) -> bridge (local, read-only gate) -> engine -> cable -> car
```
- The **bridge** is a small local web server. It serves the page and runs jobs for it, one at a time.
- The **engine** is [EdiabasX](https://github.com/emdzej/ediabasx), an open-source engine installed from npm (noncommercial licence). It is not copied into this repo.
- EdiabasX only frames the older K-line protocol. The bridge adds the D-CAN framing the E90 needs, ported from [EdiabasLib](https://github.com/uholeschak/ediabaslib) (GPL-3.0). EdiabasLib is also the fallback engine if the first one will not read a car.
- The engine needs the car maker's module description files. Those are not part of this repo and never will be.

## Run the tests
From `tools/e46-kaizen` on the second branch, with Node installed:

```
node src/test.js      # must end with ALL PASS
node bridge/test.js   # must end with BRIDGE ALL PASS
```

Neither needs a car, a cable or the engine. To see the Car tab with a made-up car: `node bridge/bridge.js --sim`, then open the address it prints. Everything shown there is labelled SIMULATED.

## Safety design
- **Read only.** A job runs only if it is one of a short list of named reads, or a status read with no "change something" word in its name. Clear, code, reset, actuator, self-test and flash jobs are refused by the bridge itself, whatever the page sends.
- **No job arguments.** Any request that carries arguments is refused.
- **Unknown job names are refused** before they reach the engine.
- **Local only.** The bridge listens on the local machine, needs a token that exists only in the page it serves, and checks where each request comes from.
- **Every job is logged**, refusals included.
- **No writes until reads are proven on a car.** The planned settings step (back up, check battery voltage, write, read back) is not started.
- **No engine computer flashing** from this program.

## Per car
Nothing in this table has been tried on a car.

| Car | Connection | State in the program |
|---|---|---|
| E90 328i (2011, N51) | K+DCAN cable in D-CAN mode, dash port | Module list set up. Reads work against a simulated car; the D-CAN framing works against a fake cable. |
| E46 330Ci (2001, MS43) | K+DCAN cable in K-line mode (pins 7 and 8 joined), dash port | Module list set up. Uses the engine's own K-line path, which its author reports testing on this engine computer type. Some older modules that use a different K-line protocol will not answer yet. |
| E36 M3 (1997, S52) | Dash port reaches the engine computer; other modules need the under-hood 20-pin socket and an adapter | Short module list only. The car has a replacement engine computer, so identify it first. See [e36.md](e36.md). |
| F30 328i (2013, N20) | Needs an ENET cable | Not set up. Its six-digit fault codes and four-cylinder limits are only partly handled. See [f30.md](f30.md). |

Per-car research: [e36.md](e36.md), [e46.md](e46.md), [f30.md](f30.md).

## Known limits
- Detection limits are starting points, not factory specs.
- "Check first" lines are suggestions.
- The engine reports a fixed 12.0 V for the cable's voltage, so real battery voltage has to come from a module read or a meter.
- Not proven on a Windows serial port or on any real car.
