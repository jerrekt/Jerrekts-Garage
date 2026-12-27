# Jerrekt's Garage

Maintenance site for my cars under Jerman Engineering. Pick a car, click a system, see what's been done and what's due.

Static HTML plus JSON per car in `data/`. No build step. Knowledge and decisions live in Mnemosyne (`projects/bmw-fleet.md`, `projects/bmw-fleet-notes.md`); this repo holds code and data only.

BMW diagnostics reference (cables, laptop, the home-made program, one page per car): [docs/diagnostics/README.md](docs/diagnostics/README.md). Research only until a page says it was tried on the car. The program itself, Jerrekt's Tuning, is in [tools/e46-kaizen](tools/e46-kaizen); `tools/file_scan.js` files one of its fault reads into this site.

Version: v0.1.0 (preview, not deployed)

## Preview and tests

No bot or server needed; `tools/` fakes the bot from `data/logs/` and `data/cars.json` (the due rows are sample data).

- Preview: `python3 tools/preview_server.py` then open http://127.0.0.1:8765/. Add `--signed-in` to see "Your garage" as the owner, `--port N` for another port.
- Screenshots (preview running): `node tools/shots.js --out /tmp/garage-shots` saves desktop (1280 px) and phone (400 px), as loaded and with the first car's fold-outs open.
- Checks: `bash tools/check.sh` runs the bot's pytest, then the page smoke test (`tools/smoke.js`) signed out and signed in on its own free port.

Needs Python 3, Node and Playwright with Chromium; the bot tests also need `bot/requirements.txt` and pytest.
