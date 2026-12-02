// The song after `index` in the queue, starting over after the last. Songs that would not play are passed over, and
// null means none will. The server's queue holds each song once, so going round never repeats a song back to back.
export function nextSong(queue, index, broken) {
  for (let step = 1; step <= queue.length; step++) {
    const at = (index + step) % queue.length;
    if (!broken.has(queue[at])) return at;
  }
  return null;
}

export const songTitle = (name) => name.replace(/\.[^.]+$/, '');
export const songTime = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

export function moveTo(list, from, to) {
  const rest = list.filter((_, i) => i !== from);
  return [...rest.slice(0, to), list[from], ...rest.slice(to)];
}
