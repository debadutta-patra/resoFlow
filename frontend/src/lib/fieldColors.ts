/**
 * Colours of the measured series (one per B₀ or B₁ field) on every ChemEx page, and the two
 * colours that stand for the exchanging states. The lists share no colour, so a curve is never
 * mistaken for a state.
 */

export const FIELD_COLORS = ['#0d9488', '#c026d3', '#d97706', '#6366f1', '#64748b'];
export const STATE_A_COLOR = '#3b82f6';
export const STATE_B_COLOR = '#ef4444';

export const fieldColorAt = (index: number): string => FIELD_COLORS[index % FIELD_COLORS.length];

/** A colour for every label, in the order of the labels; the user's own choices win. */
export function fieldColorsFor(labels: string[], chosen: Record<string, string> = {}): Record<string, string> {
  return Object.fromEntries(labels.map((label, i) => [label, chosen[label] ?? fieldColorAt(i)]));
}

/** "500mhz" and "500.0MHz" as "500 MHz"; other labels stay as they are. */
export function fieldLabel(label: string): string {
  return label.replace(/(\d+(?:\.\d+)?)\s*mhz\b/i, (_, mhz: string) => `${Number(mhz)} MHz`);
}

/** The static field a label names, in whole MHz; null for a B₁ field ("28.2 Hz"). */
export function staticFieldOf(label: string): number | null {
  const match = label.match(/(\d+(?:\.\d+)?)\s*mhz\b/i);
  return match ? Math.round(Number(match[1])) : null;
}
