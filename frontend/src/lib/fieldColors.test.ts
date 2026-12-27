import { describe, expect, it } from 'vitest';
import { FIELD_COLORS, fieldColorsFor, fieldLabel, STATE_A_COLOR, STATE_B_COLOR, staticFieldOf } from './fieldColors';

describe('field colours', () => {
  it('never give a series the colour of a state', () => {
    expect(FIELD_COLORS).not.toContain(STATE_A_COLOR);
    expect(FIELD_COLORS).not.toContain(STATE_B_COLOR);
  });

  it('go by the order of the labels, below what the user chose', () => {
    expect(fieldColorsFor(['500mhz', '800mhz'], { '800mhz': '#123456', gone: '#000000' })).toEqual({
      '500mhz': FIELD_COLORS[0],
      '800mhz': '#123456',
    });
    const many = fieldColorsFor(['a', 'b', 'c', 'd', 'e', 'f']);
    expect(many.f).toBe(many.a);
  });
});

describe('field labels', () => {
  it.each([
    ['500mhz', '500 MHz', 500],
    ['600.0MHz', '600 MHz', 600],
    ['600.26 MHz', '600.26 MHz', 600],
    ['CPMG 800 MHz', 'CPMG 800 MHz', 800],
    ['28.2 Hz', '28.2 Hz', null],
    ['Exp 1', 'Exp 1', null],
  ])('reads %s', (label, shown, field) => {
    expect(fieldLabel(label)).toBe(shown);
    expect(staticFieldOf(label)).toBe(field);
  });
});
