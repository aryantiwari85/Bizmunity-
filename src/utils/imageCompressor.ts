/**
 * Compresses an image (File or base64 data URL) using HTML Canvas
 * Returns a compact base64 data URL string
 */
export async function compressImage(
  fileOrDataUrl: File | string,
  maxWidth: number = 800,
  maxHeight: number = 800,
  quality: number = 0.8
): Promise<string> {
  return new Promise((resolve, reject) => {
    const processImageSource = (src: string) => {
      const img = new Image();
      img.onload = () => {
        let width = img.width;
        let height = img.height;

        if (width > height) {
          if (width > maxWidth) {
            height = Math.round((height * maxWidth) / width);
            width = maxWidth;
          }
        } else {
          if (height > maxHeight) {
            width = Math.round((width * maxHeight) / height);
            height = maxHeight;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(src);
          return;
        }

        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        resolve(dataUrl);
      };
      img.onerror = reject;
      img.src = src;
    };

    if (typeof fileOrDataUrl === 'string') {
      processImageSource(fileOrDataUrl);
    } else {
      const reader = new FileReader();
      reader.onload = (e) => {
        processImageSource(e.target?.result as string);
      };
      reader.onerror = reject;
      reader.readAsDataURL(fileOrDataUrl);
    }
  });
}

export const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB before compression
// v3.3.0: post photos are compressed on the phone (max 1600 px) before upload, so big camera photos are fine.
export const MAX_POST_PHOTO_BYTES = 25 * 1024 * 1024;

/** Returns an error message, or null when the file is an allowed image under the size limit. */
export function validateImageFile(file: File, maxBytes: number = MAX_IMAGE_BYTES): string | null {
  if (!ALLOWED_IMAGE_TYPES.includes(file.type)) return 'Only JPG, PNG or WebP images are allowed.';
  if (file.size > maxBytes) return `Each image must be ${Math.round(maxBytes / 1024 / 1024)} MB or smaller.`;
  return null;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

/**
 * Compresses an image to JPEG with its longest side at most `maxSide` pixels.
 * Returns the blob plus the final width/height (used for the carousel aspect ratio).
 */
export async function compressImageToBlob(
  file: File | Blob | string,
  maxSide = 1600,
  quality = 0.82
): Promise<{ blob: Blob; width: number; height: number }> {
  let src: string;
  let revoke = false;
  if (typeof file === 'string') {
    src = file;
  } else {
    src = URL.createObjectURL(file);
    revoke = true;
  }
  try {
    const img = await loadImage(src);
    let width = img.naturalWidth || img.width;
    let height = img.naturalHeight || img.height;
    const scale = Math.min(1, maxSide / Math.max(width, height));
    width = Math.max(1, Math.round(width * scale));
    height = Math.max(1, Math.round(height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas not available');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    const blob: Blob = await new Promise((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Compression failed'))), 'image/jpeg', quality)
    );
    return { blob, width, height };
  } finally {
    if (revoke) URL.revokeObjectURL(src);
  }
}

export function blobToDataUrlSafe(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

/**
 * v3.3.0 upload prep: the photo that is uploaded (longest side max 1600 px, JPEG ~0.8) and a
 * 480 px thumbnail for the feed grid. Runs inside the upload queue, one photo per slot.
 */
export async function prepareForUpload(original: Blob, opts?: { editorExport?: boolean }): Promise<{ full: Blob; thumb: Blob; width: number; height: number }> {
  // v3.5.0: photos exported by the Post Editor are already flattened JPEGs at the exact ratio size
  // (1080x1350, 1080x1920 or 1920x1080, ~85%) — upload them as they are, never resized or cropped.
  if (opts?.editorExport || isEditorExport(original)) {
    const url = URL.createObjectURL(original);
    try {
      const img = await loadImage(url);
      const thumb = await compressImageToBlob(original, 480, 0.75);
      return { full: original, thumb: thumb.blob, width: img.naturalWidth, height: img.naturalHeight };
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  const full = await compressImageToBlob(original, 1600, 0.8);
  const thumb = await compressImageToBlob(full.blob, 480, 0.75);
  return { full: full.blob, thumb: thumb.blob, width: full.width, height: full.height };
}

/** v3.5.0: files made by the Post Editor's export are named "bz-edit-<ratio>-<n>.jpg". */
export const EDITOR_EXPORT_PREFIX = 'bz-edit-';
export function isEditorExport(b: Blob): boolean {
  const name = (b as File).name;
  return typeof name === 'string' && name.startsWith(EDITOR_EXPORT_PREFIX) && b.type === 'image/jpeg';
}
