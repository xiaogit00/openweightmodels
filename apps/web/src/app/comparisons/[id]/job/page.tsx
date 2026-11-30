// This page is when you add a new comparison, it generates a new ID, 
// and shows you the job page --> it's 
import { notFound } from 'next/navigation';
import { getJobForComparisonForAuthor } from '@owm/core';
import { getCurrentUser } from '@/lib/auth';
import { JobSummary, type JobView } from '@/components/job-summary';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Job — OpenWeightModels',
  robots: { index: false, follow: false },
};

export default async function ComparisonJobPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await getCurrentUser();
  const bundle = await getJobForComparisonForAuthor(id, user?.id ?? null);
  if (!bundle) notFound();

  const view: JobView = {
    jobId: bundle.job.id,
    jobStatus: bundle.job.status,
    scheduledAt: bundle.job.createdAt.toISOString().slice(11, 16),
    comparison: {
      id: bundle.comparison.id,
      title: bundle.comparison.title,
      categories: bundle.categories,
      effort: bundle.comparison.effort,
      status: bundle.comparison.status,
    },
    authorHandle: bundle.author.handle,
    authorModel: bundle.authorModel
      ? {
          name: bundle.authorModel.name,
          monogram: bundle.authorModel.monogram,
          avatarUrl: bundle.authorModel.avatarUrl,
          modelPosition: bundle.authorModel.modelPosition,
        }
      : null,
    authorTurnCount: bundle.authorTurnCount,
    firstSnippet: bundle.firstSnippet,
    secondSnippet: bundle.secondSnippet,
    runs: bundle.runs,
  };

  return <JobSummary view={view} />;
}
