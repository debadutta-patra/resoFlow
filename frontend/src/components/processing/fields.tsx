/** The inputs of the processing forms. All take their value and report the new one. */
import React, { useId, useState } from 'react';
import { numericDraftOf, parseNumericDraft } from '../../lib/numericDraft';

const INPUT =
  'w-full min-w-0 px-2.5 py-1.5 bg-white dark:bg-slate-900 border rounded-lg text-sm text-slate-900 dark:text-slate-200 focus:outline-none focus:ring-2 disabled:opacity-60';
const FINE = 'border-slate-300 dark:border-slate-600 focus:ring-blue-500 dark:focus:ring-indigo-500';
const WRONG = 'border-red-500 focus:ring-red-500';

export const PRIMARY_BUTTON =
  'inline-flex items-center justify-center px-4 py-2 bg-blue-600 hover:bg-blue-700 dark:bg-indigo-600 dark:hover:bg-indigo-700 text-white text-sm font-medium rounded-lg transition-colors shadow-sm disabled:opacity-60 disabled:cursor-not-allowed';
export const SECONDARY_BUTTON =
  'inline-flex items-center justify-center px-3 py-1.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-200 text-sm font-medium rounded-lg transition-colors disabled:opacity-60 disabled:cursor-not-allowed';

interface FieldProps {
  label: string;
  hint?: string;
  problem?: string;
  /** Keeps the label for screen readers only, where a heading already names the column. */
  hideLabel?: boolean;
}

function Field({
  id,
  label,
  hint,
  problem,
  hideLabel,
  children,
}: FieldProps & { id: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <label
        htmlFor={id}
        className={
          hideLabel
            ? 'sr-only'
            : 'block text-xs font-medium text-slate-900 dark:text-slate-200 mb-1'
        }
      >
        {label}
      </label>
      {children}
      {problem ? (
        <p id={`${id}-note`} className="mt-1 text-xs text-red-700 dark:text-red-500">
          {problem}
        </p>
      ) : hint ? (
        <p id={`${id}-note`} className="mt-1 text-xs text-slate-900 dark:text-slate-200">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

const describedBy = (id: string, { hint, problem }: FieldProps) => ({
  'aria-describedby': hint || problem ? `${id}-note` : undefined,
  'aria-invalid': problem ? true : undefined,
});

export function TextField({
  value,
  onChange,
  placeholder,
  suggestions,
  ...field
}: FieldProps & {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  suggestions?: string[];
}) {
  const id = useId();
  return (
    <Field id={id} {...field}>
      <input
        id={id}
        type="text"
        value={value}
        placeholder={placeholder}
        list={suggestions ? `${id}-list` : undefined}
        onChange={(e) => onChange(e.target.value)}
        className={`${INPUT} ${field.problem ? WRONG : FINE}`}
        {...describedBy(id, field)}
      />
      {suggestions && (
        <datalist id={`${id}-list`}>
          {suggestions.map((text) => (
            <option key={text} value={text} />
          ))}
        </datalist>
      )}
    </Field>
  );
}

/** A number, typed as text. Empty is reported as `undefined`, anything else as NaN. */
export function NumberField({
  value,
  onChange,
  placeholder,
  suggestions,
  ...field
}: FieldProps & {
  value: number | null | undefined;
  onChange: (value: number | undefined) => void;
  placeholder?: string;
  suggestions?: { value: number; source: string }[];
}) {
  const id = useId();
  const [draft, setDraft] = useState(numericDraftOf(value));
  // The text stays as typed ("4.70") for as long as it still means the value.
  const text = Object.is(parseNumericDraft(draft), value ?? undefined)
    ? draft
    : numericDraftOf(value);
  return (
    <Field id={id} {...field}>
      <input
        id={id}
        type="text"
        inputMode="decimal"
        value={text}
        placeholder={placeholder}
        list={suggestions?.length ? `${id}-list` : undefined}
        onChange={(e) => {
          setDraft(e.target.value);
          onChange(parseNumericDraft(e.target.value));
        }}
        className={`${INPUT} tabular-nums ${field.problem ? WRONG : FINE}`}
        {...describedBy(id, field)}
      />
      {!!suggestions?.length && (
        <datalist id={`${id}-list`}>
          {suggestions.map((s) => (
            <option key={`${s.value} ${s.source}`} value={String(s.value)}>
              {s.source}
            </option>
          ))}
        </datalist>
      )}
    </Field>
  );
}

export function SelectField({
  value,
  onChange,
  options,
  ...field
}: FieldProps & {
  value: string;
  onChange: (value: string) => void;
  options: readonly (string | { value: string; label: string })[];
}) {
  const id = useId();
  return (
    <Field id={id} {...field}>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`${INPUT} ${field.problem ? WRONG : FINE}`}
        {...describedBy(id, field)}
      >
        {options.map((option) => {
          const { value: v, label } =
            typeof option === 'string' ? { value: option, label: option } : option;
          return (
            <option key={v} value={v}>
              {label}
            </option>
          );
        })}
      </select>
    </Field>
  );
}

export function CheckField({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label
      className="inline-flex items-center gap-2 text-sm text-slate-900 dark:text-slate-200"
      title={hint}
    >
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 rounded border-slate-300 dark:border-slate-600 accent-blue-600 dark:accent-indigo-500"
      />
      {label}
    </label>
  );
}

export function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="min-w-0 space-y-3">
      <legend className="text-sm font-semibold text-slate-900 dark:text-white mb-2">{title}</legend>
      {children}
    </fieldset>
  );
}

/** Settings that rarely need a change. */
export function More({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <details>
      <summary className="cursor-pointer text-sm font-medium text-blue-700 dark:text-indigo-500">
        {title}
      </summary>
      <div className="mt-3 space-y-3">{children}</div>
    </details>
  );
}

/** The button of a form, in reach however far the form is scrolled. */
export function SubmitBar({ children }: { children: React.ReactNode }) {
  return (
    <div className="sticky -bottom-4 -mx-4 -mb-4 px-4 py-3 bg-white dark:bg-slate-800 border-t border-slate-200 dark:border-slate-700">
      {children}
    </div>
  );
}

const NOTICE = {
  error: 'bg-red-50 dark:bg-red-900/30 border-red-200 dark:border-red-800 text-red-700 dark:text-red-500',
  warning:
    'bg-amber-50 dark:bg-amber-900/20 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-500',
  info: 'bg-slate-50 dark:bg-slate-900/40 border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-200',
};

export function Notice({
  tone,
  children,
}: {
  tone: keyof typeof NOTICE;
  children: React.ReactNode;
}) {
  return (
    <div
      role={tone === 'error' ? 'alert' : undefined}
      className={`p-3 border rounded-lg text-sm whitespace-pre-line break-words ${NOTICE[tone]}`}
    >
      {children}
    </div>
  );
}
