import { hhmm, KNEES } from './alarm-screen.js';
import { FIGURE, setPose } from './figures.js';
import { bodyBox, chestBox, followCrop, placeCrop } from './framing.js';

const STAGE_W = 1920;
const STAGE_H = 1080;
const VIEWS = {
  split: { W: 1138, H: 928, safe: { x: 60, y: 96, w: 840, h: 780 } },
  ring: { W: STAGE_W, H: STAGE_H, safe: { x: 380, y: 250, w: 1440, h: 600 } },
  thought: { W: STAGE_W, H: STAGE_H, safe: { x: 1200, y: 150, w: 660, h: 620 } },
};
// Kept clear of the safe rect's right edge so a long tag never runs off it.
const TAG_ROOM = 240;
const TAG_LIFT = 58;
const HOUR = 3_600_000;
const LABEL_GAP = 24;
// Share of the track the "Back in bed" label spans either side of its tick, with room for a time label.
const BACK_IN_BED_CLEARANCE = 0.09;
// The rig's torso is 34 units from shoulders to hips; overlays scale with their torso so they match their own size.
const RIG_TORSO = 34;
const RIG_HEIGHT = 124;
const LEFT_SHOULDER = 11;
const RIGHT_SHOULDER = 12;
const LEFT_HIP = 23;
const RIGHT_HIP = 24;
const BONES = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28]];
const JOINTS = [11, 12, 13, 14, 15, 16, 23, 24, 27, 28];
const NOSE = 0;
const SELFIE_REFERENCE = '/api/selfies/reference.jpg';

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const $ = (id) => document.getElementById(id);
const icon = (name) => `<svg class="i"><use href="#i-${name}"/></svg>`;

