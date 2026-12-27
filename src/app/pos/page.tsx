import type { Metadata } from 'next';
import { PosApp } from '@/pos/app';
import '@/styles/pos.css';

export const metadata: Metadata = { title: 'HAKMAAN POS' };
export default function Page() {
  return <PosApp />;
}
