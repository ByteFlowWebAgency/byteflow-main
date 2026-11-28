import type { Metadata } from 'next';
import OnboardingListApp from '@/components/internal-tools/onboarding/OnboardingListApp';

export const metadata: Metadata = {
  title: 'Onboarding · ByteFlow Internal',
  robots: { index: false, follow: false },
};

// Session-gated internal tool — always render per-request, never prerender.
export const dynamic = 'force-dynamic';

export default function OnboardingPage() {
  return <OnboardingListApp />;
}