function swapIn(el, dy) {
  if (reducedMotion.matches) return;
  el.animate([{ transform: `translateY(${dy}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 380, easing: 'cubic-bezier(.2, .8, .2, 1)' });
}

// The screen is redrawn every frame, so the DOM is only written where something changed; new text can slide in.
function setText(el, text, dy) {
  if (el.textContent === text) return;
  el.textContent = text;
  if (dy && text) swapIn(el, dy);
}

function setClass(el, name) {
  if (el.className !== name) el.className = name;
}

function setHref(use, href) {
  if (use.getAttribute('href') !== href) use.setAttribute('href', href);
}

// Under reduced motion a fill steps in thirds instead of gliding.
const steps = (p) => (reducedMotion.matches ? Math.floor(p * 3) / 3 : p);

function fitStage(stage) {
  const scale = Math.min(innerWidth / STAGE_W, innerHeight / STAGE_H);
  stage.style.transform = `translate(${(innerWidth - STAGE_W * scale) / 2}px, ${(innerHeight - STAGE_H * scale) / 2}px) scale(${scale})`;
}

const STATUS = `<div class="si song">${icon('vol')}<span class="sn">Song</span><span class="sv"><b></b><svg class="i up"><use href="#i-up"/></svg></span></div>
  <div class="si lamp" hidden>${icon('lamp')}<span class="sn">Lamp</span><span class="sv">On</span></div>
  <div class="si camera">${icon('cam')}<span class="sn">Camera</span><span class="sv"><span class="cv"></span><small></small></span></div>`;

const skeleton = '<path class="bones"/><path class="head"/><path class="joints-edge"/><path class="joints"/><path class="knees"/>';

function cameraMarkup(clipId) {
  return `<div class="cam-in"><video muted playsinline></video><img class="sghost" alt="">
    <svg class="rings" aria-hidden="true"><circle/><circle/><circle/></svg><svg class="over" aria-hidden="true">
    <defs><clipPath id="${clipId}"><rect class="fill-clip" x="0" y="0" width="0" height="0"/></clipPath></defs>
    <g class="sk">${skeleton}</g><g class="fill" clip-path="url(#${clipId})">${skeleton}</g>
    <svg class="fig ghost" viewBox="0 0 120 140">${FIGURE}</svg></svg></div>
    <span class="ptag">${icon('person')}<span></span></span>
    <span class="kneetag">${icon('down')}Knees out of frame</span>
    <span class="plate empty">Out of frame · waiting</span>
    <span class="plate starting">Starting camera<span class="bar"><i></i></span></span>
    <div class="camoff"><div>${icon('camoff')}<b>Camera off</b><span></span></div></div>`;
}

const segment = (a, b) => `M${a.x.toFixed(1)} ${a.y.toFixed(1)}L${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
const dot = (p) => `M${p.x.toFixed(1)} ${p.y.toFixed(1)}h.01`;
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

function drawSkeleton(group, points) {
  const seen = (i) => points[i].visible;
  const paths = {
    bones: BONES.filter(([a, b]) => seen(a) && seen(b)).map(([a, b]) => segment(points[a], points[b])).join(''),
    head: seen(NOSE) ? dot(points[NOSE]) : '',
    joints: JOINTS.filter(seen).map((i) => dot(points[i])).join(''),
    knees: KNEES.filter(seen).map((i) => dot(points[i])).join(''),
  };
  paths['joints-edge'] = paths.joints + paths.knees;
  for (const [name, d] of Object.entries(paths)) group.querySelector(`.${name}`).setAttribute('d', d);
}

function createCamera(el, clipId) {
  el.innerHTML = cameraMarkup(clipId);
  const q = (selector) => el.querySelector(selector);
  const inner = q('.cam-in');
  const video = q('video');
  const over = q('.over');
  const ghost = q('.ghost');
  const tag = q('.ptag');
  const clip = q('.fill-clip');
  const selfieGhost = q('.sghost');
  const rings = q('.rings');
  let follow = null;
  let sensor = null;
  let ghostPose = null;
  let tagKey = '';
  let markKey = '';

  // The reference photo sits faint under the live picture, mirrored with it, and a ring as wide as the tolerance
  // marks where each of the nose and shoulders goes: on the mirrored picture a frame-space x lands at w − x·h.
  function drawSelfie(selfie) {
    const mark = selfie?.mark;
    selfieGhost.classList.toggle('on', Boolean(mark));
    rings.classList.toggle('on', Boolean(mark));
    rings.classList.toggle('held', Boolean(selfie?.holding));
    const key = JSON.stringify(mark ?? null);
    if (!mark || key === markKey) return;
    markKey = key;
    if (!selfieGhost.getAttribute('src')) selfieGhost.src = SELFIE_REFERENCE;
    [mark.nose, mark.leftShoulder, mark.rightShoulder].forEach((p, i) => {
      const ring = rings.children[i];
      ring.setAttribute('cx', (sensor.w - p.x * sensor.h).toFixed(1));
      ring.setAttribute('cy', (p.y * sensor.h).toFixed(1));
      ring.setAttribute('r', (selfie.reach * sensor.h).toFixed(1));
    });
  }

  return {
    video,
    async attach(stream) {
      video.srcObject = stream;
      await video.play();
      sensor = { w: video.videoWidth, h: video.videoHeight };
      video.style.width = `${sensor.w}px`;
      video.style.height = `${sensor.h}px`;
      selfieGhost.style.width = `${sensor.w}px`;
      selfieGhost.style.height = `${sensor.h}px`;
      for (const svg of [over, rings]) {
        svg.setAttribute('viewBox', `0 0 ${sensor.w} ${sensor.h}`);
        svg.setAttribute('width', sensor.w);
        svg.setAttribute('height', sensor.h);
      }
    },
    // Returns the framed box centre on screen, or null when there is no one to frame.
    render(cam, view, chest, nowMs) {
      el.classList.toggle('off', !cam.on);
      q('.starting').classList.toggle('on', cam.starting);
      q('.empty').classList.toggle('on', cam.empty);
      q('.kneetag').classList.toggle('on', cam.kneesOut);
      setText(q('.camoff span'), cam.offNote);
      if (!sensor) return null;
      drawSelfie(cam.selfie);
      const points = cam.on ? cam.points : null;
      const box = points && (chest ? chestBox(points, sensor) : bodyBox(points, sensor));
      follow = followCrop(follow, { view, sensor, box, nowMs, snap: reducedMotion.matches });
      const { tx, ty, z } = placeCrop(view, sensor, follow.crop);
      inner.style.transform = `translate(${tx}px, ${ty}px) scale(${z})`;
      over.classList.toggle('none', !box);
      if (!box) {
        tag.classList.remove('on');
        return null;
      }
      const torsoSeen = [LEFT_SHOULDER, RIGHT_SHOULDER, LEFT_HIP, RIGHT_HIP].every((i) => points[i].visible);
      const shoulders = mid(points[LEFT_SHOULDER], points[RIGHT_SHOULDER]);
      const hips = mid(points[LEFT_HIP], points[RIGHT_HIP]);
      const unit = torsoSeen ? Math.hypot(shoulders.x - hips.x, shoulders.y - hips.y) / RIG_TORSO : (box.y1 - box.y0) / RIG_HEIGHT;
      over.style.setProperty('--u', unit.toFixed(2));
      for (const group of over.querySelectorAll('.sk, .fill')) drawSkeleton(group, points);
      over.querySelectorAll('.knees').forEach((k) => k.classList.toggle('seen', KNEES.every((i) => points[i].visible)));
      const height = box.y1 - box.y0;
      clip.setAttribute('y', (box.y1 - steps(cam.hold) * height).toFixed(1));
      clip.setAttribute('width', sensor.w);
      clip.setAttribute('height', cam.hold > 0 ? sensor.h : 0);

      const ghostOn = Boolean(cam.ghost && torsoSeen);
      ghost.classList.toggle('on', ghostOn);
      if (ghostOn) {
        if (ghostPose !== cam.ghost) setPose(ghost, (ghostPose = cam.ghost));
        ghost.setAttribute('x', (hips.x - 60 * unit).toFixed(1));
        ghost.setAttribute('y', (hips.y - 80 * unit).toFixed(1));
        ghost.setAttribute('width', (120 * unit).toFixed(1));
        ghost.setAttribute('height', (140 * unit).toFixed(1));
      }

      tag.classList.toggle('on', Boolean(cam.tag));
      if (cam.tag) {
        const key = cam.tag.join('|');
        if (key !== tagKey) {
          tagKey = key;
          const [text, tone, name] = cam.tag;
          tag.className = `ptag on ${tone}`;
          tag.querySelector('use').setAttribute('href', `#i-${name}`);
          tag.querySelector('span').textContent = text;
        }
        const x = Math.min(Math.max(tx + box.x0 * z, view.safe.x), view.safe.x + view.safe.w - TAG_ROOM);
        const y = Math.min(Math.max(ty + box.y0 * z - TAG_LIFT, view.safe.y - 50), view.H - 60);
        tag.style.transform = `translate(${x}px, ${y}px)`;
      }
      return tx + ((box.x0 + box.x1) / 2) * z;
    },
  };
}

function figureSvg(pose) {
  return `<svg class="fig" viewBox="0 0 120 140" aria-hidden="true" data-pose="${pose}">${FIGURE}</svg>`;
}

function createTimeline(track) {
  let layoutKey = '';
  let shown = new Set();
  let past;
  let nowDot;
  // Label widths are measured, so they are measured again once the real fonts are in.
  document.fonts.ready.then(() => (layoutKey = ''));
  return (t, nowMs) => {
    const latest = Math.max(nowMs, ...t.nodes.map((n) => n.at));
    const span = HOUR * Math.max(1, Math.ceil((latest - t.origin) / HOUR));
    const key = `${t.origin}|${span}|${JSON.stringify(t.nodes)}|${t.restarts.join()}|${JSON.stringify(t.wait)}`;
    if (key !== layoutKey) {
      layoutKey = key;
      const last = t.restarts.length - 1;
      // A tick time under the "Back in bed" label would print through it, so that one tick goes unlabelled.
      const crowded = (i) => last >= 0 && Math.abs((t.restarts[last] - t.origin) / span - i / 4) < BACK_IN_BED_CLEARANCE;
      const ticks = [0, 1, 2, 3, 4].map((i) => `<i class="tick" data-at="${t.origin + (i * span) / 4}">${crowded(i) ? '' : `<span>${hhmm(t.origin + (i * span) / 4)}</span>`}</i>`).join('');
      track.innerHTML = `<i class="base"></i><i class="past"></i><div class="ticks">${ticks}</div>
        ${t.restarts.map((ms, i) => `<span class="rtick" data-at="${ms}">${i === last ? '<b>Back in bed</b>' : ''}</span>`).join('')}
        ${t.wait ? `<span class="wait" data-at="${t.wait.at}">${t.wait.label}</span>` : ''}
        ${t.nodes.map((n, i) => `<span class="node ${n.kind}${i === 0 ? ' first' : ''}" data-at="${n.at}"><b>${n.label}</b></span>`).join('')}
        <div class="nowdot"><i></i></div>`;
      for (const el of track.querySelectorAll('[data-at]')) el.style.left = `${(Math.min(1, Math.max(0, (Number(el.dataset.at) - t.origin) / span)) * 100).toFixed(3)}%`;
      // Only a time that just became real pops in; nodes already on the line stay put.
      track.querySelectorAll('.node').forEach((el, i) => {
        if (shown.has(t.nodes[i].label)) el.style.animation = 'none';
      });
      shown = new Set(t.nodes.map((n) => n.label));
      // Times close together would print over each other, so a later label moves right until it clears.
      let clear = -Infinity;
      for (const node of track.querySelectorAll('.node')) {
        const label = node.firstElementChild;
        const centre = node.offsetLeft + node.offsetWidth / 2;
        const left = node.classList.contains('first') ? node.offsetLeft : centre - label.offsetWidth / 2;
        const shift = Math.max(0, clear + LABEL_GAP - left);
        label.style.marginLeft = `${shift}px`;
        clear = left + shift + label.offsetWidth;
      }
      past = track.querySelector('.past');
      nowDot = track.querySelector('.nowdot');
    }
    const fraction = Math.min(1, Math.max(0, (nowMs - t.origin) / span));
    past.style.transform = `scaleX(${fraction})`;
    nowDot.style.transform = `translateX(${fraction * 100}%)`;
  };
}

function quoteSize(text) {
  if (text.length <= 70) return 's92';
  return text.length <= 140 ? 's70' : 's58';
}

export function createView() {
  const stage = $('stage');
  fitStage(stage);
  addEventListener('resize', () => fitStage(stage));
  for (const row of document.querySelectorAll('.status')) row.innerHTML = STATUS;
  const split = createCamera($('cam'), 'hold-split');
  const full = createCamera($('fullcam'), 'hold-full');
  const target = $('tbox').querySelector('svg');
  target.innerHTML = FIGURE;
  const timeline = createTimeline($('track'));
  const meter = $('meter');
  const fullLayer = $('full');
  stage.insertAdjacentHTML('beforeend', '<div class="label rtag" hidden><span>Rehearsal</span></div>');
  const rehearsalTag = stage.lastElementChild;
  // The selfie's one control, on the camera it is about; Esc does the same.
  $('cam').insertAdjacentHTML('afterend', '<button class="skip" type="button" hidden>Skip today<kbd>Esc</kbd></button>');
  const skip = $('cam').nextElementSibling;
  let rowsKey = '';
  let targetPose = null;
  let quoteKey = '';
  let phraseKey = '';
  let planKey = '';

  function renderStatus(m) {
    for (const song of document.querySelectorAll('.song')) {
      const silent = { off: 'Off', muted: 'Muted' }[m.song.mode];
      setClass(song, `si song ${m.song.mode}`);
      setHref(song.querySelector('use'), silent ? '#i-voloff' : '#i-vol');
      setText(song.querySelector('b'), silent ?? `${Math.round(m.song.level * 100)}%`);
    }
    for (const lamp of document.querySelectorAll('.lamp')) lamp.hidden = !m.lamp;
    for (const cam of document.querySelectorAll('.camera')) {
      const off = m.camera === 'off';
      setClass(cam, `si camera ${off ? 'off' : 'on'}`);
      setHref(cam.querySelector('use'), off ? '#i-camoff' : '#i-cam');
      setText(cam.querySelector('.cv'), { starting: 'Starting', on: 'On', off: 'Off' }[m.camera]);
      setText(cam.querySelector('small'), m.cameraNote);
    }
    const vb = $('vb');
    setClass(vb, `track-bar vb ${m.song.mode}`);
    vb.firstElementChild.style.transform = `scaleX(${m.song.mode === 'off' ? 0 : m.song.level})`;
  }

  function renderMeter(mt) {
    setClass(meter, `meter k-${mt.kind}${mt.red ? ' red' : ''}`);
    if (mt.kind === 'none') return;
    setText(meter.querySelector('.ml'), mt.label);
    meter.querySelector('.fi').style.transform = mt.kind === 'work' ? '' : `scaleX(${steps(mt.p)})`;
    setText(meter.querySelector('.v'), mt.value ?? '');
    setText(meter.querySelector('.u'), mt.unit ?? '');
  }

  function renderRows(rows) {
    const list = $('rlist');
    const key = rows.map((r) => `${r.name}|${r.pose}`).join();
    if (key !== rowsKey) {
      rowsKey = key;
      list.innerHTML = rows.map((r, i) => `<li class="rc"><span class="lg n">${i + 1}</span>${figureSvg(r.pose)}<span class="nm">${r.name}</span><span class="sw">${icon('check')}<span></span></span></li>`).join('');
      for (const svg of list.querySelectorAll('svg.fig')) setPose(svg, svg.dataset.pose);
    }
    rows.forEach((r, i) => {
      const cell = list.children[i];
      setClass(cell, `rc ${r.state}`);
      setText(cell.querySelector('.sw span'), { next: 'Next', now: 'Now', done: 'Done', again: 'Again' }[r.state]);
    });
  }

  function renderFull(m, nowMs) {
    stage.classList.toggle('full-on', Boolean(m.full));
    if (!m.full) return;
    fullLayer.classList.toggle('thought', m.full === 'thought');
    setText($('rtime'), m.clock);
    if (m.ring) {
      setText($('ring-a'), m.ring[0]);
      // A countdown changes every second, so its line changes in place instead of sliding in each time.
      setText($('ring-b'), m.ring[1], m.full === 'countdown' ? 0 : 40);
      $('ring-b').classList.toggle('c', m.ring[2] === 'c');
    }
    if (m.thought) {
      const t = m.thought;
      if (t.text !== quoteKey) {
        quoteKey = t.text;
        $('qt').textContent = t.text;
        $('qt').className = `qt ${quoteSize(t.text)}`;
        $('qa').textContent = t.author;
        $('qw').textContent = t.source;
      }
      $('qpast').style.transform = `scaleX(${t.progress})`;
      $('qdot').style.transform = `translateX(${t.progress * 100}%)`;
      setText($('ql'), `Routine in 0:${String(t.secondsLeft).padStart(2, '0')}`);
    }
    const thought = m.full === 'thought';
    const centre = full.render(m.cam, thought ? VIEWS.thought : VIEWS.ring, thought, nowMs);
    // The ring lines move to the other side so they never cover you; the thought keeps its own layout.
    if (thought) fullLayer.classList.remove('flip');
    else if (centre !== null) fullLayer.classList.toggle('flip', centre < STAGE_W / 2);
  }

  // After the pass their plan takes the camera cell, with the thought under it.
  function renderPlan(plan) {
    $('donep').classList.toggle('on', Boolean(plan));
    const key = JSON.stringify(plan);
    if (!plan || key === planKey) return;
    planKey = key;
    $('dpt').textContent = plan.text;
    $('dpt').className = `dpt ${quoteSize(plan.text)}`;
    $('dq').hidden = !plan.thought;
    $('dqt').textContent = plan.thought?.text ?? '';
    $('dqa').textContent = plan.thought?.author ?? '';
    $('dqw').textContent = plan.thought?.source ?? '';
  }

  function renderTyping(typing) {
    const panel = $('typing');
    setText($('cam-label').lastElementChild, typing ? 'Type this' : 'You · live');
    if (!typing) return void (panel.hidden = true);
    // A hidden field cannot take focus, so it is focused as it appears.
    if (panel.hidden) {
      panel.hidden = false;
      $('entry').focus();
    }
    const key = `${typing.phrase}|${typing.typedWords}|${typing.wrong}`;
    if (key === phraseKey) return;
    phraseKey = key;
    $('phrase').innerHTML = typing.phrase
      .split(' ')
      .map((word, i) => `<span class="${i < typing.typedWords ? 'ok' : i === typing.typedWords ? 'next' : ''}">${word}</span>`)
      .join(' ');
    $('entry').classList.toggle('wrong', typing.wrong);
  }

  function renderControls(mute, pilot) {
    const muteBox = $('mute');
    muteBox.hidden = !mute;
    if (mute) {
      setHref(muteBox.querySelector('use'), mute.on ? '#i-vol' : '#i-voloff');
      setText(muteBox.querySelector('span'), mute.on ? 'Unmute' : 'Mute');
      setText($('mute-note'), mute.note);
    }
    $('pilot').hidden = !pilot;
    const box = $('pbox');
    if (!pilot?.open) return void (box.hidden = true);
    if (box.hidden) {
      box.hidden = false;
      $('pentry').focus();
    }
    setText($('pphrase'), pilot.phrase);
  }

  return {
    entry: $('entry'),
    muteButton: $('mute-btn'),
    pilot: $('pilot'),
    pilotEntry: $('pentry'),
    skip,
    video: split.video,
    attach(stream) {
      return Promise.all([split.attach(stream), full.attach(stream)]);
    },
    render(m, nowMs) {
      renderStatus(m);
      renderFull(m, nowMs);
      rehearsalTag.hidden = !m.rehearsal;
      skip.hidden = !m.skip;
      const cmd = $('cmd');
      setText(cmd, m.command[0], 60);
      setClass(cmd, `lg cmd ${m.command[1]}`);
      setText($('sub'), m.sub, 24);
      renderMeter(m.meter);
      $('band').classList.toggle('on', m.band);
      $('stamp').classList.toggle('on', m.stamp);
      $('tbox').classList.toggle('on', Boolean(m.target));
      if (m.target && m.target !== targetPose) setPose(target, (targetPose = m.target));
      renderRows(m.rows);
      setText($('phase'), m.phase[0], 20);
      setClass($('phase'), `lg ph ${m.phase[1]}`);
      timeline(m.timeline, Date.now());
      renderTyping(m.typing);
      renderControls(m.mute, m.pilot);
      split.render(m.cam, VIEWS.split, false, nowMs);
    },
  };
}
