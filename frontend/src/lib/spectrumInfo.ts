/** What the user tells about a spectrum: the form's values, what is still missing, and the request that saves them. */

export type PathField = 'file_path' | 'peaklist_path' | 'vclist_path' | 'vdlist_path' | 'f3list_path' | 'results_json_path';
export type NumberField = 'b0' | 'temperature' | 'delay' | 't_relax' | 'b1' | 'carrier';
export type SpectrumForm = Record<PathField | 'experiment_type' | 'hetnoe_mode', string> & Record<NumberField, string>;

/** A spectrum as the server gives it. */
export interface SpectrumRecord extends Partial<Record<PathField | 'experiment_type' | 'hetnoe_mode', string | null>>, Partial<Record<NumberField, number | null>>,
  Partial<Record<`${PathField}_exists`, boolean | null>> {
  spectrum_uuid: string;
  name: string;
  is_fitted?: boolean;
  has_backup?: boolean;
  processing_run_uuid?: string | null;
  peaktable_json_path?: string | null;
  excluded_residues?: string[] | null;
  x_shift_offset?: number | null;
  y_shift_offset?: number | null;
}

export const EXPERIMENT_TYPES = ['T1', 'T2', 'hetNOE', 'CPMG-RD', 'CPMG', 'CEST'];

const TEXT_FIELDS = ['file_path', 'results_json_path', 'experiment_type', 'peaklist_path', 'vclist_path', 'vdlist_path', 'f3list_path', 'hetnoe_mode'] as const;
const NUMBER_FIELDS: NumberField[] = ['b0', 'temperature', 'delay', 't_relax', 'b1', 'carrier'];

export const isCpmg = (type?: string | null) => type === 'CPMG' || type === 'CPMG-RD';

export function formOf(spectrum: Partial<SpectrumRecord>): SpectrumForm {
  return Object.fromEntries([
    ...TEXT_FIELDS.map(field => [field, spectrum[field] || '']),
    ...NUMBER_FIELDS.map(field => [field, spectrum[field] == null ? '' : String(spectrum[field])]),
  ]) as SpectrumForm;
}

/** False for text that is no number and cannot become one by typing on. */
export const canBeNumber = (text: string) => ['', '-', '.', '-.'].includes(text) || !isNaN(Number(text));

/** Fields whose text is not a number. */
export const invalidNumbers = (form: SpectrumForm): NumberField[] => NUMBER_FIELDS.filter(field => !canBeNumber(form[field]));

/** The first thing that spectra of this type need and this one does not have. */
export function missingInfo(form: SpectrumForm): string | null {
  const has = (field: PathField | NumberField) => form[field].trim() !== '';
  switch (form.experiment_type) {
    case 'T1':
      return has('vdlist_path') ? null : 'VD List Path is required for T1 experiment type.';
    case 'T2':
      if (!has('vclist_path')) return 'VC List Path is required for T2 experiment type.';
      return has('delay') ? null : 'Delay parameter is required for T2 experiment type.';
    case 'hetNOE':
      return form.hetnoe_mode ? null : 'hetNOE sequence mode is required.';
    case 'CPMG':
    case 'CPMG-RD':
      if (!has('vclist_path') && !has('vdlist_path')) {
        return 'Either VC List Path (cycle counts) or VD List Path (frequencies/delays) is required for CPMG.';
      }
      return has('t_relax') ? null : 'T-Relax parameter is required for CPMG.';
    case 'CEST':
      if (!has('f3list_path')) return 'F3 List Path is required for CEST.';
      return has('b1') ? null : 'B1 parameter is required for CEST.';
    default:
      return null;
  }
}

/** Body of the request that saves the form. */
export function infoPayload(form: SpectrumForm) {
  const numbers = NUMBER_FIELDS.map(field => {
    const value = parseFloat(form[field]);
    return [field, Number.isNaN(value) ? null : value];
  });
  return {
    ...form,
    file_path: form.file_path.trim() || undefined,
    results_json_path: form.results_json_path.trim() || null,
    ...(Object.fromEntries(numbers) as Record<NumberField, number | null>),
  };
}

/** The end of a path, which tells spectra apart, with the long ids of folders cut short. */
export function shortPath(path: string, parts = 3): string {
  const segments = path.split('/').filter(Boolean);
  if (segments.length <= parts) return path;
  const end = segments.slice(-parts).map(name => (/^[\da-f-]{32,}$/i.test(name) ? `${name.slice(0, 8)}…` : name));
  return `…/${end.join('/')}`;
}
