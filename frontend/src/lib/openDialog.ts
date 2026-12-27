/** Whether a modal dialog is open. Shortcuts of the page behind it must then do nothing. */
export const isDialogOpen = (): boolean => document.querySelector('dialog[open]') !== null;
