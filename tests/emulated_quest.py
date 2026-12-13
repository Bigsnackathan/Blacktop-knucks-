"""Runs the game in headless Chromium with Meta's Immersive Web Emulation Runtime posing as a Quest 3.
Usage: npm i && python3 tests/emulated_quest.py   (screenshots land in tests/shots/)"""
import subprocess, sys, time, pathlib, json
from playwright.sync_api import sync_playwright
root = pathlib.Path(__file__).resolve().parent.parent
server = subprocess.Popen([sys.executable, '-m', 'http.server', '8765'], cwd=root, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1)
errors, results = [], {}
SETUP = """
window.xr = new IWER.XRDevice(IWER.metaQuest3); xr.installRuntime();
xr.position.set(0, 1.65, 0);
xr.controllers.left.position.set(-0.18, 1.35, -0.3); xr.controllers.right.position.set(0.18, 1.35, -0.3);
"""
def check(name, ok, detail=''):
    results[name] = bool(ok); print(('PASS ' if ok else 'FAIL ') + name, detail)
try:
    with sync_playwright() as p:
        b = p.chromium.launch(args=['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        g = b.new_page(viewport={'width': 960, 'height': 720})
        g.add_init_script(path=str(root / 'node_modules/iwer/build/iwer.min.js'))
        g.add_init_script(SETUP)
        g.on('pageerror', lambda e: errors.append(str(e)))
        g.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
        g.goto('http://localhost:8765/')
        try: g.wait_for_function("document.getElementById('enter').textContent === 'Enter VR'", timeout=40000)
        except Exception: print(errors, g.inner_text('#overlay')); raise
        check('loads and detects a headset', True)
        g.click('#enter'); g.wait_for_function('game.vr.presenting', timeout=10000)
        check('enters an immersive session', True)
        g.wait_for_timeout(2500)
        shot = lambda n: g.screenshot(path=str(root / f'tests/shots/{n}.png'))
        js = g.evaluate
        # advance the simulation deterministically, independent of how slow software rendering is
        run = lambda secs, extra='': js(f"(() => {{ for (let i = 0; i < {int(secs*72)}; i++) {{ {extra}; game.step(1/72); }} }})()")
        shot('01_menu')
        check('controllers tracked', js("!!game.vr.hand('left') && !!game.vr.hand('right')"))
        check('hands follow controllers', js("game.hands[0].position.distanceTo(game.hands[1].position) > 0.2 && game.hands[0].position.y > 1.0"))
        press = lambda label: js(f"(() => {{ const z = game.ui.panel.zones.find(z => z.item && z.item.label === '{label}'); if (!z) return false; game.ui.panel.press(z); return true; }})()")
        # point at a button and pull the trigger (real input path)
        aimed = js("""(() => { const p = game.ui.panel, z = p.zones.find(z => z.item && z.item.label === 'Calibration');
          const m = p.mesh; m.updateMatrixWorld();
          const local = m.position.clone().set((z.x + z.w/2)/1024 - 0.5, 0.5 - (z.y + z.h/2)/p.canvas.height, 0);
          const world = m.localToWorld(local);
          const c = xr.controllers.right, o = world.clone().set(0.18, 1.35, -0.3);
          const q = game.camera.quaternion.clone().setFromUnitVectors(world.clone().set(0,0,-1), world.clone().sub(o).normalize());
          c.quaternion.set(q.x, q.y, q.z, q.w); return true; })()""")
        g.wait_for_timeout(600)
        js("xr.controllers.right.updateButtonValue('trigger', 1)"); g.wait_for_timeout(900)
        js("xr.controllers.right.updateButtonValue('trigger', 0)"); g.wait_for_timeout(300)
        check('ray + trigger presses a menu button', js("game.ui.screen === 'calibration'"), js('game.ui.screen'))
        js("xr.controllers.right.quaternion.set(0,0,0,1)")
        run(2); shot('02_calibration')
        eye = js('game.calibration.measuredEye'); check('height measured from floor', eye and abs(eye - 1.65) < 0.05, eye)
        press('Measure arms')
        js("xr.controllers.left.position.set(-0.78,1.42,0); xr.controllers.right.position.set(0.78,1.42,0)"); g.wait_for_timeout(300)
        run(4.2); arm = js("game.settings.get('calibration.armLength')"); check('arm length from T-pose', 0.6 < arm < 0.72, arm)
        js("xr.controllers.left.position.set(-0.18,1.35,-0.3); xr.controllers.right.position.set(0.18,1.35,-0.3)")
        js("game.settings.set('gameplay.difficulty','Hard')")
        check('settings persist', js("JSON.parse(localStorage.getItem('blacktop.settings')).gameplay.difficulty") == 'Hard')
        js("game.settings.set('gameplay.difficulty','Normal')")

        # training: punch the heavy bag with a real controller motion
        js("game.startTraining('bag')"); g.wait_for_timeout(800)
        def punch(hand, x, y, z0, z1, frames=10):
            js(f"xr.controllers.{hand}.position.set({x},{y},{z0})"); g.wait_for_timeout(250)
            for i in range(1, frames + 1):
                js(f"xr.controllers.{hand}.position.set({x},{y},{z0 + (z1 - z0) * i / frames})")
                g.evaluate("new Promise(r => game.vr.session.requestAnimationFrame(() => r()))")
        punch('right', 0.08, 1.25, -0.2, -0.85)
        g.wait_for_timeout(300)
        check('heavy bag registers a punch', js('game.training.bags[0].hits >= 1'), js('game.training.bags[0].hits'))
        shot('03_heavybag')
        for d in ['free','speed','accuracy','reaction','footwork','defense','dummy','spar']:
            js(f"game.startTraining('{d}')"); run(3); g.wait_for_timeout(200)
            check(f'drill runs: {d}', js('game.mode === "training"'))
            if d in ('free', 'dummy', 'accuracy', 'defense'): shot(f'04_{d}')
        # dummy knockdown and get-up through the physics
        js("game.startTraining('dummy')"); run(0.5)
        js("game.opponent.knockDown()"); run(1.2); shot('05_knockdown')
        low = js('game.opponent.world.head.y'); check('ragdoll falls to the floor', low < 0.7, low)
        run(8); check('gets up again', js("game.opponent.up && game.opponent.world.head.y > 1.3"), js("[game.opponent.machine.state, game.opponent.world.head.y]"))
        # matches
        for kind, name in [('boxing', 'Aggressive boxer'), ('bare', 'Experienced')]:
            js(f"game.startMatch('{kind}', '{name}')"); run(3.6); g.wait_for_timeout(300); shot(f'06_{kind}_start')
            check(f'{kind}: round starts', js("game.match.phase === 'fight'"), js('game.match.phase'))
            run(14); g.wait_for_timeout(300); shot(f'07_{kind}_fight')
            st = js("({thrown: game.match.stats.opponent.thrown, landed: game.match.stats.opponent.landed, blocks: game.match.stats.player.blocks, hp: game.player.condition, phase: game.match.phase})")
            check(f'{kind}: opponent attacks and connects', st['thrown'] > 0 and st['landed'] + st['blocks'] > 0, st)
        js("game.startMatch('boxing', 'Beginner')"); run(3.6)
        js("game.player.condition = 100; game.opponent.condition = 100")
        h0 = js('game.opponent.condition')
        for i in range(8):
            t = js("(() => { const h = game.opponent.world.head; const l = game.vr.rig.worldToLocal(h.clone()); return [l.x, l.y, l.z]; })()")
            punch('right' if i % 2 else 'left', t[0], t[1] - 0.04, t[2] + 0.55, t[2] - 0.05, 6)
        check('player punches damage the opponent', js('game.opponent.condition') < h0, [h0, js('game.opponent.condition'), js('game.match.stats.player')])
        js("game.pause()"); run(0.2); g.wait_for_timeout(300); shot('08_pause'); t0 = js('game.match.time'); run(1); check('pause freezes the clock', js('game.match.time') == t0)
        js("game.resume(); game.opponent.condition = 0; game.opponent.stayDown = true; game.opponent.knockDown()"); run(13); g.wait_for_timeout(400)
        check('knockout ends the match and shows results', js("game.match.phase === 'over' && game.ui.screen === 'results'"), js('[game.match.phase, game.ui.screen]'))
        shot('09_results')
        js("game.startMatch('boxing','Technical boxer')"); run(3.5); js("game.match.knockdown('player'); game.player.down = true"); run(2.5)
        js("xr.controllers.left.position.set(-0.3,1.95,-0.2); xr.controllers.right.position.set(0.3,1.95,-0.2)"); g.wait_for_timeout(300); run(1)
        check('raising both hands gets you up', js("!game.player.down && game.match.phase === 'fight'"), js('game.match.phase'))
        js("game.startMatch('boxing','Aggressive boxer')"); run(6); g.wait_for_timeout(500)
        results['render'] = js("({calls: game.vr.renderer.info.render.calls, triangles: game.vr.renderer.info.render.triangles})")
        print('render stats (both eyes):', results['render'])
        ms = js("(() => { const t = performance.now(); for (let i = 0; i < 500; i++) game.step(1/72); return (performance.now() - t) / 500; })()")
        print(f'simulation cost per frame on this machine: {ms:.2f} ms')
        b.close()
finally:
    server.terminate()
print('\nconsole/page errors:', errors[:10] or 'none')
failed = [k for k, v in results.items() if v is False]
print('failed:', failed or 'none')
sys.exit(1 if failed or errors else 0)
