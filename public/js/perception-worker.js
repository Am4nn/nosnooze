// The camera models, loaded and run here so neither holds up the page. The page sends one frame at a time and gets back
// what the models saw in it.
import { createPerception } from './perception.js';

// A run that fails gives nothing for its frame. Runs that keep failing mean the models are broken, and the page has to
// know, or it would watch an empty room instead of falling back to typing.
const MAX_FAILED_RUNS_IN_A_ROW = 3;
const NOTHING_SEEN = { poses: [], scores: [], objects: [], bedPoses: [] };

let perception = null;
let running = Promise.resolve();
let failedRuns = 0;

const reason = (error) => String(error?.message ?? error);

createPerception().then(
  (loaded) => {
    perception = loaded;
    postMessage({ engine: loaded.engine });
  },
  (error) => postMessage({ loadError: reason(error) }),
);

async function run(frame, timestamp) {
  try {
    const results = await perception.detect(frame, timestamp);
    failedRuns = 0;
    postMessage({ results });
  } catch (error) {
    console.warn('A camera model run failed:', error);
    failedRuns += 1;
    postMessage(failedRuns < MAX_FAILED_RUNS_IN_A_ROW ? { results: NOTHING_SEEN } : { broken: reason(error) });
  } finally {
    frame.close();
  }
}

// The page sends frames and its close only once the models are ready.
onmessage = async ({ data }) => {
  if (!data.close) return void (running = run(data.frame, data.timestamp));
  await running;
  await perception.close();
  postMessage({ closed: true });
};
