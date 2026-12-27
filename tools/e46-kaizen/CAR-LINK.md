# Car link: settings and findings for each car

What the Kaizen bridge needs to talk to each of BJ's BMWs, and what was learned while building it. Vault twin: `projects/bmw-diagnostics-notes.md` in Mnemosyne.

Labels: **read** = read in source code or docs (source given). **tested (fake cable)** = run here against a fake cable or simulated car. **guess** = not checked. Only the E90 cable probe has been tried on a car (2026-12-27); everything else has not.

## All cars

| Item | Finding | Label |
|---|---|---|
| Engine | EdiabasX 0.8.0 (npm `@emdzej/ediabasx-ediabas`), a TypeScript port of BMW's EDIABAS. Runs BMW's `.prg` / `.grp` module files. Licence: PolyForm Noncommercial. | read (its README) |
| What EdiabasX's author tested on real cars | E46 only (gearbox GS20, cluster KMB46, MS43 over DS2), FTDI K+DCAN cable and Tactrix OpenPort, on a Mac. No E9x, no Windows COM port claimed. | read (CHANGELOG, ncsx docs/STATUS.md) |
| Fallback engine | EdiabasLib (C#, GPL-3.0). Its README lists plain FTDI "INPA compatible" K+DCAN cables as supported for all protocols. `EdiabasTest.exe` runs jobs from the command line: `-p "COM4" -s "Ecu\d_motor.grp" -j "FS_LESEN" -o out.txt`. Needs .NET Framework 4.8.1. | read (EdiabasLib README, docs/EdiabasTest_parameters.md) |
| Group files | A `.grp` file asks the module who it is, then the engine loads the matching `.prg`. Both must be in the folder. | read + tested (fake cable) |
| No answer | The engine throws "Send and receive timed out"; it stays usable for the next module. | tested (fake cable) |
| Unknown job name | The engine has no "no such job" error and would run from the start of the file. The bridge checks the name against the file's job list first. | tested (fake cable) |
| Battery voltage | Not available from the cable (the engine returns a fixed 12.0 V). It has to come from a module's STATUS job; the job name differs per engine computer. | read (SerialInterface.ts, changelog) |
| FTDI latency | The engine cannot set the latency timer on Windows; it is set in Device Manager (the black cable is at 1 ms). EdiabasX's notes say 1 ms cut reads short on a Mac and advise 2 ms or more, so try 2 ms if answers come back cut off. | read (ftdiLatencyTimer.ts, changelog) |
| Fault read | Job `FS_LESEN`. Fields: `F_ORT_NR` (location number), `F_ORT_TEXT`, `F_HFK` (count), `F_VORHANDEN_TEXT` (present now or not), `F_ART{n}_TEXT`, `F_PCODE` / `F_PCODE_STRING` (standard code, when the module gives one). Freeze-frame values (`F_UW{n}_TEXT/_WERT/_EINH`) come from `FS_LESEN_DETAIL`, which takes the fault number as an argument and is locked out for now. | read (EdiabasLib BmwDeepObd/EdiabasThread.cs) |
| Debugging | Set `EDIABASX_VERBOSE=1` before starting to see every telegram; `KAIZEN_VERBOSE=1` shows when the bridge's D-CAN framing takes over. | read |

## E90 328i (2011, N51, D-CAN)

**First contact, 2026-12-27 (tried on the car):** with the black K+DCAN cable on COM4, 115200 baud, the engine computer (address 12) answered the probe's "who are you" with a complete, valid 35-byte telegram. That run heard nothing else because of a bug in our port code. A second run the same day got complete, valid answers from 12, 18, 40, 72 (footwell module), 00, 01 and 78; 29 said "wait" and 60 was not heard, because bytes only reached the program when one of its timers fired. Fixed in `bridge/port.js`. Third run, 11:32: `Read E90 faults.cmd` (request 18 02 FF FF, no BMW files) got the fault list from all 9 modules, 29 codes; code table in `docs/diagnostics/e90.md`. The file it saves as `.scan.json` goes into the garage with `node tools/file_scan.js`. The BimmerGeeks cable gave no echo and no answer in one earlier run on the buggy version, so that cable is still open.

Cable: the black K+DCAN cable, switch left where it was, dash port. Ignition on, engine off.

```json
{ "ecuPath": "C:/EDIABAS/Ecu", "interface": "kdcan", "options": { "port": "COM4", "baudRate": 115200, "probeAdapter": false } }
```

| Item | Finding | Label |
|---|---|---|
| EdiabasX alone cannot talk to this car | It only frames DS2. For the concepts E9x module files ask for (0x010F BMW-FAST, 0x0110 D-CAN) it sends the bytes with no checksum and gets no answer. | read + tested (fake cable) |
| Fix in the bridge | `bridge/bmwfast.js` adds the framing: 115200 baud 8N1, DTR on, sum checksum, echo removed, "answer coming" (7F xx 78) replies skipped. With EdiabasLib's D-CAN test module file and a fake cable, IDENT and FS_LESEN ran end to end. | tested (fake cable) |
| Cable probe | On connect the engine sends EdiabasLib custom-adapter telegrams at 115200 to see what cable it is. A plain cable just fails the probe and is used as is. Costs 1 to 4 s. How a plain cable on a CAN car reacts to those bytes is not documented. | read |
| Module file names | `D_MOTOR`, `D_CAS`, `D_KOMBI`, `D_DSC`, `D_SIM` (airbag), `D_KLIMA`, `D_KBM` (body module), `D_LM` or `FRM_87` (footwell / lights), `D_EKP` (fuel pump). | read (EdiabasLib E90 sample pages and DetectVehicleBmwBase.cs) |
| Module file names not found in any source | `D_RDC` (tire pressure module) and `D_EGS` for this car. The Car tab's "any other file" list covers it if the names differ. | guess |
| Vehicle order (FA) | Job `C_FA_LESEN`, result `FAHRZEUGAUFTRAG`, asked from `D_CAS`, then `D_LM`, then `D_KBM`. | read (DetectVehicleBmwBase.cs) |
| VIN | `D_CAS` job `STATUS_FAHRGESTELLNUMMER`, result `FGNUMMER`. | read (same file) |
| Shape of the vehicle order text | The page looks for options written as `$2VB`. Whether `C_FA_LESEN` returns that text form or packed bytes is not confirmed. | guess |
| If the first read gets no answer | 1. Check ignition and that no other program has COM4. 2. Start with `EDIABASX_VERBOSE=1` and send Claude the window text. 3. Switch to EdiabasLib's `EdiabasTest.exe`. | plan |

Added 2026-12-24 evening after a line-by-line review of the framing against EdiabasLib (fake cable only, still not tried on the car):

- `"probeAdapter": false` for this car: without it the engine sends two test telegrams meant for a special adapter before the first real request. EdiabasLib sends nothing at connect for a plain cable. Leave the probe on for the K-line cars.
- Open risk: a group file tries one connection type after another, but EdiabasX gives up at the first that gets no answer. If a file's first try is not D-CAN (0x110) or BMW-FAST (0x10f), that module cannot be reached through the group file. `node bridge/dryrun.js "C:/EDIABAS/Ecu"` shows the order with no cable.
- "No answer, and the cable did not repeat the request" means cable or ignition, not the module: the echo needs the car's 12 V.
- `Probe E90.cmd` tests cable and car with no BMW files: one fixed read-only request (`82 <address> F1 1A 80`) to the usual E90 addresses (12 engine, 18 gearbox, 29 stability control, 40 car access, 60 cluster, 72 footwell, 00 junction box, 01 airbag, 78 climate; usual addresses, not confirmed for this car).
- Fallback engine: `bridge/EDIABASLIB.md` (EdiabasLib's EdiabasTest.exe, one run per job).

### Tire warning off (no TPMS sensors fitted)

Not done. Nothing has been coded on this car. The plan and its risks are in the vault note. Order of work:

1. Kaizen (reading only): read every module, save the faults, read the vehicle order from CAS and the footwell module and check for option `2VB`.
2. Back up: with BMW's own coding tool, read and save the coding of CAS, footwell module, cluster and DSC, plus the vehicle order, before anything is changed.
3. BJ's OK, then the coding itself with BMW's own tool, battery on a charger: take `$2VB` out of the vehicle order, write it to CAS and the footwell module, default-code cluster and DSC, unplug the wheel-arch module.
4. Kaizen again: read every module and compare with step 1.

Kaizen does steps 1 and 4 today. It will not write until reads are proven on the car.

### Light warnings off, low beam voltage up (LED H7 bulbs)

Wanted, not done. Web research only (2026-12-26), nothing tried on the car. The vault note has the sources.

- Bulb warnings: footwell module, cold and warm checks for the low beam (`KALTUEBERWACHUNG_AL`, `WARMUEBERWACHUNG_AL`). This hides the warning; it does not fix a short.
- Voltage: `PWM_AL`, values not found. It may add little on LED bulbs that regulate their own current.
- First read `STATUS_LAMPEN_DEFEKTE` and `STATUS_LAMPEN_KURZSCHLUSS_COUNTER` (both allowed by the read-only gate). The footwell module can switch a lamp output off for good after repeated shorts.
- Goes last, in the same footwell module session as the tire job, because the tire job's default coding wipes hand edits.

## E46 330Ci (2001, MS43, K-line)

Cable: K-line mode (pins 7 and 8 bridged). From the E46 research thread (2026-12-25): the BimmerGeeks cable is on COM11 and has the mode button, so button in and no Double K-Line adapter needed. Use `"port": "COM11"` for that cable; the black cable is COM4 and has not been tried on the car.

```json
{ "ecuPath": "C:/EDIABAS/Ecu", "interface": "kdcan", "options": { "port": "COM4", "baudRate": 9600, "timeoutMs": 5000 } }
```

| Item | Finding | Label |
|---|---|---|
| Protocol | DS2. The engine takes baud, parity and DTR handling from the module file. This is the path EdiabasX's author tested (MS43). | read |
| If no answer | Try `"interface": "serial"`; set `EDIABASX_KLINE_DTR=0` if the cable dislikes DTR switching; raise `EDIABASX_TIMEOUT_STD_MIN_MS`. | read |
| Modules that will not work yet | Any whose file asks for concept 0x010C or 0x010D (BMW KWP2000 on K-line): neither EdiabasX nor the bridge frames those. | read |
| Module file names | Engine: `D_MOTOR` (also `D_0012`, `D_0010`, `D_0013`, `D_0014`). Address-style groups exist for the rest (`D_0080` cluster, `D_00D0` light module, `D_ZKE_GM` body, `D_ABSKWP`, `D_0044`, `D_0056`, `D_0057`, `D_005B`, `D_00B0` ...). | read (DetectVehicleBmwBase.cs) |
| Gearbox swap | BJ (2026-12-24): the manual swap was done by someone else and may only be missing the coding. P0600 could be leftover automatic gearbox coding; that is an inference from the E36 research thread, not checked. | reported / guess |
| Vehicle order / VIN | Order: `D_0080` or `D_00D0`, job `C_FA_LESEN`. VIN: `D_0080` `AIF_FG_NR_LESEN`, `D_0010` `AIF_LESEN`, `EWS3` `FGNR_LESEN`. A 2001 car is usually coded by ZCS, not a vehicle order. | read / last sentence is a guess |

From the E46 research thread (2026-12-25, web research only, not tried on the car; sources in project files `e46-kaizen/research/` and `data/diagnostics/e46.json`):

- Engine computer file `MS430DS0` has no `FS_LESEN_DETAIL`; freeze-frame values (`F_UW1` to `F_UW5`) come inside `FS_LESEN`. Fault history is `FS_SHADOW_LESEN`.
- `ECU_CONFIG`: `GE_VORHANDEN` / `EGS_VORHANDEN` = 1 means the engine computer still expects an automatic gearbox. Worth reading early on this manual-swapped car.
- Useful reads: `STATUS_MESSWERTEBLOCK` (28 values in one read, so poll that and not 28 jobs), `STATUS_SYSTEMCHECK_LAUFUNRUHE` (roughness and misfires per cylinder), `KW_GEBER_FEHLER_LESEN` (missed cam and crank pulses), `STATUS_UBATT` (battery voltage).
- Bridge today: the two `STATUS_` jobs above pass the read-only gate. `FS_SHADOW_LESEN`, `ECU_CONFIG` and `KW_GEBER_FEHLER_LESEN` are locked out until their names are seen in the real file's job list and they are added by name.
- Codes on an MS43 built before 09/2001: P0600 is BMW 217, no gearbox message (a swap leftover). P1135, P1152, P1138, P1156 are BMW 25, 55, 79, 61, all oxygen sensor heater low voltage; all four together points at one lost feed. Codes need to be keyed by engine computer and build date, not P-code alone.
- Soft top module is address 0x9C, file `D_009C`. A silent gearbox module (`D_0032`) is normal on this car.
- Never code the airbag or soft top module. No sourced healthy limits were found for idle air flow, cam angles, roughness or knock, so limits stay starting points.

## E36 M3 (1997, S52, MS41.1)

| Item | Finding | Label |
|---|---|---|
| Port | Round 20-pin plug under the hood, with an adapter. ABS and cluster may need an ADS interface. | from the earlier web research (vault note) |
| Protocol | DS2 era, so the same path as the E46 should apply. | guess |
| Engine computer | DS2, 9600 baud 8E1, address 0x12, module file `MS411DS1`. Reachable from the dash 16-pin socket with pins 7 and 8 joined; other modules need the under-hood 20-pin. Gearbox module is not fitted. BJ (2026-12-24): the car now has a replacement engine computer from Kassel Performance with the manual swap in its tune, so its MS41 version is unknown. Run IDENT first and only use `MS411DS1` if it reports MS41.1. BJ owns a 20-pin adapter (wiring not metered yet). | from the E36 research thread (vault `projects/e36-diagnosis-notes.md`, `data/diagnostics/e36.json`), not tested |

## F30 (2013, N20)

Not set up. Needs an ENET cable and the newer module files (`G_`-style groups such as `G_ZGW`, `G_CAS`, `G_FRM`; vehicle order through `STATUS_VCM_GET_FA` on `G_ZGW`). EdiabasX has an ENET interface; the bridge has no F30 profile yet. Source: EdiabasLib DetectVehicleBmwBase.cs (read).

Detail from the F30 research (2026-12-24, web research only, nothing tried on the car): vault `projects/f30-diagnosis-notes.md` and `data/diagnostics/f30.json`. Connection: one read-only D-CAN try with the BimmerGeeks cable is worth it but unproven; otherwise ENET (HSFZ on TCP 6801). EdiabasX's HSFZ part calls itself a placeholder, so this car likely needs EdiabasLib or a small client of our own.

Program gaps for this car, not built yet:
- The Codes tab only takes P/C/B/U codes; the F30 reports six-digit BMW codes such as 130E20.
- The "too hot" limit is 108 °C for every car; the N20 runs hotter by design, so limits need to be per car.
- Column matching for MHD-style logs picks the wrong ignition column, and there are no channels yet for boost, rail pressure, oil pressure, oil temperature, lambda or VANOS.
