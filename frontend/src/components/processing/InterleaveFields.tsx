/** Which experiments the rows of a 2D belong to. spex reads it from the pulse program. */
import {
  ORDERS,
  describeRows,
  incrementsOf,
  withExperiments,
  type Interleave,
  type InterleaveFound,
  type InterleaveOrder,
} from '../../lib/interleave';
import type { Problems } from '../../lib/processing';
import { CheckField, Group, Notice, NumberField, SelectField, TextField } from './fields';

interface Props {
  split: Interleave | null;
  found: InterleaveFound;
  onChange: (split: Interleave | null) => void;
  problems: Problems;
}

/** More names than this are left as they are: nobody types a name for each delay of a series. */
const MOST_NAMES = 12;

export default function InterleaveFields({ split, found, onChange, problems }: Props) {
  const { proposal, certain, evidence } = found;
  const set = (patch: Partial<Interleave>) => split && onChange({ ...split, ...patch });
  const count = split?.names.length ?? 0;
  return (
    <Group title="Experiments in this 2D">
      {certain ? (
        <Notice tone="info">
          The pulse program records several experiments in turn. Each becomes a plane, in the
          order below. {evidence}
        </Notice>
      ) : (
        <Notice tone="warning">
          <p className="mb-2">
            This 2D may hold several experiments, but its pulse program does not show it clearly.
            If it does, check how the rows are split. A 2D of one experiment cannot be used here.
          </p>
          <p className="mb-2">{evidence}</p>
          <CheckField
            label="It holds several experiments"
            checked={split !== null}
            onChange={(checked) => onChange(checked ? proposal : null)}
          />
        </Notice>
      )}
      {split && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <NumberField
              label="Number of experiments"
              value={count || undefined}
              problem={problems['interleave.names']}
              onChange={(value) => onChange(withExperiments(split, value ?? NaN, proposal))}
            />
            <NumberField
              label="Rows to split"
              value={split.rows}
              problem={problems['interleave.rows']}
              hint={
                count > 0 && !problems['interleave.rows']
                  ? `${incrementsOf(split)} complex points for each experiment`
                  : undefined
              }
              onChange={(value) => set({ rows: value ?? NaN })}
            />
            {count <= MOST_NAMES &&
              split.names.map((name, i) => (
                <TextField
                  key={i}
                  label={`Plane ${i + 1}`}
                  value={name}
                  problem={problems[`interleave.names.${i}`]}
                  onChange={(text) =>
                    set({ names: split.names.map((old, k) => (k === i ? text : old)) })
                  }
                />
              ))}
          </div>
          <SelectField
            label="Order of the rows"
            value={split.order}
            options={ORDERS}
            hint={count >= 2 ? describeRows(split) : undefined}
            onChange={(order) => set({ order: order as InterleaveOrder })}
          />
        </>
      )}
    </Group>
  );
}
