import { ApiError, OfflineError } from '@/lib/api';
import { deviceKey, sessionKey } from './device';

/** Cuts the picture to fit, makes it small, and stores it. Returns its path. */
export async function upload(file: File, width: number, height: number): Promise<string> {
  let picture: ImageBitmap;
  try {
    picture = await createImageBitmap(file);
  } catch {
    throw new ApiError('bad_image');
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const x = canvas.getContext('2d')!;
  const scale = Math.max(width / picture.width, height / picture.height);
  x.fillStyle = '#ffffff';
  x.fillRect(0, 0, width, height);
  x.imageSmoothingQuality = 'high';
  x.drawImage(picture, (width - picture.width * scale) / 2, (height - picture.height * scale) / 2, picture.width * scale, picture.height * scale);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.82));
  if (!blob) throw new ApiError('bad_image');
  let response: Response;
  try {
    response = await fetch('/api/pictures', { method: 'POST', headers: { 'x-device': deviceKey(), 'x-session': sessionKey(), 'content-type': 'image/jpeg' }, body: blob });
  } catch {
    throw new OfflineError('pictures');
  }
  const answer = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(answer?.message ?? 'unknown');
  return answer.path;
}
