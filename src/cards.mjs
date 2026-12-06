export const cards = Object.freeze({
  R0: { face: 'RR', cost: 1 }, R1: { face: 'RR', cost: 4 },
  B0: { face: 'BB', cost: 1 }, B1: { face: 'BB', cost: 4 },
  X0: { face: 'RB', cost: 0 }, Y0: { face: 'BR', cost: 0 },
  X1: { face: 'RB', cost: 1 }, Y1: { face: 'BR', cost: 1 },
});
export const origins = Object.freeze({ aligned: '同向原匣', opposed: '错向原匣', work: '班用空匣' });
export const gates = Object.freeze({
  together: { name: '同开门', serial: 'JOIN-17', kind: 'together' },
  split: { name: '分启门', serial: 'SPLIT-25', kind: 'split' },
  covered: { name: '遮窗分启门', serial: 'MASK-29', kind: 'split', maskedIndex: 3 },
});
export const limitsDefault = Object.freeze({ cost: 10, quota: 2, denied: [] });
