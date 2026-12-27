import { CustomerApp } from '@/customer/app';
import '@/styles/customer.css';

// The server only sends the shell; the phone loads the shop itself, which keeps the free plan's CPU limit far away.
export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <CustomerApp slug={decodeURIComponent(slug).toLowerCase()} />;
}
