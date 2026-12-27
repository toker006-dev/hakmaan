import type { Metadata } from 'next';
import { AdminApp } from '@/admin/app';
import '@/styles/admin.css';

export const metadata: Metadata = { title: 'HAKMAAN Admin' };
export default function Page() {
  return <AdminApp />;
}
