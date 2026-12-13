# Development status (2026-12-13)

## State
First code drop for checkpoint one. **Not working or tested yet.** JavaScript passes `node --check`;
no gameplay has been verified in a browser or headset.

## Written
- WebXR session, controllers, hands and gloves, height calibration, saved settings
- Opponent: rigged fighter, animations, ragdoll, stamina, AI profiles, hit detection
- Boxing and bare-knuckle matches, training drills, arenas, VR menus and HUD, audio
- Emulated Quest 3 test: `npm i && python3 tests/emulated_quest.py`

## Known issues
- The emulated test stops at its first check: the page reports "VR headset not detected".

## Next
1. Fix headset detection in the test, then run and fix the whole suite.
2. Unit tests, README, performance check.
3. Publish a play link.
