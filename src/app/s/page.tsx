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
        {/* Shown by CSS alone after a while: this page works before, or without, the rest of the app arriving. */}
        <div className="late-note">
          <p>ອິນເຕີເນັດຊ້າ ຫຼື ຂາດ ກວດການເຊື່ອມຕໍ່ແລ້ວລອງໃໝ່</p>
          <a className="btn primary wide" href="">
            ລອງໃໝ່
          </a>
        </div>
      </div>
    </main>
  ) : (
    <CustomerApp slug={slug} />
  );
}
