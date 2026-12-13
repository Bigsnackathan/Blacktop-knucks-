import { Game } from './Game.js';

const $ = id => document.getElementById(id);
const stage = $('stage'), button = $('enter'), status = $('status');
const game = new Game(stage);
window.game = game;   // handy for debugging from the headset's remote inspector

async function boot() {
  await game.load();
  const vr = await game.vr.supported();
  button.disabled = !vr;
  button.textContent = vr ? 'Enter VR' : 'VR headset not detected';
  status.textContent = vr ? 'Clear some floor space, then press Enter VR.' : 'Open this page in the Meta Quest browser to play. Here you can look around and use the menus with the mouse.';
}
boot().catch(err => { console.error(err); status.textContent = 'Could not load the game: ' + err.message; button.textContent = 'Error'; });

button.addEventListener('click', async () => {
  game.audio.start();
  try {
    await game.vr.enter(() => { document.body.classList.remove('playing'); game.firstPose = undefined; game.camera.position.set(0, 1.63, 0); game.camera.rotation.set(0, 0, 0); game.vr.rig.position.set(0, 0, 0); game.toMenu(); });
    document.body.classList.add('playing');
    game.firstPose = undefined; game.recalibrate(); game.calibrationRefresh = 0; game.calibrationNote = null;
    game.toMenu();
  } catch (err) { status.textContent = 'VR could not start: ' + err.message; }
});

// ---- flat-screen preview: drag to look, click menus, WASD to move, J / K to punch, Esc to pause ----
let drag = null;
const canvas = game.vr.renderer.domElement;
const pointer = e => ({ x: e.clientX / canvas.clientWidth * 2 - 1, y: -(e.clientY / canvas.clientHeight) * 2 + 1 });
canvas.addEventListener('pointerdown', e => { game.audio.start(); drag = { x: e.clientX, y: e.clientY, moved: 0 }; });
addEventListener('pointerup', e => {
  if (drag && drag.moved < 6 && game.ui?.panel.visible) {
    game.ui.ray.setFromCamera(pointer(e), game.camera);
    const hit = game.ui.ray.intersectObject(game.ui.panel.mesh, false)[0];
    const zone = hit && game.ui.panel.zoneAt(hit.uv);
    if (zone) game.ui.panel.press(zone);
  }
  drag = null;
});
addEventListener('pointermove', e => {
  if (game.vr.presenting || !drag) return;
  drag.moved += Math.abs(e.movementX) + Math.abs(e.movementY);
  game.camera.rotation.order = 'YXZ';
  game.camera.rotation.y -= e.movementX * 0.004;
  game.camera.rotation.x = Math.max(-1.2, Math.min(1.2, game.camera.rotation.x - e.movementY * 0.004));
});
addEventListener('keydown', e => {
  if (!game.ui || game.vr.presenting) return;
  const k = e.key.toLowerCase();
  if (k === 'j' && !game.desktopPunch.left) game.desktopPunch.left = 0.32;
  if (k === 'k' && !game.desktopPunch.right) game.desktopPunch.right = 0.32;
  if (k === 'escape') game.paused ? game.resume() : game.pause();
  const move = { w: [0, -1], s: [0, 1], a: [-1, 0], d: [1, 0] }[k];
  if (move) { game.vr.rig.position.x += move[0] * 0.08; game.vr.rig.position.z += move[1] * 0.08; }
});
