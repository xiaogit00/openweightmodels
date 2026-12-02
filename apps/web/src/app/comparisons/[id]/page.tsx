import { notFound } from 'next/navigation';
import {
  cardModelFromRow,
  getAnnotationViews,
  getCommentViews,
  getComparisonForViewer,
  getModels,
  resolveMaxModels,
} from '@owm/core';
import { getCurrentUser } from '@/lib/auth';
import { toComparisonResponseViews } from '@/lib/comparison-responses';
import { ComparisonView } from '@/components/comparison-view';

export const dynamic = 'force-dynamic';

export default async function ComparisonPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const user = await getCurrentUser();
  const bundle = await getComparisonForViewer(
    id,
    user?.id ?? null,
    user?.role === 'admin',
  );
  if (!bundle) notFound();

  const [annotations, comments, models] = await Promise.all([
    getAnnotationViews(id, user?.id ?? null),
    getCommentViews(id, user?.id ?? null),
    getModels(),
  ]);

  const firstParam = (value: string | string[] | undefined) =>
    (Array.isArray(value) ? value[0] : value) ?? null;
  const leftParam = firstParam(query.l);
  const rightParam = firstParam(query.r);
  const modelParam = firstParam(query.model);
  const annParam = firstParam(query.annotations);

  return (
    <ComparisonView
      comparison={{
        id: bundle.comparison.id,
        title: bundle.comparison.title,
        prompt: bundle.comparison.prompt,
        categories: bundle.categories,
        effort: bundle.comparison.effort,
        status: bundle.comparison.status,
        createdAt: bundle.comparison.createdAt.toISOString(),
        publishedAt: bundle.comparison.publishedAt?.toISOString() ?? null,
        authorId: bundle.comparison.authorId,
      }}
      author={bundle.author}
      authorModel={bundle.authorModel ? cardModelFromRow(bundle.authorModel) : null}
      responses={toComparisonResponseViews(bundle)}
      annotations={annotations}
      comments={comments}
      models={models.map((model) => ({
        id: model.id,
        slug: model.slug,
        displayName: model.displayName,
        monogram: model.monogram,
        avatarUrl: model.avatarUrl,
        etaSeconds: model.etaSeconds,
        publisher: model.publisher,
        openWeights: model.openWeights,
        family: model.family,
        weightClass: model.weightClass,
        runSizeGb: model.runSizeGb,
      }))}
      maxModels={resolveMaxModels(process.env.MAX_MODELS)}
      currentUserId={user?.handle ? user.id : null}
      viewerSignedIn={user !== null}
      viewerSuspended={Boolean(user?.suspendedAt)}
      initialSides={{ left: leftParam, right: rightParam, legacy: modelParam }}
      initialAnnOn={annParam === '1' || annParam === 'true'}
      handle={user?.handle ?? null}
    />
  );
}
