import type { Metadata } from 'next';
import OnboardingApp from '@/components/internal-tools/onboarding/OnboardingApp';
import { getCurrentInternalUser } from '@/lib/internal-tools/auth/server';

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
  // The layout already gated the session; this only names the viewer for the plan's audit
  // log entries (approval itself is stamped server-side by the approval route).
  const user = await getCurrentInternalUser();
  return (
    <OnboardingApp
      key={id}
      onboardingId={id}
      justSaved={saved === '1'}
      workflowFailed={workflow === 'failed'}
      viewerEmail={user?.email ?? undefined}
    />
  );
}
