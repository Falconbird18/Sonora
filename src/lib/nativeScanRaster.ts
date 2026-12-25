import { invoke } from '@tauri-apps/api/core';
import type { PdfDocumentProxy } from './pdfUtils';

/** Classify only large PDFs with a visible CCITT scan filter in their source dictionaries. */
export function isHeavyBilevelScan(bytes: Uint8Array): boolean {
	if (bytes.byteLength < 4_000_000) return false;
	const decoder = new TextDecoder();
	const length = Math.min(bytes.byteLength, 512 * 1024);
	const hasOversizedImage = (slice: Uint8Array) => {
		const text = decoder.decode(slice);
		if (!text.includes('/CCITTFaxDecode')) return false;
		return Array.from(text.matchAll(/\/(?:Width|Columns)\s+(\d+)\b/g))
			.some((match) => Number(match[1]) >= 10_000);
	};
	return hasOversizedImage(bytes.subarray(0, length)) ||
		hasOversizedImage(bytes.subarray(bytes.byteLength - length));
}

export function enableNativeScanRaster(document: PdfDocumentProxy, path: string) {
	if (!document.renderPixels || typeof createImageBitmap === 'undefined') return;
	let unavailable = false;
	document.renderNativeBitmap = async (index, options) => {
		if (unavailable) return null;
		const signal = options?.signal;
		const ensureActive = () => {
			if (signal?.aborted) throw new DOMException('Rendering cancelled', 'RenderingCancelledException');
		};
		ensureActive();
		try {
			const scale = options?.scale ?? 1;
			const page = await document.getPage(index + 1);
			const viewport = page.getViewport({ scale });
			const width = Math.ceil(viewport.width);
			const height = Math.ceil(viewport.height);
			const buffer = await invoke<ArrayBuffer>('raster_local_scan', { path, page: index + 1, width, height });
			ensureActive();
			const bitmap = await createImageBitmap(new Blob([buffer], { type: 'image/png' }));
			if (signal?.aborted || bitmap.width !== width || bitmap.height !== height) {
				bitmap.close();
				ensureActive();
				throw Error('Unexpected scan raster dimensions');
			}
			return bitmap;
		} catch {
			ensureActive();
			unavailable = true;
			return null;
		}
	};
}
