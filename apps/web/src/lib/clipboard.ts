/**
 * Clipboard and download helpers. Clipboard writes happen only from user
 * gestures; a permission denial falls back to a selection UI (the caller
 * shows the text block in a selectable element).
 */
export type CopyOutcome = 'copied' | 'fallback';

/** Clipboard API is optional (insecure context, old browser, permission policy). */
export function isClipboardAvailable(): boolean {
  return typeof navigator !== 'undefined' && navigator.clipboard !== undefined;
}

export async function copyText(text: string): Promise<CopyOutcome> {
  if (typeof navigator === 'undefined' || navigator.clipboard === undefined) {
    return 'fallback';
  }
  try {
    await navigator.clipboard.writeText(text);
    return 'copied';
  } catch {
    return 'fallback';
  }
}

/** Trigger a JSON file download from a user gesture; local Blob, no network. */
export function downloadTextFile(fileName: string, text: string, mime = 'application/json'): void {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
