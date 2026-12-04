// One jointed rig on a 120×140 view box for the routine list's tasks.
// Angles are degrees; positive turns a down-pointing limb toward the screen's left. The figure is mirrored,
// so their right hand ("R") shows on the screen's right.

const NEUTRAL_ROOT = 'translate(0px, 0px) rotate(0deg) scale(1)';

const POSES = {
  drink: { uaL: 14, uaR: -60, faR: -148, thL: 7, thR: -7, cup: true },
  walk: { uaL: -22, uaR: 22, faL: -8, faR: 10, thL: 24, thR: -20, shL: -4, shR: 14 },
  makeBed: { uaL: 112, uaR: 120, thL: 6, thR: -4, shL: -10, tor: -68, root: 'translate(16px, 0px) rotate(0deg) scale(1)' },
  // Knees out and shins upright, so the hips sink by what the thighs lose in height; the hands meet in front.
  squat: { uaL: 45, uaR: -45, faL: -135, faR: 135, thL: 55, thR: -55, shL: -55, shR: 55, root: 'translate(0px, 11px) rotate(0deg) scale(1)' },
};

const limb = (bone, d, inner = '') => `<g class="bn" data-b="${bone}"><path d="${d}"/>${inner}</g>`;
const arm = (side, extra = '') => limb(`ua${side}`, 'M60 46V66', limb(`fa${side}`, 'M60 66V85', extra));
const leg = (side) => limb(`th${side}`, 'M60 80V106', limb(`sh${side}`, 'M60 106V131'));

export const FIGURE = `<g class="bn" data-b="root">${leg('L')}${leg('R')}<g class="bn" data-b="tor"><path d="M60 80V44"/><path class="hd" d="M60 26h.01"/>${arm('L')}${arm('R', '<path class="cup" d="M60 80V91"/>')}</g></g>`;

export function setPose(svg, name) {
  const pose = POSES[name];
  for (const bone of svg.querySelectorAll('.bn')) {
    const key = bone.dataset.b;
    bone.style.transform = key === 'root' ? pose.root ?? NEUTRAL_ROOT : `rotate(${pose[key] ?? 0}deg)`;
  }
  svg.classList.toggle('cup', Boolean(pose.cup));
}
