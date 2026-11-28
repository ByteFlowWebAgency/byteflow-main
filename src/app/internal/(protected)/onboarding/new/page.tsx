import type { Metadata } from 'next';
import OnboardingApp from '@/components/internal-tools/onboarding/OnboardingApp';

export const metadata: Metadata = {
  title: 'New onboarding · ByteFlow Internal',
  robots: { index: false, follow: false },
};

export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Optional ?client=<organization uuid> preselects the client (same idea as the documents
// list's ?forOrg). Anything that isn't a uuid is ignored.
export default async function NewOnboardingPage({
  searchParams,
}: {
  searchParams: Promise<{ client?: string }>;
}) {
  const { client } = await searchParams;
  return <OnboardingApp initialClientId={client && UUID_RE.test(client) ? client : undefined} />;
}
