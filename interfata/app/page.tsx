import type { Metadata } from 'next';
import Panou from '@/components/Panou';

export const metadata: Metadata = { title: 'Acasă' };

export default function HomePage() {
  return <Panou />;
}
