# EdiabasLib fallback engine

A second way for the Kaizen bridge to talk to the car. Instead of the EdiabasX npm engine, the
bridge starts **EdiabasTest.exe** once per job and reads the text it writes. EdiabasTest is the
console tool of [EdiabasLib](https://github.com/uholeschak/ediabaslib), which is known to work
with plain FTDI K+DCAN cables.

Still read only: the bridge's job gate is unchanged, and this engine starts the tool with exactly
the one job name it was handed, with no job arguments. The only job it runs on its own is
`_JOBS`, which lists the job names in a module file.

**Status: nothing here has been run against the real tool or a car.** It was written on Linux
from the tool's source code (commit `bb11b118`, 2026-12-24). See "Verified and not verified".

## Setup on the Windows laptop

1. **Get EdiabasTest.** *Unverified:* I could not check the GitHub releases page from where this
   was written (access was blocked), so I do not know whether a ready-made download exists. The
   project's own packaging script (`EdiabasLib/CreateReleasePackage.bat`) puts an `EdiabasTest`
   folder with `EdiabasTest.exe`, all `*.dll` and `*.config` files into its release package, so
   look for an `EdiabasTest` folder inside the newest zip at
   https://github.com/uholeschak/ediabaslib/releases .
   If there is none, build it (*unverified, not tried*):
   - Project: `EdiabasLib/EdiabasTest/EdiabasTest.csproj` (in solution `EdiabasLib/EdiabasLib.sln`),
     target framework **net481**, configuration Release.
   - Easiest in Visual Studio with the ".NET desktop development" workload and the .NET Framework
     4.8.1 developer pack: open the solution, pick Release, build the EdiabasTest project.
   - Result: `EdiabasLib\EdiabasTest\bin\Release\net481\`.
2. **Keep the folder together.** Next to `EdiabasTest.exe` must sit every `.dll` from the same
   build (`EdiabasLib.dll`, `Mono.Options.dll` and the rest) and `EdiabasTest.exe.config`. Copy
   the whole folder, for example to `C:\Tools\EdiabasTest\`.
   - `EdiabasLib.config` is optional. The bridge passes the cable type, the COM port and the
     module file on the command line, so no settings file is needed. If one is there (or an
     `EDIABAS.INI`), the tool reads it too.
   - The tool may create a `Trace` folder next to itself.
3. **.NET runtime:** .NET Framework **4.8.1** (the tool is a net481 program). Included in
   Windows 11 22H2 and later; on older Windows install it from
   https://dotnet.microsoft.com/en-us/download/dotnet-framework/net481 .
4. **Try the tool by hand first**, ignition on, cable plugged in, INPA/ISTA/other tools closed
   (only one program can use the COM port):

   ```
   C:\Tools\EdiabasTest\EdiabasTest.exe --ifh=STD:OBD -p COM4 -s C:\EDIABAS\Ecu\d_motor.grp -j IDENT
   ```

   Expected: `API Version:`, `JOB: IDENT`, `Variant: <name>`, then `DATASET: 0`, `DATASET: 1`
   with `NAME: value` lines. Save what it prints; it is the first real check of this engine.
5. **Switch the bridge over** in `bridge/config.json`:

   ```json
   {
     "engine": "ediabaslib",
     "ediabasLib": { "exe": "C:/Tools/EdiabasTest/EdiabasTest.exe" },
     "ecuPath": "C:\\EDIABAS\\Ecu",
     "options": { "port": "COM4" },
     "timeoutMs": 20000
   }
   ```

   Remove `"engine"` (or set it to `"ediabasx"`) to go back. This needs the small wiring edit in
   `bridge.js` first; until that is applied the `"engine"` line does nothing.

Optional settings inside `"ediabasLib"`:
- `"timeoutMs"`: how long one run of the tool may take before it is stopped. Defaults to the
  top-level `timeoutMs`. One run covers starting the tool, opening the port, identifying the
  module and the job itself, so the bridge's usual 10 s may be too short. Start with 20000.
- `"variantCacheMs"`: how long an identified module variant is reused (default 600000 = 10 min,
  `0` = never reuse).

## How it works

- One job = one start of the tool:
  `EdiabasTest.exe --ifh=STD:OBD -p COM4 -s <ecuPath>\<file> -o <temp file> -j <JOB>`.
  Arguments go as a list, never through a shell. The temp file is deleted afterwards.
- The output file is Windows-1252 text, so German umlauts in fault texts come through.
- Asking a group file (`D_MOTOR`) makes the tool first ask the module who it is. The answer
  (for example `MSD80`) is remembered for 10 minutes and later jobs go straight to `MSD80.prg`,
  but only if that file is in the folder. Any failed job forgets it. **If you move the cable to
  another car, restart the bridge** (or wait 10 minutes) so an old car's variant is not reused.
- Errors the page sees: no answer from the module (`IFH-0009`, or the tool was stopped for
  taking too long) = "timeout"; tool missing = "setup"; module file missing = "nofile"; job not
  in the file (`SYS-0008`) = "nojob"; COM port trouble (`IFH-0002/0003/0018/0019`) = "port".
- Slower than EdiabasX: every job pays for starting the program and opening the port again.

## Known limits

- The tool's text does not say what kind each value is. Numbers and bytes are recognised by
  their look (`W: 700 0x02BC`, `R: 12.500000`, `9F F1 12 `); everything else is text. A text
  value that looks exactly like one of those forms would be misread. An empty byte value and an
  empty text look the same.
- Real numbers arrive rounded to 6 decimals.
- Values within a set arrive sorted by name, not in the module file's order.
- The job list has names only: no comments and no argument descriptions.
- Results have no units (the tool prints none).

## Verified and not verified

Verified here (Linux, no car, no cable, no exe):
- `node bridge/ediabaslib-test.js` passes: the reader against text built from the format in the
  tool's source, and the engine against a stand-in for the tool (arguments, error kinds, variant
  reuse, stopping a hung tool).
- `node src/test.js` and `node bridge/test.js` still pass.

Not verified (all from reading source, none of it run):
- That a release download contains EdiabasTest, and the build steps above.
- That the real output matches what the reader expects, line for line. Step 4 checks this.
- The exact error lines for a silent module, a wrong COM port and an unknown job.
- That `-p COM4` with `--ifh=STD:OBD` is all a plain FTDI K+DCAN cable needs on the E90 (D-CAN),
  with no `EdiabasLib.config`.
- That `-o` to a temp file works and the tool exits by itself after one job.
- How long one run takes, and so the right `timeoutMs`.
- That `_JOBS#ALL` lists the jobs (`ALL` is EdiabasLib's own addition to the standard `_JOBS`).
- That stopping the tool mid-job frees the COM port straight away.

## Licence

EdiabasLib and EdiabasTest are GPL-3.0. Kaizen runs EdiabasTest as a separate program and reads
its output; none of its code is copied into this repo. Do not commit the exe or its DLLs here.
