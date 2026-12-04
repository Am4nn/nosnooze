import { PROMPTS } from './gestures.js';
import { isDrinking } from './drink.js';
import { LEFT_SHOULDER, RIGHT_SHOULDER, bodyCentre, distance, hipCentre, toFrameSpace } from './pose.js';
import { DOOR_MARGIN, nearPolygon } from './room.js';
import { countSquat, startSquats } from './squats.js';

export const PROMPT_HOLD_MS = 1500;
export const DRINK_MS = 3000;
// A cup the detector never sees must not hold them: this long standing without one gives way to a stretch.
const DRINK_MISS_MS = 120_000;
// Whatever else goes wrong, no step holds them longer than this while they are in view and not lying down.
const STEP_BACKSTOP_MS = 600_000;
const PROMPT_STUCK_MS = 20000;
export const WASHROOM_AWAY_MS = 180000;
// Pose-detector dropouts and ghost detections last a frame or two; a change of presence must persist this long to count.
export const PRESENCE_DEBOUNCE_MS = 2000;
const MORNING_STRETCHES = 3;
const RECHECK_STRETCHES = 2;
// No routine holds more: a morning's stretches with the drink, the bed, the washroom and squats. A swap only replaces a step.
const MAX_STEPS = MORNING_STRETCHES + 4;
export const SQUAT_TARGET = 10;
// A stalled camera loop must not let one late frame fill a hold.
export const MAX_FRAME_GAP_MS = 1000;
// The bed outline hugs the mattress, and lying on its edge puts their hips just outside it.
const BED_MARGIN = 0.08;
// A door outline that is off must never hold them: after this many long trips that missed it, time away alone counts.
const MAX_DOOR_MISSES = 2;
// Bending over the bed can look like lying for a moment, so only lying that lasts this long counts as going back to bed.
export const LYING_RESTART_MS = 3000;
// A model that misjudges their bed must never hold them either: this many "not made" answers over this long give way to a stretch.
const MAX_BED_NOS = 4;
const BED_NO_SPAN_MS = 120_000;

