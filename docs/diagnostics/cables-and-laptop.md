# Cables and laptop: which cable for which car

Set up on a Windows laptop on 2026-12-24. Nothing here has been tested on a car. The laptop steps were done and read back; everything about how a car answers is web research.

## Which cable each car needs

| Car | Socket | Cable | Pins 7 and 8 | Status |
|---|---|---|---|---|
| E36 M3 (1997) | Dash 16-pin: engine computer only. Under-hood 20-pin: everything else | K+DCAN cable, plus a 20-pin adapter for the under-hood socket | Joined | Untested |
| E46 330Ci (2001) | Dash 16-pin | K+DCAN cable in K-line mode | Joined | Untested |
| E90 328i (2011) | Dash 16-pin | K+DCAN cable in D-CAN mode | Apart | Untested |
| F30 328i (2013) | Dash 16-pin | ENET cable. A K+DCAN cable is worth one read-only try | Apart | Untested, and the K+DCAN try is unproven |

Per-car detail: [E36](e36.md), [E46](e46.md), [F30](f30.md).

## Button and switch positions
A K+DCAN cable's button or switch joins or separates pins 7 and 8 in the plug. Older cars need them joined, newer ones apart. It goes by chassis, not year.

| Cable | E36, E46 | E90, F30 |
|---|---|---|
| BimmerGeeks cable with a button (older Pro type) | Button in | Button out |
| Generic cable with a slide switch | The side where a meter beeps between pins 7 and 8 | The other side |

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
- Kaizen (`tools/e46-kaizen`, on a branch of this repo, not merged yet): our own program. Its car link is read only and has been tested against a simulated car only.

## Before going to the car
- Battery on a charger. Ignition on, engine off.
- Set the button or switch before plugging in. Cable into the car first, then USB.
- First session is reading only: identify the engine computer, read the faults, save them. No clearing or coding.
- The cable does not report battery voltage. Use a meter.

## Proven and untested
| Item | Status |
|---|---|
| Both cables seen by Windows, current FTDI driver, 1 ms latency, port opens and closes | Done and read back, 2026-12-24 |
| Any cable talking to any of the four cars | Untested |
| Button and switch positions | Researched, untested |
| Which side of the generic cable's switch joins pins 7 and 8 | Not known |
| 20-pin adapter wiring for the E36 | Not metered yet |
| K+DCAN cable on the F30 | Unproven |
