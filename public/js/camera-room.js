// Camera setup's room zones: the bed and doors drawn over the mirrored picture, found by the local models, fixed by hand.
import { api } from './app-window.js';
import { grabFrame } from './camera-access.js';
import { MIN_LIGHT } from './camera-readings.js';
import { adjustBox, BED_SAMPLES, mirrorBox, smoothBed, withDetectedBed, withDoors } from './logic/room.js';
import { hipsInBed } from './logic/routine.js';

// A press that moves less than this is a tap, which picks the washroom door.
const TAP_PX = 5;
// The model enlarges any picture under about this many pixels before it looks, and its boxes would then be in the
// enlarged picture's pixels, so a smaller frame is enlarged here instead.
const MODEL_MIN_PIXELS = 1036 * 784;
// The server gives a cold model eight minutes; the page waits a little longer so it hears the server's answer.
const DOORS_WAIT_MS = 9 * 60_000;
const MAX_DOORS = 8;
// Where a box they add starts, ready to be dragged into place.
const NEW_BED = { x: 0.3, y: 0.55, w: 0.4, h: 0.3 };
const NEW_DOOR = { x: 0.45, y: 0.15, w: 0.1, h: 0.45 };

const $ = (id) => document.getElementById(id);

export function createRoomZones(video) {
  const layer = $('zone-layer');
  let room = null;
  let live = false;
  let lit = false;
  let bedSeen = null;
  let bedChecked = false;
  let doorsTried = false;
  let finding = false;
  let problem = '';
  let drag = null;
  let dragged = false;

  // The server's copy carries the time stamp; a newer local change is never overwritten by an older answer.
  async function saveRoom(next) {
    room = next;
    render();
    try {
      const { ok, data } = await api('PUT', '/api/room', next);
      if (!ok) throw new Error(data.error);
      if (room === next) room = data;
    } catch {
      problem = "Couldn't save the map";
    }
    render();
  }

  // Not through api(): a request kept alive past the page is capped at 64 KB, far below one frame.
  async function findDoors() {
    finding = true;
    problem = '';
    render();
    const width = Math.max(video.videoWidth, Math.ceil(Math.sqrt((MODEL_MIN_PIXELS * video.videoWidth) / video.videoHeight)));
    try {
      const response = await fetch('/api/room/doors', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(grabFrame(video, width)), signal: AbortSignal.timeout(DOORS_WAIT_MS) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      finding = false;
      await saveRoom(withDoors(room, data.doors));
    } catch (error) {
      problem = error.name === 'TimeoutError' ? "The local AI didn't answer" : error instanceof TypeError ? 'App closed' : error.message;
    } finally {
      finding = false;
      render();
    }
  }

  function place(el, shown) {
    Object.assign(el.style, { left: `${shown.x * 100}%`, top: `${shown.y * 100}%`, width: `${shown.w * 100}%`, height: `${shown.h * 100}%` });
  }

  // Dragging works on the mirrored picture they see; the box is mirrored back before it is saved.
  function startDrag(event, el, box, apply) {
    if (event.button !== 0) return;
    drag = { el, apply, start: mirrorBox(box), shown: null, x: event.clientX, y: event.clientY, rect: layer.getBoundingClientRect(), resize: event.target.classList.contains('grip') };
    dragged = false;
    el.setPointerCapture(event.pointerId);
    el.classList.add('held');
  }

  function moveDrag(event) {
    if (!drag) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.shown && Math.hypot(dx, dy) < TAP_PX) return;
    drag.shown = adjustBox(drag.start, dx / drag.rect.width, dy / drag.rect.height, drag.resize);
    place(drag.el, drag.shown);
  }

  function endDrag() {
    if (!drag) return;
    const { shown, apply } = drag;
    drag = null;
    dragged = Boolean(shown);
    if (shown) apply(mirrorBox(shown));
    else render();
  }

  function zoneBox(box, label, kind, apply, choose) {
    const el = document.createElement(choose ? 'button' : 'div');
    el.className = `zbox ${kind}`;
    el.innerHTML = `<span class="ztag">${label}</span><span class="grip"></span>`;
    place(el, mirrorBox(box));
    el.addEventListener('pointerdown', (event) => startDrag(event, el, box, apply));
    el.addEventListener('pointermove', moveDrag);
    el.addEventListener('pointerup', endDrag);
    el.addEventListener('pointercancel', endDrag);
    if (choose) {
      el.type = 'button';
      el.setAttribute('aria-label', kind === 'wc' ? 'Washroom door' : 'Make this the washroom door');
      el.addEventListener('click', () => (dragged ? (dragged = false) : choose()));
    }
    return el;
  }

  function setZone(id, text, kind = '') {
    const state = $(id).querySelector('.st');
    state.textContent = text;
    state.className = `st ${kind}`;
  }

  // The status line names the one thing that matters most right now.
  function zoneState() {
    if (!room) return [problem || 'Loading the map…', problem ? 'err' : ''];
    if (finding) return ['Finding doors…', 'warn busy'];
    if (problem) return [problem, 'err'];
    if (room.moved) return ['Camera moved', 'warn'];
    if (live && !lit) return ['Needs light', 'warn'];
    return room.bed && room.washroom !== null ? ['Mapped', 'ok'] : ['Not mapped yet', ''];
  }

  // Doors from before a camera move are stale, so they stay hidden until they are found again.
  function render() {
    const [text, kind] = zoneState();
    $('zone-state').firstElementChild.textContent = text;
    $('zone-state').className = `zstate ${kind}`;
    $('find-doors').disabled = !room || !live || finding;
    layer.hidden = !room || !live;
    const doors = room?.moved ? null : room?.doors;
    $('add-bed').hidden = !room || !live || Boolean(room.bed);
    $('add-door').hidden = !room || !live || room.moved || finding || (doors?.length ?? 0) >= MAX_DOORS;
    if (!room) return;
    setZone('z-bed', room.bed ? (room.source === 'manual' ? 'Placed by hand' : 'Found') : 'Not found yet', room.bed ? 'ok' : '');
    if (finding) setZone('z-doors', 'Looking…', 'warn');
    else if (room.moved) setZone('z-doors', 'To find again', 'warn');
    else setZone('z-doors', doors ? (doors.length ? `${doors.length} found` : 'None found') : 'Not looked yet', doors?.length ? 'ok' : '');
    if (room.washroom !== null && doors) setZone('z-washroom', 'Set', 'ok');
    else setZone('z-washroom', doors?.length ? 'Tap it in the picture' : 'Find doors first', doors?.length ? 'now' : '');
    if (drag) return;
    const asking = room.washroom === null;
    const manual = (change) => saveRoom({ ...room, ...change, source: 'manual' });
    layer.replaceChildren(
      ...(room.bed ? [zoneBox(room.bed, 'Bed', 'bed', (bed) => manual({ bed }))] : []),
      ...(doors ?? []).map((door, i) => {
        const kind = i === room.washroom ? 'wc' : asking ? 'ask' : 'door';
        const label = { wc: 'Washroom', ask: 'Washroom?', door: 'Door' }[kind];
        return zoneBox(door, label, kind, (box) => manual({ doors: room.doors.map((d, j) => (j === i ? box : d)) }), () => saveRoom({ ...room, washroom: i }));
      }),
    );
  }

  $('find-doors').addEventListener('click', findDoors);
  // When the models found nothing, they can place a box themselves and drag it where it belongs.
  $('add-bed').addEventListener('click', () => saveRoom({ ...room, bed: NEW_BED, source: 'manual' }));
  $('add-door').addEventListener('click', () => saveRoom({ ...room, doors: [...(room.doors ?? []), NEW_DOOR], source: 'manual' }));

  return {
    async load() {
      try {
        const { ok, data } = await api('GET', '/api/room');
        if (ok) room = data;
        else problem = "Couldn't read the map";
      } catch {
        problem = 'App closed';
      }
      render();
    },
    setLive(on) {
      live = on;
      if (on) layer.style.setProperty('--ar', video.videoWidth / video.videoHeight);
      render();
    },
    setLight(light) {
      const enough = light >= MIN_LIGHT;
      if (enough === lit) return;
      lit = enough;
      render();
    },
    // While the light is on, the bed is found again on every visit (never while someone sits or lies on it, which changes
    // its box), and the doors the first time and after a camera move. The doors wait for the bed, since the bed is what
    // tells whether the camera moved.
    see(objects, poses) {
      if (!room || !lit) return;
      if (!bedChecked && !(room.bed && poses.some((pose) => hipsInBed(pose, room.bed)))) {
        bedSeen = smoothBed(bedSeen, objects);
        if (bedSeen.samples >= BED_SAMPLES) {
          bedChecked = true;
          const next = withDetectedBed(room, bedSeen.box);
          if (next !== room) saveRoom(next);
        }
      }
      if (bedChecked && !doorsTried && (room.doors === null || room.moved)) {
        doorsTried = true;
        findDoors();
      }
    },
  };
}
