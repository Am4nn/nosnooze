import { madeProgress } from './quiet.js';

// The voice guide's lines. Each is recorded once and kept on the laptop; the text is for the laptop's own voice, which
// reads a line whose recording is missing.
export const LINES = {
  up: "Good morning!... You're up. Let's get going... one step at a time.",
  recheck: "Hey... just checking in. Stand up for me, and let's do two quick stretches.",
  next: 'Nice!... On to the next one.',
  drink: "Okay... let's have some water. Hold the cup up to your mouth... right where the camera can see you.",
  makeBed: "Now... let's make the bed. When it's done... come back to the desk.",
  checkingBed: 'Let me check the bed... Stay at the desk for a moment.',
  fixBed: "Hmm... the bed's not quite made yet. Walk over and fix it... then come back.",
  washroom: 'Time for the washroom. Take your time... and come back here after.',
  tooQuick: 'That was quick! Stay out a little longer... at least three minutes.',
  wrongDoor: "Hmm... that wasn't the washroom door. Give it another go.",
  welcomeBack: "Welcome back! Stand up... and that one's done.",
  squats: 'Ten squats! Down and up... and keep your knees in view.',
  one: 'One!',
  two: 'Two!',
  three: 'Three!',
  four: 'Four!',
  five: 'Five!',
  six: 'Six!',
  seven: 'Seven!',
  eight: 'Eight!',
  nine: 'Nine!',
  ten: 'Ten!',
  armsOut: 'Arms straight out to the sides... and hold.',
  handsOnHips: 'Hands on your hips... and hold.',
  handsOnHead: 'Hands on your head... and hold.',
  turnLeft: 'Turn to your left... and hold.',
  turnRight: 'Turn to your right... and hold.',
  stepBack: 'Take a step back from the camera... and hold.',
  stepIntoView: "I can't see you... Step into view, where I can see all of you.",
  kneesOut: 'Take a small step back... I need to see your knees.',
  legsHidden: "Something's hiding your legs. Move it aside... or step out from behind it.",
  backInBed: 'Back in bed?... Come on, up you get! The music stays on until you stand.',
  musicBack: "The music's back. Carry on with the routine... and it'll go quiet again.",
  selfieFirst: 'One last thing... your morning photo. Stand wherever you like... and just face the camera.',
  selfieSpot: 'One last thing... your morning photo. Find your spot... head and shoulders on the dots.',
  done: 'All done!... Well done. Have a great day.',
};

// The squat count, said squat by squat.
const COUNTS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
// A step that makes no progress hears its line again this often.
const REPEAT_MS = 30_000;

// A stretch is said by its move; every other step by its type.
const stepLine = (step) => step.id ?? step.type;

// The squat a frame counted, the last one being the one that passes the step.
function squatCount(before, after) {
  if (!before || before.done || before.steps[before.index].type !== 'squats') return null;
  const count = after.index > before.index ? before.steps[before.index].target : after.squats.count;
  return count > before.squats.count ? COUNTS[count - 1] : null;
}

// The lines waiting to be said once `ids` join them. A squat count is only worth hearing while it is the latest, so it
// takes the place of whatever is waiting; a line already waiting is not added twice.
export const enqueue = (queue, ids) => ids.reduce((waiting, id) => (COUNTS.includes(id) ? [id] : waiting.includes(id) ? waiting : [...waiting, id]), queue);

// `before` and `after` are what the guide follows of the alarm either side of one frame: the stage, whether it is a
// re-check, the routine, the line for what the screen asks beyond the step (`cue`), the quiet state, a selfie under way
// and whether the pass is in. Returns the lines to say, and when the line in force is due again (`repeatAt`). Until
// they first stand the song does the waking, so the ring has no lines.
export function voiceStep(repeatAt, before, after, nowMs) {
  const rs = after.rs;
  const going = after.stage === 'routine' && !rs.done;
  const step = going && rs.steps[rs.index];
  const lines = [];
  if (after.quiet !== before.quiet && after.quiet?.on === false) lines.push(after.quiet.why === 'lying' ? 'backInBed' : 'musicBack');
  const count = squatCount(before.rs, rs);
  if (count) lines.push(count);
  if (going) {
    // A routine that starts with them back in bed has the song to say so.
    if (before.stage !== 'routine' && !rs.inBed) lines.push(after.recheck ? 'recheck' : 'up');
    if (step !== before.rs?.steps[before.rs.index]) lines.push(...(before.rs && rs.index > before.rs.index ? ['next'] : []), stepLine(step));
    if (after.cue && after.cue !== before.cue) lines.push(after.cue);
  }
  if (after.passed && !before.passed) lines.push('done');
  if (after.selfie && !before.selfie) lines.push(after.selfie.mark ? 'selfieSpot' : 'selfieFirst');
  // Time away on the washroom step is that step being done, and someone back in bed has the song.
  const waiting = going && !rs.inBed && !(step.type === 'washroom' && rs.awaySinceMs !== null);
  if (lines.length || !waiting || madeProgress(before.rs, rs)) return { lines, repeatAt: nowMs + REPEAT_MS };
  if (nowMs < repeatAt) return { lines, repeatAt };
  return { lines: [after.cue ?? stepLine(step)], repeatAt: nowMs + REPEAT_MS };
}
