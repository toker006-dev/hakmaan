import { addShop } from './add-shop';
import { acceptInvite } from './invite';
import { uploadPicture } from './pictures';
import { changeOwner, deleteShop } from './shop';
import { fail } from './supabase';

type Env = { ASSETS: { fetch(request: Request | URL): Promise<Response> } };

/**
 * Pages are plain files that Cloudflare sends without running this code, so they never meet the CPU limit of the free plan.
 * Only shop links (one file for every shop) and work that needs the secret key come here.
 */
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/s/')) return env.ASSETS.fetch(new URL('/s', url));
    try {
      return await api(request, url.pathname);
    } catch (e) {
      console.error(e instanceof Error ? e.message : 'unknown');
      return fail('unknown', 502);
    }
  },
};

async function api(request: Request, path: string): Promise<Response> {
  const shop = path.match(/^\/api\/admin\/shops\/([0-9a-f-]{36})$/)?.[1];
  switch (`${request.method} ${shop ? '/api/admin/shops/:id' : path}`) {
    case 'POST /api/pictures':
      return uploadPicture(request);
    case 'POST /api/invite':
      return acceptInvite(request);
    case 'POST /api/admin/shops':
      return addShop(request);
    case 'PUT /api/admin/shops/:id':
      return changeOwner(request, shop!);
    case 'DELETE /api/admin/shops/:id':
      return deleteShop(request, shop!);
    default:
      return fail('not_found', 404);
  }
}
