import type { Scenario } from './types';
export const hosted = import.meta.env.MODE === 'hosted';
export const INITIAL: Scenario = { vertical_share: 60, photo_min: 0, max_loss_points: 5, locked: false };
export const ZONES: Record<string, string> = {
  L: 'Left sidepod',
  N: 'Nose',
  C: 'Upper cowl',
  W: 'Rear wing',
};
export const COLORS: Record<string, string> = { Aster: '#ee512f', Pico: '#688e85', Vale: '#8c83b3' };
export const signed = (v: number, digits = 0) => `${v > 0 ? '+' : ''}${v.toFixed(digits)}`;
export const same = (a: Scenario, b: Scenario) =>
  Object.keys(a).every((key) => a[key as keyof Scenario] === b[key as keyof Scenario]);

export async function request<T>(path: string, body?: unknown): Promise<T> {
  if (hosted) return (await import('./publicDemo')).demoRequest<T>(path, body);
  const response = await fetch(
    path,
    body === undefined
      ? undefined
      : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
  );
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(data?.error?.message || `Project service returned ${response.status}.`);
  }
  return response.json();
}
