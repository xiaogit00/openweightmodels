'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Bell,
  Broadcast,
  Check,
  CheckCircle,
  Circle,
  CircleNotch,
  Clock,
  MinusCircle,
  WarningCircle,
} from '@phosphor-icons/react';
import {
  runProgress,
  type CategoryRef,
  type ComparisonStatus,
  type JobRunState,
  type JobStatus,
  type ResponseStatus,
} from '@owm/core/client';
import { SiteHeader } from './site-header';
import { ComparisonPreview } from './comparison-preview';
import { Chip } from './ui/chip';
import { ModelIcon } from './ui/model-icon';
import { groupReplays, type ReplayState } from '@/lib/job-replays';
import { isResponseStatus, responseErrorMessage, type JobStreamEvent } from '@/lib/run-events';
import { cn } from '@/lib/utils';

const STAGES = ['Scheduled', 'Resolving models', 'Calling hosted APIs', 'Ready'];

const RESOLVING_STAGE = 1;
const CALLING_STAGE = 2;
const ALL_STAGES_DONE = STAGES.length;

type RunPresentation = {
  label: string;
  icon: typeof Clock;
  colour: string;
  spinning?: boolean;
};

export type JobView = {
  jobId: string;
  jobStatus: JobStatus;
  scheduledAt: string;
  comparison: {
    id: string;
    title: string;
    categories: CategoryRef[];
    effort: number;
    status: ComparisonStatus;
  };
  authorHandle: string;
  authorModel: {
    name: string;
    monogram: string;
    avatarUrl: string | null;
    modelPosition: number;
  } | null;
  authorTurnCount: number;
  firstSnippet: string;
  secondSnippet: string;
  runs: JobRunState[];
};

type Connection = 'connecting' | 'live' | 'reconnecting';
type RunAction = 'retry' | 'skip';


function replayPresentation(replay: ReplayState): RunPresentation {
  if (replay.status === 'failed') {
    return {
      label: replay.failedRun?.error || 'API timeout',
      icon: WarningCircle,
      colour: 'text-danger',
    };
  }
  if (replay.status === 'stopped') {
    return {
      label: `Stopped at turn ${replay.turnNumber}`,
      icon: MinusCircle,
      colour: 'text-neutral-500',
    };
  }
  if (replay.status === 'done') {
    return {
      label: `Done · ${replay.tokens} tok${
        replay.latencyMs !== null ? ` · ${(replay.latencyMs / 1000).toFixed(1)}s` : ''
      }`,
      icon: CheckCircle,
      colour: 'text-neutral-300',
    };
  }
  if (replay.status === 'calling' || replay.status === 'streaming') {
    const streaming = replay.status === 'streaming';
    return {
      label: streaming ? `Generating · ${replay.tokens} tok` : 'Calling API…',
      icon: CircleNotch,
      colour: 'text-accent-200',
      spinning: true,
    };
  }
  return { label: 'Queued', icon: Clock, colour: 'text-neutral-500' };
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message : 'That action failed. Try again.';
}

async function ensureOk(response: Response, fallback: string) {
  if (response.ok) return;
  throw new Error(await responseErrorMessage(response, fallback));
}

