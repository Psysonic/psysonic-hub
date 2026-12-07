/**
 * Copies text to the clipboard. Over plain http (no clipboard API) the text of `field` (an input, or any
 * element that shows the text) is selected and copied the old way. Returns whether it worked.
 */
export async function copyText(text: string, field?: HTMLElement | null): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall back to selecting the field */
  }

  if (!field) return false;

  if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) {
    field.focus();
    field.select();
  } else {
    const range = document.createRange();
    range.selectNodeContents(field);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  }

  return document.execCommand('copy');
}
