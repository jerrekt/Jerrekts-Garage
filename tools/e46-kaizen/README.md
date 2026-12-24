# BMW Kaizen log

One offline page that reads an engine logger's CSV, flags faults in engine logs (lean, rich, misfires, knock, idle hunting, sensor dropouts, overheating), and keeps numbered revisions with before/after comparisons and control charts.

- Open `e46-kaizen.html` in a browser and drop a CSV on it. Nothing leaves the computer.
- It does not talk to the car and does not write to the DME.
- Limits are starting points, not BMW specs. Tested on simulated logs only so far.

## Change it
Edit files in `src/`, then:

```
node src/test.js    # must end with ALL PASS
node src/build.js   # rebuilds e46-kaizen.html
```
