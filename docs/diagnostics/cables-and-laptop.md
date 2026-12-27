# Cables and laptop: which cable for which car

Set up on a Windows laptop on 2026-12-24. **Tried on a car once: the E90, 2026-12-27, with the generic switch cable** (see "First session on a car" below). The laptop steps were done and read back; everything else about how a car answers is still web research.

## Which cable each car needs

| Car | Socket | Cable | Pins 7 and 8 | Status |
|---|---|---|---|---|
| E36 M3 (1997) | Dash 16-pin: engine computer only. Under-hood 20-pin: everything else | K+DCAN cable, plus a 20-pin adapter for the under-hood socket | Joined | Untested |
| E46 330Ci (2001) | Dash 16-pin | K+DCAN cable in K-line mode | Joined | Untested |
| E90 328i (2011) | Dash 16-pin | K+DCAN cable in D-CAN mode | Apart | **Tried on the car 2026-12-27:** generic switch cable read identity and fault codes from all 9 modules asked. BimmerGeeks cable not proven yet |
| F30 328i (2013) | Dash 16-pin | ENET cable. A K+DCAN cable is worth one read-only try | Apart | Untested, and the K+DCAN try is unproven |

Per-car detail: [E36](e36.md), [E46](e46.md), [F30](f30.md).

## Button and switch positions
A K+DCAN cable's button or switch joins or separates pins 7 and 8 in the plug. Older cars need them joined, newer ones apart. It goes by chassis, not year.

| Cable | E36, E46 | E90, F30 |
|---|---|---|
| BimmerGeeks cable with a button (older Pro type) | Button in | Button out |
| Generic cable with a slide switch | The side where a meter beeps between pins 7 and 8 | The other side. Tried on the E90 2026-12-27: the side it was already on worked, so it stays there for the E90 (mark it) |

- BimmerGeeks positions are from their [support page](https://www.bimmergeeks.net/support). The E36 position is an inference from the E46.
- A cable with the button needs no separate double K-line adapter. That adapter is for cables with no button or switch.
- Generic cables are not labelled the same way, and sellers describe the sides both ways. Meter it with the cable unplugged at both ends, or try both sides on the car. Flipping it does no harm.
- On the E36 and E46, if only the engine computer answers, pins 7 and 8 are not joined.

## Laptop setup
1. Plug the cable in and find it in Device Manager under Ports. Note its COM number. Each cable keeps its own number.
2. Port Settings, Advanced: set the Latency Timer to 1 ms, then replug the cable. If answers from a car come back cut short, try 2 ms.
3. Set the same COM number in whatever program talks to the car. Only one program can hold the port at a time.

Both cables here use an FTDI chip and both are set to 1 ms.

## Driver pitfall: old FTDI driver and Memory Integrity
A logging program's installer put an old FTDI driver (2.08.30) on the laptop. Windows Memory Integrity blocks that driver ("a security setting is preventing this driver from loading"), so the cable stopped working.

The fix that worked:
1. Unplug the cable. Uninstall the old "FTDI CDM Driver Package" entries in Installed apps.
2. Restart the laptop.
3. Install the current FTDI driver (2.12.36.20 here), from Windows Update's optional driver updates or from [FTDI's own driver page](https://ftdichip.com/drivers/vcp-drivers/) through Device Manager, Update driver, Browse my computer.
4. Set the latency back to 1 ms. A driver change resets it.

Leave Memory Integrity on. Do not let a tool's installer replace the FTDI driver.

## Software
- [ByteLogger](https://www.renovelo.com/?p=858): logs the E46 (MS43) and E36 (MS41.1) engine computers. It does not list the E90's. Check its COM port setting every time; it did not keep the choice here.
- Jerrekt's Tuning, first called Kaizen (`tools/e46-kaizen`, on a branch of this repo, not merged yet): our own program. Its car link is read only. Its cable test and fault reader ran on the E90 on 2026-12-27; the rest has only run against a simulated car.

## Before going to the car
- Battery on a charger. Ignition on, engine off.
- Set the button or switch before plugging in. Cable into the car first, then USB.
- First session is reading only: identify the engine computer, read the faults, save them. No clearing or coding.
- The cable does not report battery voltage. Use a meter.

## First session on a car (E90, 2026-12-27)
What happened on the cable and laptop side, in order. All of it read only. Fault codes and what they mean are on the [E90 page](e90.md).

1. **BimmerGeeks cable, button out:** the port opened, the cable did not repeat the request and nothing answered. The test then never finished. That was an early version of our cable test with two faults of its own (below), so this run does not show the cable is bad. Not retried yet.
2. **Generic switch cable:** the cable sensed car power and the engine computer answered at once. The owner's other scan tools also work on this socket.
3. **Our program's faults, found and fixed the same hour** (the car answered correctly every time; the program misjudged it):
   - It judged the cable's repeat of the request before all of it had arrived.
   - Its wait for "sending finished" never returned on Windows.
   - Answers only reached the program when one of its own timers fired, so they looked about a second late or missing. This is how the serial library hands data back on Windows with the Node version on this laptop. The program now keeps a small 2 ms timer running while the port is open.
4. **Result:** identity read from the modules, then stored fault codes read from all 9 modules asked, in about 3 seconds, with no BMW data files.

Lessons for next time:
- Do not click inside the black test window while it runs. A click selects text and freezes the output. Esc releases it.
- A run that says "no answer" or "garbled" is not proof the car is silent. Read the raw bytes in the saved log first.
- If answers look late again after a Node or library update, check the timer fix first.
- The cable can report whether it senses car power; the test prints that line first. "No" means the plug, the socket's 12 V or the ignition.

## Proven and untested
| Item | Status |
|---|---|
| Both cables seen by Windows, current FTDI driver, 1 ms latency, port opens and closes | Done and read back, 2026-12-24 |
| Program's read delay on Windows (answers arriving about a second late) | Found and fixed 2026-12-27; confirmed by the next run on the car |
| Generic switch cable on the E90 (D-CAN) | **Tried on the car, 2026-12-27: works.** Identity and stored fault codes read from 9 modules, read only |
| BimmerGeeks cable on any car | Not proven. One E90 try on 2026-12-27 got no reply, with an early test version; cause open |
| Either cable on the E36, E46 or F30 | Untested |
| Button and switch positions | Researched. Only the generic cable's E90 side is tried |
| Which physical side of the generic cable's switch joins pins 7 and 8 | Not written down. The E90 side is "where it was on 2026-12-27"; the other side is then the E36 and E46 side (inference, not metered) |
| 20-pin adapter wiring for the E36 | Not metered yet |
| K+DCAN cable on the F30 | Unproven |
