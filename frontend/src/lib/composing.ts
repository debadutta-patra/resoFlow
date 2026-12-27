import type { KeyboardEvent } from 'react';

/**
 * True while an input method (Chinese, Japanese, Korean, dead keys) is still composing: Enter then accepts
 * the text and Escape drops it, so neither is meant for the field. Safari reports the closing Enter
 * after the composition has ended, but with key code 229.
 */
export const isComposing = (e: KeyboardEvent): boolean => e.nativeEvent.isComposing || e.keyCode === 229;
