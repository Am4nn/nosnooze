// One line per real morning in data\mornings.jsonl, kept until deleted: the Stats page's streak and history. Rehearsals
// are practice and leave no line.
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isRehearsal } from '../public/js/logic/active.js';
import { dateKey } from '../public/js/logic/next-alarm.js';
import { isGoodMorning } from '../public/js/logic/stats.js';
import { log } from './log.js';
import { dataDir } from './store.js';

const SHOWN = 400;
const RECHECK_RESULTS = { passed: 'up', gaveUp: 'gaveUp', stopped: 'stopped' };
const file = () => join(dataDir(), 'mornings.jsonl');

// The re-check takes the morning's place as the session, so it carries the morning it checks.
function morningRecord(session) {
  if (isRehearsal(session)) return null;
  const morning = session.kind === 'recheck' ? session.morning : session;
  if (!morning) return null;
  const record = {
    date: dateKey(new Date(morning.startedAt)),
    kind: morning.kind,
    ringAt: morning.startedAt,
    upAt: morning.upAt ?? null,
    doneAt: morning.passedAt ?? null,
    tasks: morning.tasks ?? [],
    recheck: morning.passedAt ? RECHECK_RESULTS[session.phase] : 'none',
    plan: morning.plan ?? '',
  };
  return { ...record, good: isGoodMorning(record), selfie: false };
}

// Called with each session that has just ended; a morning is written once its re-check is over, or when it ended with
// none to come.
export function recordMorning(session) {
  const record = morningRecord(session);
  if (!record) return;
  mkdirSync(dataDir(), { recursive: true });
  appendFileSync(file(), `${JSON.stringify(record)}\n`);
  log.info('mornings', 'recorded', { date: record.date, kind: record.kind, good: record.good, recheck: record.recheck, plan: Boolean(record.plan) });
}

// A line cut short by a crash is skipped rather than costing the others.
function parsed(line) {
  try {
    const record = JSON.parse(line);
    return record !== null && typeof record === 'object' ? [record] : [];
  } catch {
    return [];
  }
}

// Newest first.
export function readMornings() {
  let text;
  try {
    text = readFileSync(file(), 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  return text.split('\n').flatMap(parsed).slice(-SHOWN).reverse();
}
