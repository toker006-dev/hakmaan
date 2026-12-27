import { fail, putPicture, removePictures, rpcAs } from './supabase';

const MAX = 500_000;

/** A shop owner uploads one picture. The database checks who it is and decides the file name. */
export async function uploadPicture(request: Request) {
  if (Number(request.headers.get('content-length') ?? 0) > MAX) return fail('bad_image');
  const body = await request.arrayBuffer();
  const [a, b, c] = new Uint8Array(body.slice(0, 3));
  if (body.byteLength > MAX || a !== 0xff || b !== 0xd8 || c !== 0xff) return fail('bad_image');

  const target = await rpcAs<{ path: string; unused: string[] }>('pos_upload_target', {
    p_device: request.headers.get('x-device') ?? '',
    p_session: request.headers.get('x-session') ?? '',
  });
  if (target.error) return target.error;
  const saved = await putPicture(target.data.path, body);
  if (!saved.ok) return fail('upload_failed', 502);
  if (target.data.unused.length) await removePictures(target.data.unused); // pictures nobody uses any more
  return Response.json({ path: target.data.path });
}
