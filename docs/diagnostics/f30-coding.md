# F30 328i M Sport (2013): settings worth changing

Web research from 2026-12-24. Nothing here has been changed or tested on the car. Machine copy: `data/diagnostics/f30-coding.json`. Reading the car: [f30.md](f30.md).

Names come from a [community guide](https://www.slideshare.net/slideshow/f30codingreferenceguidev17pdf/252684326), a [2012 F30 sheet](https://docs.google.com/spreadsheets/d/1G_C7954Z4094jLdbR0QjqXQYY6w6-rToothcTUPb5Fs/edit), a [2012 328i owner's list](https://f30.bimmerpost.com/forums/showthread.php?p=12038398) and [BimmerCode's F30 list](https://bimmercode.app/cars/f30). The guide and the sheet look copied from each other in places. Check each name against what the coding tool shows for this car.

## How to change them
- Use BimmerCode. Kaizen stays read-only: BMW's own body-module file lists a fault for an invalid coding signature, and no home-built tool is proven to write this module.
- Charger on, engine off, ignition on. Back up the module and export the backup off the phone. One change at a time, then switch the ignition off and on and test.
- Start with a body-module comfort setting, not the cluster.

## Settings
| Setting | Where | Change | Needs | Sources |
|---|---|---|---|---|
| Start-stop remembers your last choice. Only works if "off by default" is not set. Comes back on in Eco Pro | FEM_BODY 3023 | `TCM_MSA_MEMORY` = aktiv | Start-stop | guide, 2012 sheet, 2012 328i owner |
| Start-stop off at every start. Pick this or the one above | FEM_BODY 3023 | `TCM_MSA_DEFAULT_OFF` = aktiv | Start-stop | guide, 2012 sheet, 2012 328i owner |
| Hold the key's lock button to close windows and sunroof. Watch the windows while they close | FEM_BODY 3053 | `KOMFORTSCHLIESSUNG_FB` = aktiv | - | guide, 2012 sheet |
| Mirrors fold when you lock. Needs the row above for the key | FEM_BODY 3110 | `ASP_BEIKLAPPEN_BEI_KOMFORTSCHLIESSEN` = aktiv | Power-folding mirrors | guide, 2012 sheet, 2012 328i owner |
| Mirrors unfold when you unlock | FEM_BODY 3110 | `ASP_AUSKLAPPEN_NACH_KOMFORTSCHLIESSEN` = aktiv | Power-folding mirrors | guide, 2012 sheet |
| Shorter hold before the windows close. No test report. At 00 a quick press may close the windows | FEM_BODY 3053 | `KOMFORT_SCHLIESSEN` = 0A (1 s); stock 0F (1.5 s) | Comfort closing on | guide, 2013 thread |
| Doors unlock when the car is switched off | FEM_BODY 3040 | `CLM_UNLOCK_KL15OFF_AFTER_PIA_AUTO_LOCK` = aktiv | - | 2012 sheet, M2 sheet |
| Windows keep going up after a door opens | FEM_BODY and REM 3050 | `FH_TUERAUF_STOP_MAUT` = nicht_aktiv | - | guide, 2012 sheet |
| Climate remembers on or off | IHKA 3002 | `MEMORY_OFF` = aktiv | - | guide only |
| Climate remembers recirculation. Windows may fog | IHKA 3003 | `MEMORY_UMLUFT` = aktiv | - | guide only |
| Mirrors unfold at a lower speed | FEM_BODY 3110 | `ASP_GESCHWINDIGKEIT_AUTO_AUSKLAPPEN` = 14 (20 km/h); stock 28 | Power-folding mirrors | guide, 2012 sheet |
| Lock and unlock beep. Adds the iDrive checkbox | HU_CIC 3000 | `ACOUSTICAL_LOCK_CONFIRM` = aktiv | Factory alarm | guide, BimmerCode |
| More one-touch turn signal blinks. Not on BimmerCode's list | FEM_BODY 3060 | `BLINKZYKLEN_ANZAHL_TIPP` = blinks minus 1; stock 02 | - | guide only |
| Driver seat slides back to get in. Check the room behind the seat | SM2 3000 | `EINAUSSTIEGSHILFE` = Modus_FA_SLV | Power memory seats | guide, M2 sheet |
| Headlight washers less often | FEM_BODY 3080 | `WW_ANZAHL_WASCHBET_ZUR_SRA`; stock 10 washes | Headlight washers | guide, 2012 sheet |
| Digital speed in the trip computer. Not first: a 2013 5 Series lost its gauges coding this until an app update | KOMBI 3000 | `BC_DIGITAL_V` = aktiv | - | guide only |
| Power and torque gauges in iDrive. Factory with navigation Professional | HU_CIC 3000 | `EFF_DYN_SPORT_CID` = aktiv | CIC or NBT iDrive | guide only |
| Sport+ mode. Press the mode switch first, the car may already have it | ICM 3000 | `IcmKod_B_Sportlenkung` = verbaut, plus a cluster change | Mode switch | forum, seller blog |
| Sport automatic shifting. Harsh kick at full throttle in Sport | EGS 3000 | `Sportschalter and Sportschalter_alt` = aktiv | Automatic gearbox | forum, seller blog |
| Startup disclaimer off | HU_CIC or HU_NBT 3001 | `LEGAL_DISCLAIMER_TIME` = kein_ld | CIC or NBT iDrive | 2012 sheet, X5 sheet, 2012 328i owner |
| Camera and parking disclaimer off | HU_CIC or HU_NBT 3001 | `MACRO_CAM_LEGALDISCLAIMER` = kein_ld | Camera or sensors | guide, 2012 sheet, 2012 328i owner |
| Volume kept at startup | HU_CIC 3002 | `VOL_MAX_ON` = 32; stock 19 | CIC iDrive | guide only |
| Bluetooth music streaming. Try BimmerCode's own switch first | Vehicle order - | `6NH changed to 6NK, then recode Combox and head unit` | CIC with Combox | guide, CIC owner |
| M Performance logo in the cluster. One F30 owner saw no change | KOMBI 3000 | `BMW_LOGO` = mpm | - | guide |

## Leave alone
- **Side markers off:** Removes a US-market light.
- **Flashing brake lights:** Safety light; California rule not read.
- **Rear fog lamps:** US cars may lack the bulbs and wiring.
- **Start without the brake pedal:** Safety interlock; the guide lists it untested.
- **Seatbelt reminder:** Airbag module.
- **Video while driving:** California Vehicle Code 27602.
- **Launch control:** Parameter name disputed; high driveline stress.
- **Speed correction off:** Display stops matching cruise control.
- **Head-unit screen size values:** Wrong ones gave no picture or dead radio buttons.
- **Fog lights with high beam, tail lights with daytime lights, brighter angel eyes:** Exterior lighting; the law was not read.

## Not known yet
Which head unit the car has (basic radio, CIC or NBT), automatic or manual, and whether it has folding mirrors, comfort access, the factory alarm, headlight washers and memory seats.
