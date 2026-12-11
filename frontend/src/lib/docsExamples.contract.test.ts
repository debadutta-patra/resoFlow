/**
 * Every method example published in docs/reference/method-toml.md must survive
 * the frontend codec: parse → emit reproduces the file's own bytes.
 *
 * The examples live in docs/examples/method/ and are docs-owned (nothing comes
 * from the test fixtures). backend/tests/test_docs_method_examples.py pins the
 * same files against ChemEx and the backend emitter, so a page example cannot
 * drift from either codec.
 */
import { describe, expect, it } from 'vitest';
import { configToToml, tomlToConfig } from './methodToml';
import type { MethodConfig } from './methodConfig';

const sources = import.meta.glob('../../../docs/examples/method/*.toml', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

const base = (p: string) => p.split('/').pop()!;
const examples = Object.entries(sources).map(([path, text]) => ({ name: base(path), text }));

/** Model without generated ids (ids are per parse). */
const shape = (c: MethodConfig) =>
  JSON.parse(JSON.stringify(c, (k, v) => (k === 'id' || k === 'rolesFromStepId' ? undefined : v)));

describe('published method examples: parse → model → emit → parse', () => {
  it('covers every published example', () => {
    expect(examples.map((e) => e.name).sort()).toEqual([
      '01_minimal_default.toml',
      '02_ordered_roles.toml',
      '03_broad_rule_exceptions.toml',
      '04_selectors_constraints.toml',
      '05_multi_step.toml',
      '06_selection.toml',
      '07_grid.toml',
      '08_de.toml',
      '09_statistics_compact.toml',
      '10_statistics_expanded.toml',
      '11_v2_equivalent.toml',
      '12_chemex_method_de.toml',
    ]);
  });

  it.each(examples)('$name', ({ text }) => {
    const first = tomlToConfig(text);
    // A published example must parse fully; only comments may be left out.
    expect(first.unparsed.filter((l) => !l.trimStart().startsWith('#'))).toEqual([]);

    const out = configToToml(first.config);
    expect(out).toBe(text);

    const second = tomlToConfig(out);
    expect(second.unparsed).toEqual([]);
    expect(shape(second.config)).toEqual(shape(first.config));
    expect(configToToml(second.config)).toBe(out);
  });
});
