# BMW diagnostics: start here

How to read faults, log data and change settings on the four cars, from one laptop. Written 2026-12-24.

**Nothing on these pages has been tried on a car yet.** No cable has talked to a car; nothing has been read, coded, cleared or flashed. Everything about how a car answers is web research with its sources linked on each page. A page says "tried on the car" with a date once that changes.

## Pages
| Subject | Page | Data |
|---|---|---|
| Cables, sockets, drivers, laptop setup | [cables-and-laptop.md](cables-and-laptop.md) | |
| The home-made program (read-only, unmerged) | [kaizen-program.md](kaizen-program.md) | |
| E36 M3 | [e36.md](e36.md) | [`e36.json`](../../data/diagnostics/e36.json) |
| E46 330Ci | [e46.md](e46.md) | [`e46.json`](../../data/diagnostics/e46.json) |
| E90 328i | [e90.md](e90.md) | [`e90.json`](../../data/diagnostics/e90.json) |
| F30 328i | [f30.md](f30.md) | [`f30.json`](../../data/diagnostics/f30.json) |
| F30 settings worth changing | [f30-coding.md](f30-coding.md) | [`f30-coding.json`](../../data/diagnostics/f30-coding.json) |

## The four cars at a glance
| | E36 M3 | E46 330Ci | E90 328i | F30 328i |
|---|---|---|---|---|
| Socket | Dash 16-pin (engine computer); under-hood 20-pin with an adapter (the rest) | Dash 16-pin | Dash 16-pin | Dash 16-pin |
| Cable | K+DCAN in K-line mode | K+DCAN in K-line mode | K+DCAN in D-CAN mode | ENET; K+DCAN likely reads it, unproven |
| Protocol | DS2, K-line | DS2, K-line | D-CAN | Ethernet (HSFZ) |
| Engine computer | Replacement unit, version unknown; read its identity first | MS43 expected, not read | MSV80 by research, not read | MEVD17.2 by research, not read |
| First job at the car | Meter the 20-pin adapter, then an identity read only | First scan: save everything, clear nothing | Read every module and the vehicle order, then the tire warning job | One read-only try; check recalls by VIN |

## Rules for these pages
- Each claim is one of: said by the owner, read off the laptop, or web research. Research keeps its source link.
- First visit to any car is read only: save everything, clear nothing. Battery charger on for anything longer than a quick read.
- No write to a car without a saved backup of that module and the owner's OK each time.
- This repo is public. It never holds a VIN, plate, address, network address, machine name, serial number, other people's names, or links to BMW software. BMW's own data files stay off this repo.

## Where the pages still disagree
- E46: whether the automatic gearbox computer is still in the car is not known.
- E46: the stored codes come from older screenshots; the first scan confirms whether they are this car's.
- Cable latency: both cables are set to 1 ms; the program's engine author advises 2 ms or more. Try 1 ms first, then 2.
