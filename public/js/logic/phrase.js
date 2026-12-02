const WORDS = [
  'amber', 'anchor', 'apple', 'arrow', 'basket', 'bridge', 'candle', 'canyon', 'cedar', 'clover', 'copper', 'cotton', 'dawn', 'delta', 'ember', 'falcon',
  'feather', 'fiddle', 'forest', 'garden', 'ginger', 'harbor', 'hazel', 'island', 'jungle', 'kettle', 'lantern', 'lemon', 'maple', 'meadow', 'mirror', 'nickel',
  'orchard', 'otter', 'pebble', 'pepper', 'pillow', 'quartz', 'rabbit', 'river', 'saddle', 'silver', 'spruce', 'sunrise', 'thistle', 'timber', 'velvet', 'walnut',
];

const normalize = (text) => text.trim().toLowerCase().replace(/\s+/g, ' ');

export function makePhrase(rng, words = 12) {
  return Array.from({ length: words }, () => WORDS[Math.floor(rng() * WORDS.length)]).join(' ');
}

export function phraseMatches(input, phrase) {
  return normalize(input) === normalize(phrase);
}
