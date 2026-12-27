import type { Metadata } from 'next';
import { Invite } from '@/admin/invite';
import '@/styles/admin.css';

export const metadata: Metadata = { title: 'HAKMAAN' };
export default function Page() {
  return <Invite />;
}