export function JobSummary({ view }: { view: JobView }) {
  const router = useRouter();
  const [runs, setRuns] = useState(view.runs);
  const [jobReady, setJobReady] = useState(view.jobStatus === 'ready');
  const [comparisonStatus, setComparisonStatus] = useState(view.comparison.status);
  const [connection, setConnection] = useState<Connection>('connecting');
  const [busy, setBusy] = useState<Record<string, RunAction>>({});
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const [publishing, setPublishing] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);
  const wasDisconnected = useRef(false);

  const resync = useCallback(async () => {
    try {
      const response = await fetch(`/api/jobs/${view.jobId}`, { cache: 'no-store' });
      if (!response.ok) return;
      const bundle = (await response.json()) as {
        job: { status: JobStatus };
        comparison: { status: ComparisonStatus };
        runs: JobRunState[];
      };
      setRuns(bundle.runs);
      setJobReady(bundle.job.status === 'ready');
      setComparisonStatus(bundle.comparison.status);
    } catch {
      // The stream keeps retrying; a snapshot can be read again on the next open.
    }
  }, [view.jobId]);

  useEffect(() => {
    const source = new EventSource(`/api/stream/jobs/${view.jobId}`);

    source.onopen = () => {
      setConnection('live');
      // The browser resumes with Last-Event-ID; this also covers changes the
      // author missed while the tab was asleep.
      if (wasDisconnected.current) void resync();
      wasDisconnected.current = false;
    };

    source.onerror = () => {
      wasDisconnected.current = true;
      setConnection('reconnecting');
    };

    source.onmessage = (message) => {
      let event: JobStreamEvent;
      try {
        event = JSON.parse(message.data) as JobStreamEvent;
      } catch {
        return;
      }

      if (event.type === 'job.ready') {
        setJobReady(true);
        setComparisonStatus((current) => (current === 'published' ? current : 'ready'));
        return;
      }

      if (event.type !== 'response.status') return;
      const payload = event.data?.payload ?? {};
      const responseId = typeof payload.responseId === 'string' ? payload.responseId : null;
      if (!responseId || !isResponseStatus(payload.status)) return;

      setRuns((current) =>
        current.map((run) => {
          if (run.id !== responseId) return run;
          const status = payload.status as ResponseStatus;
          const tokens =
            typeof payload.tokens === 'number' ? payload.tokens : status === 'queued' ? 0 : run.tokens;
          return {
            ...run,
            status,
            tokens,
            latencyMs:
              typeof payload.latencyMs === 'number' ? payload.latencyMs : run.latencyMs,
            error: status === 'failed' ? String(payload.error ?? 'API timeout') : null,
            attempt:
              typeof payload.attempt === 'number' ? payload.attempt : run.attempt,
            progress: runProgress(status, tokens),
          };
        }),
      );
    };

    return () => source.close();
  }, [view.jobId, resync]);

  const handleRunAction = async (run: JobRunState, action: RunAction) => {
    const previous = run;
    setBusy((current) => ({ ...current, [run.id]: action }));
    setRowErrors((current) => {
      const next = { ...current };
      delete next[run.id];
      return next;
    });

    // Update in place immediately; the SSE event confirms it moments later.
    setRuns((current) =>
      current.map((item) => {
        if (item.id === run.id) {
          return action === 'retry'
            ? {
                ...item,
                status: 'queued' as const,
                tokens: 0,
                latencyMs: null,
                error: null,
                attempt: item.attempt + 1,
                progress: 0,
              }
            : {
                ...item,
                status: 'skipped' as const,
                error: null,
                progress: 100,
              };
        }
        // Skip stops the Replay: later Turns of this Model are skipped too.
        if (
          action === 'skip' &&
          item.modelId === run.modelId &&
          item.turnNumber > run.turnNumber
        ) {
          return {
            ...item,
            status: 'skipped' as const,
            error: null,
            progress: 100,
          };
        }
        return item;
      }),
    );

    try {
      const response = await fetch(`/api/responses/${run.id}/${action}`, { method: 'POST' });
      await ensureOk(response, 'That action failed. Try again.');
    } catch (error) {
      setRuns((current) => current.map((item) => (item.id === run.id ? previous : item)));
      setRowErrors((current) => ({ ...current, [run.id]: errorText(error) }));
    } finally {
      setBusy((current) => {
        const next = { ...current };
        delete next[run.id];
        return next;
      });
    }
  };

  const publish = async () => {
    setPublishing(true);
    setPublishError(null);
    try {
      const response = await fetch(`/api/comparisons/${view.comparison.id}/publish`, {
        method: 'POST',
      });
      await ensureOk(response, 'Publishing failed. Try again.');
      setComparisonStatus('published');
      router.push(`/comparisons/${view.comparison.id}`);
    } catch (error) {
      setPublishError(errorText(error));
    } finally {
      setPublishing(false);
    }
  };

  const replays = groupReplays(runs);
  // The card previews the first two Models in Model order. The author-supplied
  // Model may sit anywhere in that order, so sort by model_position rather than
  // assuming it is first.
  const previewModels = [
    ...(view.authorModel ? [view.authorModel] : []),
    ...replays.map((replay) => ({
      name: replay.modelName,
      monogram: replay.monogram,
      avatarUrl: replay.avatarUrl,
      modelPosition: replay.modelPosition,
    })),
  ].sort((left, right) => left.modelPosition - right.modelPosition);
  const previewFirst = previewModels[0] ?? null;
  const previewOthers = previewModels.slice(1);
  // The settled banner counts generated Responses; Publish needs two finished
  // Responses in total, and author-supplied Turns count too.
  const generatedCount = runs.filter((run) => run.status === 'done').length;
  const finishedResponses = view.authorTurnCount + generatedCount;
  const doneModels = replays.filter((replay) =>
    replay.runs.some((run) => run.status === 'done'),
  ).length;
  const activeReplayCount = replays.filter((replay) => replay.status !== 'stopped').length;
  const settled =
    jobReady ||
    (runs.length > 0 &&
      runs.every((run) => run.status === 'done' || run.status === 'skipped'));
  const started = runs.some((run) =>
    ['calling', 'streaming', 'done', 'failed'].includes(run.status),
  );
  const stageIndex = settled
    ? ALL_STAGES_DONE
    : started
      ? CALLING_STAGE
      : RESOLVING_STAGE;
  const published = comparisonStatus === 'published';

  const connectionLabel =
    connection === 'live'
      ? 'Live'
      : connection === 'reconnecting'
        ? 'Reconnecting…'
        : 'Connecting…';

  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader handle={view.authorHandle} variant="page" showNew={false} />

      <main className="mx-auto grid w-full max-w-[1200px] grid-cols-1 gap-8 px-5 pb-16 pt-6 sm:px-8 lg:grid-cols-[minmax(0,1fr)_320px] lg:pt-9">
        <div className="anim-rise flex min-w-0 flex-col gap-6">
          <div className="flex flex-col gap-2">
            <div
              data-job-meta
              className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] font-normal leading-[1.5] text-neutral-400"
            >
              <span data-relative-time>
                Job #{view.jobId.slice(-4).toUpperCase()} · Scheduled {view.scheduledAt} UTC
              </span>
              <span aria-hidden="true" className="text-neutral-600">
                ·
              </span>
              <span
                role="status"
                aria-live="polite"
                className="flex items-center gap-1.5"
              >
                <span
                  className={cn(
                    'h-[6px] w-[6px] rounded-full',
                    connection === 'live'
                      ? 'bg-accent anim-pulse'
                      : 'bg-neutral-500',
                  )}
                />
                <span className={connection === 'live' ? 'text-accent-200' : 'text-neutral-400'}>
                  {connectionLabel}
                </span>
              </span>
            </div>
            <h1 className="m-0 max-w-[820px] break-words font-heading text-[30px] font-medium leading-[1.15] tracking-[-0.02em] text-text [text-wrap:pretty]">
              {view.comparison.title}
            </h1>
          </div>

          <div className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
            {STAGES.map((stage, index) => {
              const complete = index < stageIndex || settled;
              const current = index === stageIndex && !settled;
              return (
                <div key={stage} className="flex min-w-0 flex-col gap-2">
                  <div
                    className={cn(
                      'h-[3px] rounded-[1px]',
                      complete
                        ? 'bg-accent'
                        : current
                          ? 'bg-accent-700'
                          : 'bg-neutral-700',
                    )}
                  />
                  <span
                    className={cn(
                      'flex items-center gap-1.5 text-[12px] font-medium leading-[1.4]',
                      index <= stageIndex || settled
                        ? 'text-text'
                        : 'text-neutral-500',
                    )}
                  >
                    {complete ? (
                      <Check size={12} weight="bold" className="flex-none" />
                    ) : current ? (
                      <CircleNotch size={12} className="anim-spin flex-none" />
                    ) : (
                      <Circle size={12} className="flex-none" />
                    )}
                    <span className="truncate">{stage}</span>
                  </span>
                </div>
              );
            })}
          </div>

          <section
            aria-label="Models"
            className="overflow-hidden rounded-lg border border-neutral-700 bg-bg"
          >
            {view.authorModel && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-neutral-800 px-5 py-4">
                <ModelIcon
                  avatarUrl={view.authorModel.avatarUrl}
                  monogram={view.authorModel.monogram}
                  size={22}
                />
                <span className="min-w-0 truncate text-[13.5px] font-medium text-text">
                  {view.authorModel.name}
                </span>
                <span className="ml-auto flex flex-none items-center gap-1.5 text-[12.5px] font-normal text-neutral-400">
                  <CheckCircle size={14} className="flex-none text-neutral-500" />
                  Supplied
                </span>
              </div>
            )}

            {replays.map((replay) => {
              const display = replayPresentation(replay);
              const Icon = display.icon;
              const actionRun = replay.failedRun;
              const pending = actionRun ? busy[actionRun.id] : undefined;
              const rowError = actionRun ? rowErrors[actionRun.id] : undefined;
              return (
                <div
                  key={replay.key}
                  className="flex flex-col gap-2.5 border-b border-neutral-800 px-5 py-4 last:border-b-0"
                >
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2">
                    <ModelIcon
                      avatarUrl={replay.avatarUrl}
                      monogram={replay.monogram}
                      size={22}
                    />
                    <span className="min-w-0 max-w-full truncate text-[13.5px] font-medium text-text">
                      {replay.modelName}
                    </span>
                    <Chip className="h-[22px] flex-none text-[11px] text-neutral-300">
                      turn {replay.turnNumber} of {replay.turnCount}
                    </Chip>
                    <span
                      data-job-run-status
                      className={cn(
                        'flex min-w-0 max-w-full items-center gap-1.5 text-[12.5px] font-medium sm:ml-auto sm:max-w-[260px]',
                        display.colour,
                      )}
                      title={display.label}
                    >
                      <Icon
                        size={14}
                        className={cn('flex-none', display.spinning && 'anim-spin')}
                      />
                      <span className="truncate">{display.label}</span>
                    </span>
                    {actionRun && (
                      <span className="flex flex-none items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleRunAction(actionRun, 'retry')}
                          disabled={Boolean(pending)}
                          className="btn-secondary h-7 px-3 text-[12px]"
                        >
                          {pending === 'retry' ? 'Retrying…' : 'Retry'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleRunAction(actionRun, 'skip')}
                          disabled={Boolean(pending)}
                          className="btn-secondary h-7 px-3 text-[12px]"
                        >
                          {pending === 'skip' ? 'Skipping…' : 'Skip remaining'}
                        </button>
                      </span>
                    )}
                  </div>
                  <div
                    role="progressbar"
                    aria-label={`${replay.modelName} progress`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={replay.progress}
                    className="h-[3px] w-full overflow-hidden rounded-[1px] bg-neutral-800"
                  >
                    <div
                      className={cn(
                        'h-full rounded-[1px] transition-[width] duration-300',
                        replay.status === 'failed'
                          ? 'bg-neutral-500'
                          : replay.status === 'done'
                            ? 'bg-accent-500'
                            : 'bg-accent',
                      )}
                      style={{ width: `${replay.progress}%` }}
                    />
                  </div>
                  {rowError && (
                    <span className="text-[12px] font-normal text-danger" role="alert">
                      {rowError}
                    </span>
                  )}
                </div>
              );
            })}
          </section>

          {settled ? (
            <div
              className="anim-rise-slow flex flex-col gap-3 rounded-lg border border-accent-700 bg-accent-900 px-5 py-5"
              aria-live="polite"
            >
              <div className="flex flex-wrap items-start gap-3">
                <CheckCircle size={22} className="flex-none text-accent-200" />
                <div className="flex min-w-[200px] flex-1 flex-col gap-1">
                  <span className="font-heading text-[15px] font-medium leading-[1.3]">
                    {published ? 'Your comparison is on the board' : 'Your comparison is ready'}
                  </span>
                  <span className="text-[13px] font-normal leading-[1.55] text-neutral-300">
                    {doneModels} {doneModels === 1 ? 'response' : 'responses'} generated.
                    {published
                      ? ' It is live for everyone to read, annotate and discuss.'
                      : ' Review it, or publish straight to the live board.'}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href={`/comparisons/${view.comparison.id}`}
                    className="btn-secondary h-8 whitespace-nowrap"
                  >
                    {published ? 'View comparison' : 'Review first'}
                  </Link>
                  {!published && (
                    <button
                      type="button"
                      onClick={() => void publish()}
                      disabled={finishedResponses < 2 || publishing}
                      className="btn-primary h-8 whitespace-nowrap"
                      title={
                        finishedResponses < 2
                          ? 'Publish needs at least two finished responses.'
                          : undefined
                      }
                    >
                      <Broadcast size={13} />
                      {publishing ? 'Publishing…' : 'Publish to board'}
                    </button>
                  )}
                </div>
              </div>
              {!published && finishedResponses < 2 && (
                <span className="text-[12px] font-normal text-neutral-400 sm:pl-[34px]">
                  Publish is unavailable until at least two responses have finished.
                </span>
              )}
              {publishError && (
                <span className="text-[12px] font-normal text-danger sm:pl-[34px]" role="alert">
                  {publishError}
                </span>
              )}
            </div>
          ) : (
            <span className="flex items-center gap-2 text-[13px] font-normal text-neutral-500">
              <Bell size={14} className="flex-none" />
              You can leave this page — we&apos;ll notify you when it&apos;s done.
            </span>
          )}
        </div>

        <ComparisonPreview
          first={previewFirst}
          others={previewOthers}
          title={view.comparison.title}
          categories={view.comparison.categories}
          effort={view.comparison.effort}
          firstSnippet={view.firstSnippet}
          secondSnippet={settled ? view.secondSnippet : 'Generating…'}
          status={
            settled
              ? { label: 'Ready', tone: 'ready' }
              : { label: `Generating ${doneModels}/${activeReplayCount}`, tone: 'generating' }
          }
          handle={view.authorHandle}
          note={
            published
              ? 'Published to the live board.'
              : settled
                ? 'Only you can see this until you publish.'
                : 'Visible only to you while generating.'
          }
        />
      </main>
    </div>
  );
}
