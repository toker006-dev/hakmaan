'use client';

import { useEffect, useState } from 'react';
import { CustomerApp } from '@/customer/app';
import '@/styles/customer.css';

/** One page for every shop: the name comes from the address, and the phone loads the shop itself. */
export default function Page() {
  const [slug, setSlug] = useState<string>();
  useEffect(() => {
    try {
      setSlug(decodeURIComponent(location.pathname.split('/')[2] ?? '').toLowerCase());
    } catch {
      setSlug('');
    }
  }, []);
  return slug === undefined ? (
    <main id="app">
      <div className="mid">
        <div className="spin" role="status" aria-label="ກຳລັງໂຫຼດ" />
      </div>
    </main>
  ) : (
    <CustomerApp slug={slug} />
  );
}
