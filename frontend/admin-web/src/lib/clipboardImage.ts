const DIRECT_UPLOAD_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
]);

export const MAX_UPLOAD_IMAGE_BYTES = Math.floor(2.4 * 1024 * 1024);

/**
 * Extract an image File/Blob or embedded image URL from a clipboard or drag-drop DataTransfer.
 */
export function extractImageFromDataTransfer(
  dt: DataTransfer | null | undefined,
  options: { allowHtmlImg?: boolean } = {}
): { kind: 'file'; file: File } | { kind: 'url'; url: string } | null {
  if (!dt) return null;

  const items = dt.items ? Array.from(dt.items) : [];
  for (const item of items) {
    if (item.type && item.type.toLowerCase().startsWith('image/')) {
      const file = item.getAsFile();
      if (file) {
        return { kind: 'file', file };
      }
    }
  }

  const files = dt.files ? Array.from(dt.files) : [];
  for (const file of files) {
    if (file.type && file.type.toLowerCase().startsWith('image/')) {
      return { kind: 'file', file };
    }
    if (/\.(png|jpe?g|webp|gif|bmp)$/i.test(file.name || '')) {
      return { kind: 'file', file };
    }
  }

  if (options.allowHtmlImg) {
    try {
      const html = dt.getData('text/html') || '';
      const imgMatch = html.match(/<img[^>]+src=["']([^"']+)["']/i);
      const src = imgMatch?.[1]?.trim();
      if (src) {
        if (src.startsWith('data:image/')) {
          const file = dataUrlToFile(src, 'pasted-image.png');
          if (file) return { kind: 'file', file };
        }
        if (/^https?:\/\//i.test(src)) {
          return { kind: 'url', url: src };
        }
      }
    } catch {
      // Ignore restricted DataTransfer HTML access
    }
  }

  return null;
}

/**
 * Convert a base64 image data URL into a File object.
 */
export function dataUrlToFile(dataUrl: string, filename = 'pasted-image.png'): File | null {
  const match = dataUrl.match(/^data:([^;]+);base64,([\s\S]+)$/);
  if (!match) return null;
  const mime = match[1].toLowerCase();
  const binary = atob(match[2].replace(/\s+/g, ''));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const ext = mime.split('/')[1]?.replace('jpeg', 'jpg') || 'png';
  const normalizedName = filename.includes('.') ? filename : `${filename}.${ext}`;
  return new File([bytes], normalizedName, { type: mime });
}

function readFileAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });
}

function estimateDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return dataUrl.length;
  const base64 = dataUrl.slice(commaIdx + 1);
  return Math.floor((base64.length * 3) / 4);
}

/**
 * Read an uploaded/pasted image file as a base64 data URL, resizing/compressing on a canvas
 * when needed to fit the backend 2.5 MB limit and supported MIME formats.
 */
export async function prepareImageForUpload(
  file: File
): Promise<{ dataUrl: string; filename: string }> {
  const mime = (file.type || 'image/png').toLowerCase();
  const baseName = file.name && file.name.trim() ? file.name.trim() : 'pasted-image.png';

  if (DIRECT_UPLOAD_MIMES.has(mime) && file.size > 0 && file.size <= MAX_UPLOAD_IMAGE_BYTES) {
    const dataUrl = await readFileAsDataUrl(file);
    return { dataUrl, filename: baseName };
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  if (DIRECT_UPLOAD_MIMES.has(mime) && estimateDataUrlBytes(rawDataUrl) <= MAX_UPLOAD_IMAGE_BYTES) {
    return { dataUrl: rawDataUrl, filename: baseName };
  }

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Unsupported or corrupted image format.'));
    el.src = rawDataUrl;
  });

  const maxDim = 1920;
  let width = img.naturalWidth || img.width || 800;
  let height = img.naturalHeight || img.height || 600;
  if (width > maxDim || height > maxDim) {
    const scale = maxDim / Math.max(width, height);
    width = Math.max(1, Math.round(width * scale));
    height = Math.max(1, Math.round(height * scale));
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { dataUrl: rawDataUrl, filename: baseName };
  }
  ctx.drawImage(img, 0, 0, width, height);

  for (const quality of [0.92, 0.82, 0.72, 0.6]) {
    const compressed = canvas.toDataURL('image/webp', quality);
    if (compressed.startsWith('data:image/webp') && estimateDataUrlBytes(compressed) <= MAX_UPLOAD_IMAGE_BYTES) {
      return {
        dataUrl: compressed,
        filename: baseName.replace(/\.[^.]+$/, '') + '.webp',
      };
    }
  }

  const fallbackJpeg = canvas.toDataURL('image/jpeg', 0.75);
  return {
    dataUrl: fallbackJpeg,
    filename: baseName.replace(/\.[^.]+$/, '') + '.jpg',
  };
}
