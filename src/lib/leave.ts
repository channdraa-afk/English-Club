import { LeaveRequest } from '../types/database';

export const PERMIT_BUCKET = 'permit-letters';
export const MAX_PERMIT_BYTES = 512 * 1024; // 500 KB

const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

/**
 * Generates a strict UUID/UUID.jpg storage path matching the Storage INSERT policy.
 */
export function buildLeavePhotoPath(meetingId: string, uniqueId: string, ext = 'jpg'): string {
  const safeExt = ['jpg', 'jpeg', 'png', 'webp'].includes(ext.toLowerCase()) ? ext.toLowerCase() : 'jpg';
  return `${meetingId}/${uniqueId}.${safeExt}`;
}

/**
 * Checks whether a leave photo has passed its 7-day post-review expiration timestamp.
 */
export function isPhotoExpired(expiresAt?: string | null, nowMs: number = Date.now()): boolean {
  if (!expiresAt) return false;
  const ts = new Date(expiresAt).getTime();
  return Number.isFinite(ts) && ts < nowMs;
}

/**
 * Enforces the rule that a pending online leave request can only be approved after download.
 */
export function canApproveLeave(req: Pick<LeaveRequest, 'status' | 'downloaded_at'>): boolean {
  return req.status === 'pending' && Boolean(req.downloaded_at);
}

/**
 * Compresses a selected image file in-browser via native <canvas> (max 1200px, JPEG q=0.65 -> ~80-150 KB).
 */
export async function compressPermitImage(file: File): Promise<Blob> {
  if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
    throw new Error('Format file wajib JPG, PNG, atau WebP.');
  }

  const bitmap = await createImageBitmap(file);
  const maxWidth = 1200;
  const scale = bitmap.width > maxWidth ? maxWidth / bitmap.width : 1;
  const targetWidth = Math.max(1, Math.round(bitmap.width * scale));
  const targetHeight = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    throw new Error('Browser tidak mendukung kompresi gambar.');
  }
  ctx.drawImage(bitmap, 0, 0, targetWidth, targetHeight);
  bitmap.close();

  const qualitySteps = [0.65, 0.5, 0.35];
  for (const quality of qualitySteps) {
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', quality)
    );
    if (blob && blob.size <= MAX_PERMIT_BYTES) {
      return blob;
    }
  }

  throw new Error('Ukuran foto masih di atas 500 KB setelah dikompres. Coba foto ulang lebih jelas.');
}

/**
 * Deletes expired permit photos (> 7 days post-review) and replaced rejected-upload photos from private Storage.
 */
export async function cleanupExpiredLeavePhotos(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  client: any,
  requests: LeaveRequest[],
  nowMs: number = Date.now()
): Promise<{ expiredIds: string[]; replacedIds: string[] }> {
  const expired = requests.filter((r) => r.photo_path && isPhotoExpired(r.photo_expires_at, nowMs));
  const withReplaced = requests.filter(
    (r) => Array.isArray(r.replaced_photo_paths) && r.replaced_photo_paths.length > 0
  );

  if (expired.length === 0 && withReplaced.length === 0) {
    return { expiredIds: [], replacedIds: [] };
  }

  const paths = Array.from(
    new Set([
      ...expired.map((r) => r.photo_path as string),
      ...withReplaced.flatMap((r) => r.replaced_photo_paths || []),
    ])
  );
  const expiredIds = expired.map((r) => r.id);
  const replacedIds = withReplaced.map((r) => r.id);

  const { error: rmErr } = await client.storage.from(PERMIT_BUCKET).remove(paths);
  if (rmErr) {
    console.warn('Could not delete expired permit photos:', rmErr);
    return { expiredIds: [], replacedIds: [] };
  }

  const { error: rpcErr } = await client.rpc('clear_expired_leave_photos', {
    p_request_ids: expiredIds,
    p_replaced_ids: replacedIds,
  });
  if (rpcErr) {
    console.warn('Could not clear expired photo references:', rpcErr);
    return { expiredIds: [], replacedIds: [] };
  }

  return { expiredIds, replacedIds };
}
