/**
 * Several experiments recorded in the rows of one 2D, such as a hetNOE with its reference.
 * spex finds them in the pulse program and splits them into planes; these are the helpers for
 * the part of the conversion form where that is checked and corrected.
 */
import type { ConversionForm } from './processing';

export type InterleaveOrder = 'inner' | 'middle' | 'outer';

export interface Interleave {
  /** One word for each experiment, in the order recorded, which is that of the planes. */
  names: string[];
  order: InterleaveOrder;
  /** Rows of `ser` to use, of all experiments together. */
  rows: number;
  output: 'separate';
  coefficients: number[][];
}

/** What the loops of the pulse program show. */
export interface InterleaveFound {
  proposal: Interleave;
  /** False: only the user can say whether the 2D is to be split. */
  certain: boolean;
  evidence: string;
}

export const MAX_EXPERIMENTS = 512;

export const ORDERS: { value: InterleaveOrder; label: string }[] = [
  { value: 'inner', label: 'Every row is the next experiment' },
  { value: 'middle', label: 'Every increment (two rows) is the next experiment' },
  { value: 'outer', label: 'One experiment after the other' },
];

/** `rows` cut to whole groups: two for each increment of each experiment. */
const wholeRows = (rows: number, count: number): number =>
  Math.floor(rows / (2 * count)) * 2 * count;

/** The split for another number of experiments. Names that were found or typed stay. */
export function withExperiments(
  now: Interleave,
  count: number,
  proposal: Interleave,
): Interleave {
  // One too many is enough to say so, without a list of any length.
  const length = Number.isInteger(count) ? Math.min(Math.max(count, 0), MAX_EXPERIMENTS + 1) : 0;
  const names = Array.from(
    { length },
    (_, i) => now.names[i] ?? proposal.names[i] ?? `Exp${i + 1}`,
  );
  return { ...now, names, rows: (length && wholeRows(proposal.rows, length)) || now.rows };
}

/** Complex points of the indirect axis that each experiment has. */
export const incrementsOf = ({ names, rows }: Interleave): number => rows / (2 * names.length);

/** The first rows as recorded: `NONOE 1, NOE 1, NONOE 2, NOE 2, …`. */
export function describeRows({ names, order }: Pick<Interleave, 'names' | 'order'>): string {
  const [a, b] = names;
  const rest = names.length > 2 ? '…, ' : '';
  switch (order) {
    case 'inner':
      return `${a} 1, ${b} 1, ${rest}${a} 2, ${b} 2, …`;
    case 'middle':
      return `${a} 1, ${a} 2, ${b} 1, ${b} 2, …`;
    default:
      return `all rows of ${a}, then all of ${b}${names.length > 2 ? ', …' : ''}`;
  }
}

const NAME = /^[A-Za-z0-9_+.][A-Za-z0-9_+.-]{0,23}$/;

/** What is wrong with the split of a 2D, by field path (`interleave.rows`). */
export function interleaveProblems(form: ConversionForm): Record<string, string> {
  const split = form.interleave;
  if (!split) return { interleave: 'Say whether the 2D is to be split.' };
  const problems: Record<string, string> = {};
  const count = split.names.length;
  if (count < 2 || count > MAX_EXPERIMENTS) {
    problems['interleave.names'] = `Enter a whole number from 2 to ${MAX_EXPERIMENTS}.`;
    return problems;
  }
  split.names.forEach((name, i) => {
    if (!NAME.test(name)) {
      problems[`interleave.names.${i}`] = 'Use 1 to 24 letters, digits, "_", "+", "." or "-".';
    }
  });
  if (!(Number.isInteger(split.rows) && split.rows > 0 && split.rows % (2 * count) === 0)) {
    problems['interleave.rows'] = `Enter a multiple of ${2 * count}: two rows for each increment of ${count} experiments.`;
  }
  return problems;
}

/** The order of the planes of a hetNOE, when the names of its experiments show it. */
export function hetnoeModeOf(names: string[] | undefined): '' | '0,1' | '1,0' {
  if (names?.length !== 2) return '';
  const isReference = names.map((name) => /^(no-?noe|ref(erence)?)$/i.test(name));
  const isSaturated = names.map((name) => /^(noe|sat(urated)?)$/i.test(name));
  if (isReference[0] && isSaturated[1]) return '0,1';
  return isSaturated[0] && isReference[1] ? '1,0' : '';
}
