import { imageUrl } from '@/lib/menu';
import { Icon } from './icon';

/** A dish or logo. Without a picture it shows a quiet placeholder. */
export function Picture({ path, className = 'pic', empty = 'utensils' }: { path: string | null | undefined; className?: string; empty?: 'utensils' | 'store' }) {
  if (!path)
    return (
      <span className={`${className} nopic`}>
        <Icon name={empty} />
      </span>
    );
  // eslint-disable-next-line @next/next/no-img-element -- pictures are already small; the free plan has no resizing
  return <img className={path.endsWith('.svg') ? `${className} drawn` : className} alt="" src={imageUrl(path)} loading="lazy" decoding="async" />;
}
