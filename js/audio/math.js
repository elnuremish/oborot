export const byId = id => document.getElementById(id);
export const TAU = Math.PI * 2;
export const clamp = (n, low = 0, high = 1) => Math.min(high, Math.max(low, n));
export const ease = n => {
  n = clamp(n);
  return n * n * (3 - 2 * n);
};
export const hz = note => 440 * 2 ** ((note - 69) / 12);
