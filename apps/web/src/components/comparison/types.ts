import type {
  AnnotationView,
  CategoryRef,
  CommentView,
  PublicUser,
  WeightClassMetadata,
} from '@owm/core/client';
import type { ComparisonResponseView } from '@/lib/comparison-responses';

export type { ComparisonResponseView } from '@/lib/comparison-responses';

export type ComparisonPageData = {
  comparison: {
    id: string;
    title: string;
    prompt: string;
    categories: CategoryRef[];
    effort: number;
    status: string;
    createdAt: string;
    publishedAt: string | null;
    authorId: string;
  };
  author: PublicUser;
  /** The Model whose replies the Author supplied, when one did. */
  authorModel: {
    slug: string;
    name: string;
    monogram: string;
    avatarUrl: string | null;
  } & WeightClassMetadata | null;
  responses: ComparisonResponseView[];
  annotations: AnnotationView[];
  comments: CommentView[];
  models: Array<
    {
      id: string;
      slug: string;
      displayName: string;
      monogram: string;
      avatarUrl: string | null;
      etaSeconds: number;
      publisher: string;
      openWeights: boolean;
      family: string;
    } & WeightClassMetadata
  >;
  maxModels: number;
  currentUserId: string | null;
  viewerSignedIn: boolean;
  viewerSuspended: boolean;
  initialSides: {
    left: string | null;
    right: string | null;
    /** The retired `?model` parameter, still read as the right side. */
    legacy: string | null;
  };
  initialAnnOn: boolean;
  handle: string | null;
};

export type AddableModel = ComparisonPageData['models'][number];

/** The Prompt and position of one Turn, shared by both response columns. */
export type TurnInfo = { position: number; prompt: string };

export type RunAction = 'retry' | 'dismiss';
