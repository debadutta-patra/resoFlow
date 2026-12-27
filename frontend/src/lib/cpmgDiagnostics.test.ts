import { describe, expect, it } from 'vitest';
import { evaluateCpmgDiagnostics } from './cpmgDiagnostics';

const codes = (fields: number) => evaluateCpmgDiagnostics({}, {}, fields).warnings.map(warning => warning.code);

describe('the number of static fields', () => {
  it('warns about a single one', () => {
    expect(codes(1)).toContain('SINGLE_FIELD');
    expect(codes(2)).not.toContain('SINGLE_FIELD');
  });

  it('says nothing while the setup is still being read', () => {
    expect(codes(0)).not.toContain('SINGLE_FIELD');
  });
});
