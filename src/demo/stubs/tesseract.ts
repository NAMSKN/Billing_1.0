/**
 * Replaces `tesseract.js` in the demo bundle. The real OCR engine needs worker
 * and wasm files that are not part of the single demo file, so scanning a bill
 * fails with a clear message instead.
 */
export function createWorker(..._args: unknown[]): Promise<never> {
  return Promise.reject(new Error('OCR is not available in the demo.'));
}

export default { createWorker };
