import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, X } from 'lucide-react';
import { copyText } from '../lib/clipboard';

interface CopyButtonProps {
  /** The text, or a function that makes it when the button is pressed. */
  text: string | (() => string);
  /** Words on the button. Without them it shows an icon only and needs an `ariaLabel`. */
  label?: string;
  ariaLabel?: string;
  title?: string;
  className?: string;
  disabled?: boolean;
  onCopied?: () => void;
}

const FEEDBACK_MS = 2000;

/** Copies a text, and shows and announces whether that worked. */
export const CopyButton: React.FC<CopyButtonProps> = ({ text, label, ariaLabel, title, className, disabled, onCopied }) => {
  const [result, setResult] = useState<'copied' | 'failed' | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const copy = async () => {
    const copied = await copyText(typeof text === 'function' ? text() : text);
    setResult(copied ? 'copied' : 'failed');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setResult(null), FEEDBACK_MS);
    if (copied) onCopied?.();
  };

  const Icon = result === 'copied' ? Check : result === 'failed' ? X : Copy;
  const message = result === 'copied' ? 'Copied' : result === 'failed' ? 'Copy failed' : '';
  return (
    <>
      <button type="button" onClick={() => void copy()} disabled={disabled} title={title} aria-label={ariaLabel} className={className}>
        <Icon className="w-3.5 h-3.5" aria-hidden="true" />
        {(label || result === 'failed') && <span>{message || label}</span>}
      </button>
      <span role="status" className="sr-only">
        {message}
      </span>
    </>
  );
};
