import { iou } from '../public/js/logic/room.js';
import { OLLAMA_URL, requestBody } from './ollama.js';

// The model must never see a question the page supplied.
export const BED_QUESTION = 'Look at the bed in this photo. Is it neatly made, with the blanket spread flat over it and nobody in it? Answer only yes or no.';
export const PERSON_QUESTION = 'Look at this bedroom photo. Is a real person visible anywhere: standing, sitting or lying, even partly hidden? Chairs, blankets, pillows and clothes are not people. Answer only yes or no.';
export const DOOR_PROMPT = 'Locate every door in this photo, open or closed, and output their bbox coordinates in JSON format.';
// A model that starts repeating itself stops here instead of filling the whole context.
const MAX_DOOR_TOKENS = 512;
// Boxes around a door handle or a whole wall are not doors.
const MIN_DOOR_AREA = 0.005;
const MAX_DOOR_AREA = 0.5;
const SAME_DOOR_IOU = 0.5;
// Camera setup can wait out a cold first load, which once took almost five minutes.
const SETUP_TIMEOUT_MS = 8 * 60_000;
const DOOR_LABEL = /\bdoor/i;
// A furniture door is not a way out of the room.
const FURNITURE = /wardrobe|cabinet|closet|cupboard/i;

async function ask({ model, prompt, imageBase64, options, timeoutMs, baseUrl }) {
  const response = await fetch(`${baseUrl}/api/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(requestBody({ model, prompt, images: [imageBase64], options: { temperature: 0, ...options } })),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`vision model returned ${response.status}`);
  return String((await response.json()).response ?? '');
}

export async function askYesNo({ model, imageBase64, question, timeoutMs = 30000, baseUrl = OLLAMA_URL }) {
  const answer = (await ask({ model, prompt: question, imageBase64, timeoutMs, baseUrl })).trim().toLowerCase();
  // A model can wrap its answer in bold or quotes, so the first word counts wherever it starts.
  const word = answer.match(/[a-z]+/)?.[0];
  if (word === 'yes') return true;
  if (word === 'no') return false;
  throw new Error('vision model gave no yes/no answer');
}

export const seesPerson = ({ model, imageBase64, baseUrl = OLLAMA_URL }) => askYesNo({ model, imageBase64, question: PERSON_QUESTION, timeoutMs: SETUP_TIMEOUT_MS, baseUrl });

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const centreX = (b) => b.x + b.w / 2;

function normalized([x1, y1, x2, y2], width, height) {
  const [left, right] = [x1, x2].map((v) => clamp01(v / width)).sort((a, b) => a - b);
  const [top, bottom] = [y1, y2].map((v) => clamp01(v / height)).sort((a, b) => a - b);
  return { x: left, y: top, w: right - left, h: bottom - top };
}

// The model answers with pixel boxes of the picture as it saw it, which is the sent one at full camera size (a smaller
// picture is enlarged first). The answer is usually in a code fence and sometimes cut short or with extra keys, so each
// flat {...} entry is read on its own.
export function parseDoors(text, width, height) {
  const entries = (text.match(/\{[^{}]*\}/g) ?? []).flatMap((raw) => {
    try {
      return [JSON.parse(raw)];
    } catch {
      return [];
    }
  });
  const boxes = entries
    .filter(({ label, bbox_2d: b }) => (label === undefined || (DOOR_LABEL.test(label) && !FURNITURE.test(label))) && Array.isArray(b) && b.length === 4 && b.every(Number.isFinite))
    .map(({ bbox_2d }) => normalized(bbox_2d, width, height))
    .filter((b) => b.w * b.h >= MIN_DOOR_AREA && b.w * b.h <= MAX_DOOR_AREA);
  return boxes.filter((b, i) => !boxes.slice(0, i).some((a) => iou(a, b) > SAME_DOOR_IOU)).sort((a, b) => centreX(a) - centreX(b));
}

export async function findDoors({ model, imageBase64, width, height, baseUrl = OLLAMA_URL }) {
  const answer = await ask({ model, prompt: DOOR_PROMPT, imageBase64, options: { num_predict: MAX_DOOR_TOKENS }, timeoutMs: SETUP_TIMEOUT_MS, baseUrl });
  return parseDoors(answer, width, height);
}
