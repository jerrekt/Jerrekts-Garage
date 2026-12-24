# BMW Kaizen log

One page for BJ's four BMWs (E46 330Ci, E90 328i, F30, E36 M3):

- **Logs**: reads an engine logger's CSV, flags faults (lean, rich, misfires, knock, idle hunting, sensor dropouts, overheating) and keeps numbered revisions with before/after comparisons and control charts.
- **Codes**: paste fault codes, get plain English, what to check first, and what changed since the last scan.
- **Car**: reads the car through the cable: who answers, stored faults in every module, live values, and the vehicle order. **Reading only.** It cannot clear, code or flash anything.

Limits are starting points, not BMW specs. The Car tab has been tested on a simulated car and a fake cable only. It has not talked to a real car yet (2026-12-24).

## Use it

- Logs and Codes: open `e46-kaizen.html` in a browser. Nothing leaves the computer.
- Car: on the laptop, double-click `Start Kaizen.cmd`. It installs the engine the first time, starts the bridge and opens the page connected. `"Start Kaizen.cmd" --sim` shows a made-up car instead.
- Before the first real read, copy `bridge/config.example.json` to `bridge/config.json` and set the cable's COM port and the folder with BMW's module files. Per-car settings are in [CAR-LINK.md](CAR-LINK.md).

## How the Car tab is built

```
page (Car tab)  ->  bridge/bridge.js  ->  EdiabasX engine  ->  K+DCAN cable  ->  car
                    127.0.0.1 only        runs BMW's module
                    read-only gate        files (.prg/.grp)
```

- `bridge/bridge.js`: small local web server. Serves the page and runs jobs for it. Only this laptop can reach it, every call needs a token that is only in the page it serves, and every job is written to `bridge/logs/`.
- `src/car.js`: the read-only gate (`jobClass`). A job runs only if it is one of a short list of named reads or a `STATUS_` job with no "change something" word in its name. Job arguments are refused. The same file reads fault results and the vehicle order.
- `bridge/engine.js`: runs jobs on [EdiabasX](https://github.com/emdzej/ediabasx) (open source, noncommercial licence, installed from npm, not copied here), or on a simulated car.
- `bridge/bmwfast.js`: the D-CAN framing EdiabasX 0.8.0 lacks, needed for the E90. Ported from [EdiabasLib](https://github.com/uholeschak/ediabaslib) (GPL-3.0).
- BMW's module files are BMW's. They stay on the laptop and are never put in this repo; the bridge is pointed at their folder.

## Change it

Edit files in `src/` or `bridge/`, then:

```
node src/test.js      # must end with ALL PASS
node bridge/test.js   # must end with BRIDGE ALL PASS
node src/build.js     # rebuilds e46-kaizen.html
```
