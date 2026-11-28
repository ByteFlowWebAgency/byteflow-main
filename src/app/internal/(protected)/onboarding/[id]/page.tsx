import type { Metadata } from 'next';
import OnboardingApp from '@/components/internal-tools/onboarding/OnboardingApp';

export const metadata: Metadata = {
  title: 'Onboarding · ByteFlow Internal',
  robots: { index: false, follow: false },
};

export const dynamic = 'force-dynamic';

export default async function OnboardingDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ saved?: string; workflow?: string }>;
}) {
  const { id } = await params;
  const { saved, workflow } = await searchParams;
  return (
    <OnboardingApp
      key={id}
      onboardingId={id}
      justSaved={saved === '1'}
      workflowFailed={workflow === 'failed'}
    />
  );
}