function shuffle(items, rng) {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// Every kind but the re-check runs the whole morning routine, with squats among its tasks when they are switched on.
export function buildRoutine(kind, rng, { squats } = {}) {
  const recheck = kind === 'recheck';
  const stretches = shuffle(PROMPTS.map((p) => p.id), rng)
    .slice(0, recheck ? RECHECK_STRETCHES : MORNING_STRETCHES)
    .map((id) => ({ type: 'prompt', id }));
  if (recheck) return stretches;
  const tasks = [{ type: 'drink' }, { type: 'makeBed' }, { type: 'washroom' }, ...(squats ? [{ type: 'squats', target: SQUAT_TARGET }] : [])];
  return shuffle([...stretches, ...tasks], rng);
}

// Everything a step tracks starts over with each new step.
const freshStep = (nowMs) => ({ heldMs: 0, stepStartedMs: nowMs, awaySinceMs: null, awayFlipMs: null, awayMs: null, leftDesk: false, bedVisited: false, wantsBedCheck: false, baseline: null, seenMs: 0, drinkMissMs: 0, squats: startSquats() });

// lyingSinceMs carries over lying in bed that began before the routine did.
export function startRoutine(steps, nowMs, lyingSinceMs = null) {
  return {
    steps,
    index: 0,
    ...freshStep(nowMs),
    done: steps.length === 0,
    restarts: 0,
    lastMs: nowMs,
    lyingSinceMs,
    inBed: false,
    seenAt: null,
    flipFrom: null,
    exitAt: null,
    backAt: null,
    trip: null,
    doorMisses: 0,
    bedNos: 0,
    bedNoSinceMs: null,
    skipped: [],
  };
}

const isPoint = (p) => Number.isFinite(p?.x) && Number.isFinite(p?.y);

// What a page opened again needs to carry on: the steps as built, the one under way, and how the morning has gone so far.
// A washroom trip under way keeps its start on the wall clock, since the next page's own clock starts over; to the second,
// so the beats of a trip that goes on say nothing new. A trip with no known spot it left from is left out, as no use.
export function routineProgress(rs, { steps, upAt, tasks, thoughtUsed, resume }, nowMs, wallNowMs) {
  // A reopened page whose routine is not under way again is still at the step it was given.
  if (!rs) return { steps, index: resume?.index ?? 0, upAt, tasks, thoughtUsed, awaySince: resume?.awaySince ?? null, exitAt: resume?.exitAt ?? null };
  const away = rs.awaySinceMs !== null && isPoint(rs.exitAt) && rs.steps[rs.index]?.type === 'washroom';
  const awaySince = away ? Math.round((wallNowMs - (nowMs - rs.awaySinceMs)) / 1000) * 1000 : null;
  return { steps: rs.steps, index: rs.index, upAt, tasks, thoughtUsed, awaySince, exitAt: away ? rs.exitAt : null };
}

// Only steps this routine can judge, so a page carrying on never stalls on one it cannot.
function knownStep(step) {
  if (step?.type === 'prompt') return PROMPTS.some((p) => p.id === step.id);
  if (step?.type === 'squats') return Number.isInteger(step.target) && step.target > 0;
  return ['drink', 'makeBed', 'washroom'].includes(step?.type);
}

const isTime = (value) => typeof value === 'string' && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
const isTask = (task) => typeof task?.type === 'string' && Number.isFinite(task.ms) && task.ms >= 0;

// Only what the pass will take, so a page carrying on can always end the alarm: no more steps than a routine has, one
// task for each step done, and a real time for when they first stood.
function usableProgress(progress) {
  const { steps, index, upAt, tasks, thoughtUsed, awaySince, exitAt } = progress ?? {};
  return Array.isArray(steps) && steps.length > 0 && steps.length <= MAX_STEPS && steps.every(knownStep)
    && Number.isInteger(index) && index >= 0 && index <= steps.length
    && Array.isArray(tasks) && tasks.length === index && tasks.every(isTask)
    && (upAt === null || isTime(upAt))
    && typeof thoughtUsed === 'boolean'
    && (awaySince === null || (Number.isFinite(awaySince) && isPoint(exitAt)));
}

// The step under way starts over; steps already done stay done. Null for progress that cannot be used, which means a
// fresh start. lyingSinceMs as for startRoutine.
export function resumeRoutine(progress, nowMs, wallNowMs, lyingSinceMs) {
  if (!usableProgress(progress)) return null;
  const { steps, index, awaySince, exitAt } = progress;
  const rs = { ...startRoutine(steps, nowMs, lyingSinceMs), index, done: index >= steps.length };
  return awaySince === null ? rs : { ...rs, awaySinceMs: nowMs - (wallNowMs - awaySince), leftDesk: true, exitAt };
}

// Mid-squat they are not standing, yet doing what the step asks, so the song must not take it for staying down.
export const squatting = (rs, state) => state === 'sitting' && Boolean(rs) && !rs.done && rs.steps[rs.index].type === 'squats';

export const hipsInBed = (pose, bed) => nearPolygon(hipCentre(pose), bed, BED_MARGIN);

// Lying only means back in bed where the bed is; with no bed found, any lying does.
export const liesInBed = (state, person, bed) => state === 'lying' && (!bed || hipsInBed(person, bed));

// A trip went by the washroom door when they left and came back near it; with no door known, any door will do.
export const wentThrough = (exitAt, backAt, door) => !door || (nearPolygon(exitAt, door, DOOR_MARGIN) && nearPolygon(backAt, door, DOOR_MARGIN));

// A long enough trip counts when it went by the washroom door, or on time alone once the door has missed too often.
export const tripCounted = (rs) => rs.awayMs !== null && rs.awayMs >= WASHROOM_AWAY_MS && (rs.trip.through || rs.doorMisses > MAX_DOOR_MISSES);

const checkOf = (id) => PROMPTS.find((p) => p.id === id).check;
const isTurned = (person, baseline, aspect) => ['turnLeft', 'turnRight'].some((id) => checkOf(id)(person, baseline, aspect));

function freshPromptId(steps, index, rng) {
  const used = steps.filter((s) => s.type === 'prompt').map((s) => s.id);
  const unused = PROMPTS.filter((p) => !used.includes(p.id));
  // Once every move is in the routine, any move but the one they are stuck on will do.
  const pool = unused.length ? unused : PROMPTS.filter((p) => p.id !== steps[index].id);
  return pool[Math.floor(rng() * pool.length)].id;
}

// Used for a prompt nobody can match and for a bed check the vision model cannot run.
export function swapForStretch(rs, nowMs, rng) {
  const steps = rs.steps.map((s, i) => (i === rs.index ? { type: 'prompt', id: freshPromptId(rs.steps, rs.index, rng) } : s));
  return { ...rs, steps, ...freshStep(nowMs) };
}

function advance(rs, nowMs) {
  const index = rs.index + 1;
  return { ...rs, index, done: index >= rs.steps.length, ...freshStep(nowMs) };
}

// A step they cannot get past becomes a stretch; a washroom step they did leave the room for counts on time away alone.
// Either way it is noted, so Test tonight can tell when a check keeps failing.
function giveUp(rs, nowMs, rng) {
  const step = rs.steps[rs.index];
  const next = step.type === 'washroom' && rs.trip ? advance(rs, nowMs) : swapForStretch(rs, nowMs, rng);
  return { ...next, skipped: [...rs.skipped, step.type] };
}

// awaySinceMs is the start of a confirmed absence. The span is judged once they are back (awayMs), so sitting down on
// return does not erase it, and a flicker either way is ignored until it lasts PRESENCE_DEBOUNCE_MS. exitAt and backAt
// are where they were as the absence began and ended: their last spot before vanishing and their first one on coming back.
export function trackAway(rs, state, nowMs, spot) {
  const rawAway = state === 'away';
  const seen = { ...rs, seenAt: spot ?? rs.seenAt };
  if (rawAway === (rs.awaySinceMs !== null)) return { ...seen, awayFlipMs: null, leftDesk: rs.leftDesk || rawAway };
  const flipMs = rs.awayFlipMs ?? nowMs;
  const flipFrom = rs.awayFlipMs === null ? (rawAway ? rs.seenAt : spot) : rs.flipFrom;
  if (nowMs - flipMs < PRESENCE_DEBOUNCE_MS) return { ...seen, awayFlipMs: flipMs, flipFrom };
  if (rawAway) return { ...seen, awaySinceMs: flipMs, awayMs: null, awayFlipMs: null, leftDesk: true, exitAt: flipFrom };
  return { ...seen, awayMs: flipMs - rs.awaySinceMs, awaySinceMs: null, awayFlipMs: null, backAt: flipFrom };
}

export function stepRoutine(rs, obs, nowMs, rng) {
  if (rs.done) return rs;
  const { state, person, objects, aspect, bedMade, bed, door } = obs;
  const standing = state === 'standing';
  const dt = Math.min(nowMs - rs.lastMs, MAX_FRAME_GAP_MS);
  const spot = person && bodyCentre(person);

  // Once lying has lasted, every frame in bed holds the routine at the start, but only lying down after standing up
  // counts as a restart, so a detector dropout while they lie under the covers is not a new one.
  const lyingSinceMs = liesInBed(state, person, bed) ? rs.lyingSinceMs ?? nowMs : null;
  if (lyingSinceMs !== null && (rs.inBed || nowMs - lyingSinceMs >= LYING_RESTART_MS)) {
    return { ...rs, ...freshStep(nowMs), lastMs: nowMs, lyingSinceMs, index: 0, inBed: true, restarts: rs.inBed ? rs.restarts : rs.restarts + 1, seenAt: spot };
  }

  let next = trackAway({ ...rs, lastMs: nowMs, lyingSinceMs, inBed: rs.inBed && !standing }, state, nowMs, spot);
  // Each step takes its own baseline from its first standing frame, so moving nearer or farther between steps cannot skew
  // it; it only widens within the step, so a step that starts while they are still turned settles on their facing-on width.
  if (standing) {
    const space = toFrameSpace(person, aspect);
    const width = distance(space[LEFT_SHOULDER], space[RIGHT_SHOULDER]);
    if (next.baseline === null || width > next.baseline) next = { ...next, baseline: width };
  }
  next = { ...next, seenMs: next.seenMs + (standing || state === 'sitting' ? dt : 0) };
  if (next.seenMs >= STEP_BACKSTOP_MS) return giveUp(next, nowMs, rng);

  const step = next.steps[next.index];
  if (step.type === 'prompt') {
    const held = standing && checkOf(step.id)(person, next.baseline, aspect) ? next.heldMs + dt : 0;
    if (held >= PROMPT_HOLD_MS) return advance(next, nowMs);
    if (nowMs - next.stepStartedMs >= PROMPT_STUCK_MS) return swapForStretch(next, nowMs, rng);
    return { ...next, heldMs: held };
  }

  if (step.type === 'drink') {
    const drinking = standing && isDrinking(person, objects, aspect);
    const heldMs = drinking ? next.heldMs + dt : next.heldMs;
    if (heldMs >= DRINK_MS) return advance(next, nowMs);
    const drinkMissMs = drinking ? 0 : next.drinkMissMs + (standing ? dt : 0);
    return drinkMissMs >= DRINK_MISS_MS ? giveUp(next, nowMs, rng) : { ...next, heldMs, drinkMissMs };
  }

  if (step.type === 'squats') {
    const squats = countSquat(next.squats, person, aspect, nowMs);
    return squats.count >= step.target ? advance(next, nowMs) : { ...next, squats };
  }

  // A trip counts when they left and came back by the washroom door; with no door known, the time away is enough.
  if (step.type === 'washroom') {
    const long = next.awayMs !== null && next.awayMs >= WASHROOM_AWAY_MS;
    if (long && rs.awayMs === null) {
      const through = wentThrough(next.exitAt, next.backAt, door);
      next = { ...next, trip: { exit: next.exitAt, back: next.backAt, through }, doorMisses: next.doorMisses + (through ? 0 : 1) };
    }
    return standing && tripCounted(next) ? advance(next, nowMs) : next;
  }

  if (bedMade === false) {
    const bedNoSinceMs = next.bedNoSinceMs ?? nowMs;
    const bedNos = next.bedNos + 1;
    if (bedNos >= MAX_BED_NOS && nowMs - bedNoSinceMs >= BED_NO_SPAN_MS) return giveUp(next, nowMs, rng);
    // They have to go back to the bed before it is checked again, so standing still never adds up to the skip.
    next = { ...next, bedNos, bedNoSinceMs, leftDesk: false, bedVisited: false };
  }

  const turned = standing && isTurned(person, next.baseline, aspect);
  // Standing at the bed and then clear of it is a visit without leaving the picture. Where the desk spot lies inside the
  // bed outline the user is never clear of it, so there only leaving the picture counts.
  const atBed = standing && Boolean(bed) && hipsInBed(person, bed);
  const bedVisited = next.bedVisited || atBed;
  const backFromBed = standing && !atBed && bedVisited;
  const atDeskAfterLeaving = standing && !turned && next.leftDesk;
  if (rs.wantsBedCheck && bedMade === true && atDeskAfterLeaving) return advance(next, nowMs);
  // Turning around can be going to a bed in view, but once the bed was judged not made, turning on the spot is no visit.
  return { ...next, bedVisited, leftDesk: next.leftDesk || backFromBed || (turned && next.bedNos === 0), wantsBedCheck: atDeskAfterLeaving };
}
