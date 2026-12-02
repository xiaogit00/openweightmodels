'use client';

import * as Popover from '@radix-ui/react-popover';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import {
  ArrowsLeftRight,
  CaretDown,
  Check,
  CircleNotch,
  MagnifyingGlass,
  MinusCircle,
  Plus,
  WarningCircle,
} from '@phosphor-icons/react';
import {
  estimateConversationCalls,
  groupModelsByClass,
  isPendingResponse,
  modelMatchesQuery,
  weightClassLabel,
} from '@owm/core/client';
import { cn } from '@/lib/utils';
import type { ComparisonSide } from '@/lib/comparison-sides';
import { MicroLabel } from '../ui/micro-label';
import { ModelIcon } from '../ui/model-icon';
import { POPOVER_SURFACE } from '../ui/popover-surface';
import type { AddableModel, ComparisonResponseView } from './types';
import { ProvenanceTagMark, type ProvenanceTag } from './provenance-tag';
import {
  ComparisonWeightClassChip,
  WeightClassRowLabel,
} from './weight-class-chip';

export type ModelPickerProps = {
  side: ComparisonSide;
  /** The Model shown on this side, one representative Response per Model. */
  active: ComparisonResponseView | null;
  /** The Model on the other side, listed with its swap affordance. */
  other: ComparisonResponseView | null;
  /** Every visible Model, ordered by `model_position`. */
  responses: ComparisonResponseView[];
  replayInProgress: ReadonlySet<string>;
  /** The author-supplied Model's slug and its PASTED/IMPORTED label. */
  authorModelSlug: string | null;
  provenance: ProvenanceTag | null;
  canAdd: boolean;
  atCap: boolean;
  models: AddableModel[];
  addingModelId: string | null;
  addError: string | null;
  turnCount: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAssign: (slug: string) => void;
  onAdd: (model: AddableModel) => void;
  onSwap: () => void;
};

function activeMeta(active: ComparisonResponseView | null): string {
  if (!active) return '';
  if (active.status === 'done') {
    return `${active.tokens.toLocaleString()} tok${
      active.latencyMs ? ` · ${(active.latencyMs / 1000).toFixed(1)}s` : ''
    }`;
  }
  if (isPendingResponse(active.status)) return 'generating…';
  if (active.status === 'failed') return 'failed';
  if (active.status === 'skipped') return 'stopped';
  return '';
}

/**
 * One Comparison column header and its Model picker. The same component is
 * rendered on both sides, keyed by `side`; each menu lists every visible Model,
 * swaps when the other side's Model is chosen, and can add a Model that opens
 * on the side whose menu was used.
 */
export function ModelPicker({
  side,
  active,
  other,
  responses,
  replayInProgress,
  authorModelSlug,
  provenance,
  canAdd,
  atCap,
  models,
  addingModelId,
  addError,
  turnCount,
  open,
  onOpenChange,
  onAssign,
  onAdd,
  onSwap,
}: ModelPickerProps) {
  const [confirming, setConfirming] = useState<AddableModel | null>(null);
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  const multiTurn = turnCount > 1;
  const calls = estimateConversationCalls(turnCount, 1);
  const callLabel = calls === 1 ? 'hosted API call' : 'hosted API calls';
  const matching = models
    .filter((model) => modelMatchesQuery(model, query))
    .sort((left, right) => left.displayName.localeCompare(right.displayName));
  // Step 2 and the Add a model menu agree on the browsing axis: Weight class,
  // then Frontier. There is no release grouping.
  const groups = groupModelsByClass(matching);
  const pending = active ? isPendingResponse(active.status) : false;
  const generating = Boolean(
    active && (pending || replayInProgress.has(active.model.slug)),
  );
  const showsAdd = canAdd && !atCap && models.length > 0;
  const meta = activeMeta(active);
  const otherLabel = side === 'left' ? 'On right · swap' : 'On left · swap';
  const authorTag =
    active && active.model.slug === authorModelSlug ? provenance : null;
  // The visible tag sits before the name, so the accessible name repeats that
  // order; axe's label-in-name rule requires the visible text verbatim.
  const shownName = [authorTag, active?.model.name].filter(Boolean).join(' ');
  const title = active
    ? `Change the ${side} model, showing ${shownName}`
    : `Change the ${side} model`;

  useEffect(() => {
    if (!open) {
      setConfirming(null);
      setQuery('');
    }
  }, [open]);

  const close = () => {
    setConfirming(null);
    onOpenChange(false);
  };

  // Focus opens in the search field, as it does today. ArrowDown enters the
  // response rows and ArrowUp/ArrowDown move between them, so the picker is
  // usable without tabbing through the Add-a-model list first.
  const onMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (confirming) return;
    const rows = Array.from(
      contentRef.current?.querySelectorAll<HTMLElement>('[data-model-tab]') ?? [],
    );
    if (!rows.length) return;
    const index = rows.indexOf(document.activeElement as HTMLElement);

    if (event.key === 'ArrowDown') {
      if (index === -1) {
        event.preventDefault();
        rows[0]?.focus();
      } else if (index < rows.length - 1) {
        event.preventDefault();
        rows[index + 1]?.focus();
      }
    } else if (event.key === 'ArrowUp' && index > 0) {
      event.preventDefault();
      rows[index - 1]?.focus();
    } else if (event.key === 'ArrowUp' && index === 0) {
      event.preventDefault();
      searchRef.current?.focus();
    } else if ((event.key === 'Home' || event.key === 'End') && index !== -1) {
      event.preventDefault();
      rows[event.key === 'Home' ? 0 : rows.length - 1]?.focus();
    }
  };

  return (
    <div
      data-side={side}
      className={cn(
        'relative z-[15] flex h-[46px] min-w-0 items-center gap-2.5 rounded-t-lg border border-neutral-700 bg-surface pr-3.5',
        side === 'right' ? 'pl-[18px]' : 'pl-2',
      )}
    >
      {side === 'right' && (
        <button
          type="button"
          data-swap-sides
          aria-label="Swap sides"
          title="Swap sides"
          onClick={onSwap}
          className="absolute left-[-25px] top-2 z-[3] flex h-[30px] w-8 items-center justify-center rounded-[var(--r)] border border-neutral-700 bg-bg text-neutral-300 shadow-[0_0_0_4px_var(--color-bg)] transition-colors hover:border-neutral-500 hover:text-text max-[800px]:left-auto max-[800px]:right-2"
        >
          <ArrowsLeftRight size={14} aria-hidden />
        </button>
      )}

      <Popover.Root
        open={open}
        onOpenChange={(value) => {
          if (value) {
            onOpenChange(true);
          } else {
            close();
          }
        }}
      >
        <Popover.Trigger asChild>
          <button
            type="button"
            data-model-picker
            data-side={side}
            data-add-button={canAdd && side === 'right' ? '' : undefined}
            title={title}
            className={cn(
              'flex h-8 min-w-0 items-center gap-2 rounded-[var(--r)] border pl-2 pr-2.5 text-[14px] font-medium text-text transition-colors',
              open
                ? 'border-accent bg-accent-900'
                : 'border-neutral-700 bg-bg hover:border-neutral-500',
            )}
          >
            {/* The native name is the visible tag and Model plus this prefix,
                so the label-in-name check holds however they concatenate. */}
            <span className="sr-only">Change the {side} model, showing </span>
            {authorTag && <ProvenanceTagMark label={authorTag} />}
            <span className="min-w-0 truncate">
              {active?.model.name ?? (side === 'left' ? 'Model' : 'Add model')}
            </span>
            {generating ? (
              <CircleNotch
                size={12}
                className="anim-spin flex-none text-accent-300"
                aria-hidden
              />
            ) : active?.status === 'failed' ? (
              <WarningCircle size={12} className="flex-none text-danger" aria-hidden />
            ) : active?.status === 'skipped' ? (
              <MinusCircle size={12} className="flex-none text-neutral-400" aria-hidden />
            ) : null}
            <CaretDown size={12} className="flex-none text-neutral-400" aria-hidden />
          </button>
        </Popover.Trigger>

        <Popover.Portal>
          <Popover.Content
            ref={contentRef}
            align="start"
            sideOffset={6}
            aria-label="Model responses"
            data-add-menu
            data-side={side}
            onKeyDown={onMenuKeyDown}
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              if (searchRef.current) {
                searchRef.current.focus();
                return;
              }
              const current =
                contentRef.current?.querySelector<HTMLElement>(
                  '[data-model-tab][aria-current="true"]',
                ) ?? contentRef.current?.querySelector<HTMLElement>('[data-model-tab]');
              current?.focus();
            }}
            className={cn(
              POPOVER_SURFACE,
              'z-40 max-h-[calc(100vh-120px)] w-[min(360px,calc(100vw-32px))] gap-0.5 overflow-y-auto p-1.5',
            )}
          >
            {confirming ? (
              <>
                <MicroLabel className="px-2 pb-1 pt-1.5">Compare every turn</MicroLabel>
                <span className="flex items-center gap-2 px-2 pb-1 text-[13px] font-medium text-text">
                  <ModelIcon
                    avatarUrl={confirming.avatarUrl}
                    monogram={confirming.monogram}
                    size={20}
                  />
                  {confirming.displayName}
                </span>
                <span
                  data-add-replay-confirmation
                  className="px-2 pb-1.5 text-[12.5px] leading-[1.5] text-neutral-300"
                >
                  {confirming.displayName} answers {turnCount}{' '}
                  {turnCount === 1 ? 'turn' : 'turns'} · {calls} {callLabel}.
                </span>
                {addError && (
                  <span className="px-2 pb-1 text-[12px] text-danger" role="alert">
                    {addError}
                  </span>
                )}
                <div className="flex gap-1.5 px-1 pb-0.5">
                  <button
                    type="button"
                    disabled={Boolean(addingModelId)}
                    onClick={() => onAdd(confirming)}
                    className="btn-secondary h-8 flex-1 disabled:opacity-50"
                  >
                    {addingModelId === confirming.id ? 'Adding…' : 'Add model'}
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(addingModelId)}
                    onClick={() => setConfirming(null)}
                    className="btn-secondary h-8 flex-1 disabled:opacity-50"
                  >
                    Cancel
                  </button>
                </div>
              </>
            ) : (
              <>
                <MicroLabel className="px-2 pb-1 pt-1.5">
                  {side === 'left' ? 'SHOW ON LEFT' : 'SHOW ON RIGHT'} ·{' '}
                  {responses.length} RESPONSES
                </MicroLabel>
                <div className="flex flex-col gap-0.5">
                  {responses.map((response) => {
                    const isActive = response.model.slug === active?.model.slug;
                    const isOther = response.model.slug === other?.model.slug;
                    const rowPending = isPendingResponse(response.status);
                    const inProgress = replayInProgress.has(response.model.slug);
                    const rowTag =
                      response.model.slug === authorModelSlug ? provenance : null;
                    // The row's native name already carries the Model, tag and
                    // class; only the icon-only states need hidden text.
                    const rowState =
                      response.status === 'failed'
                        ? `failed: ${response.error ?? 'API timeout'}`
                        : inProgress || rowPending
                          ? 'generating replies'
                          : response.status === 'skipped'
                            ? 'stopped'
                            : isOther
                              ? otherLabel
                              : null;
                    return (
                      <button
                        key={response.model.slug}
                        type="button"
                        data-model-tab={response.model.slug}
                        aria-current={isActive ? 'true' : undefined}
                        onClick={() => {
                          if (isActive) {
                            close();
                          } else {
                            onAssign(response.model.slug);
                          }
                        }}
                        className={cn(
                          'flex h-9 items-center gap-2.5 rounded-[var(--r)] px-2 text-left text-[13px] font-medium text-text transition-colors',
                          isActive ? 'bg-neutral-800' : 'hover:bg-neutral-800',
                        )}
                      >
                        <ModelIcon
                          avatarUrl={response.model.avatarUrl}
                          monogram={response.model.monogram}
                          size={20}
                          tone={response.source === 'author' ? 'accent' : 'neutral'}
                        />
                        <span className="flex min-w-0 flex-1 items-center gap-2">
                          <span className="min-w-0 truncate">{response.model.name}</span>
                          {rowTag && <ProvenanceTagMark label={rowTag} />}
                        </span>
                        {rowState && <span className="sr-only">{rowState}</span>}
                        {isOther ? (
                          <span className="flex flex-none items-center gap-1 whitespace-nowrap text-[11.5px] font-normal text-neutral-400">
                            <ArrowsLeftRight size={11} aria-hidden />
                            {otherLabel}
                          </span>
                        ) : (
                          <WeightClassRowLabel
                            weightClass={response.model.weightClass}
                            runSizeGb={response.model.runSizeGb}
                          />
                        )}
                        {rowPending || inProgress ? (
                          <CircleNotch
                            size={12}
                            className="anim-spin flex-none text-accent-300"
                            aria-hidden
                          />
                        ) : null}
                        {response.status === 'failed' ? (
                          <WarningCircle size={13} className="flex-none text-danger" aria-hidden />
                        ) : null}
                        {response.status === 'skipped' ? (
                          <MinusCircle size={13} className="flex-none text-neutral-400" aria-hidden />
                        ) : null}
                        {isActive && !rowPending && !inProgress ? (
                          <Check size={14} className="flex-none text-accent-300" aria-hidden />
                        ) : null}
                      </button>
                    );
                  })}
                  {responses.length === 0 && (
                    <span className="px-2 py-1 text-[12.5px] text-neutral-500">
                      No model responses
                    </span>
                  )}
                </div>

                {showsAdd && (
                  <>
                    <div className="my-1 h-px bg-neutral-800" />
                    <MicroLabel className="px-2 pb-1 pt-1.5">ADD A MODEL</MicroLabel>
                    <label className="relative block px-1 pb-1">
                      <span className="sr-only">Search models</span>
                      <MagnifyingGlass
                        size={13}
                        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400"
                        aria-hidden
                      />
                      <input
                        ref={searchRef}
                        type="search"
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        placeholder="Search models…"
                        className="h-8 w-full rounded-[var(--r)] border border-neutral-600 bg-neutral-900 pl-7 pr-2 text-[12.5px] font-normal text-text placeholder:text-neutral-400 focus:border-accent"
                      />
                    </label>
                    <div
                      data-add-model-list
                      className="flex max-h-[260px] flex-col gap-0.5 overflow-y-auto"
                    >
                      {groups.map((group) => (
                        <div
                          key={group.key}
                          role="group"
                          aria-label={group.label}
                          className="flex flex-col gap-0.5"
                        >
                          <span
                            aria-hidden
                            className="micro-label px-2 pb-0.5 pt-2"
                          >
                            {group.label}
                          </span>
                          {group.models.map((model) => (
                            <button
                              key={model.id}
                              type="button"
                              disabled={Boolean(addingModelId)}
                              title={weightClassLabel(model.weightClass)}
                              onClick={() => {
                                if (multiTurn) setConfirming(model);
                                else onAdd(model);
                              }}
                              className="flex h-9 flex-none items-center gap-2.5 rounded-[var(--r)] px-2 text-left text-[13px] font-medium text-text transition-colors hover:bg-neutral-800 disabled:opacity-50"
                            >
                              <Plus
                                size={13}
                                className="flex-none text-accent-300"
                                aria-hidden
                              />
                              <span className="min-w-0 flex-1 truncate">
                                {model.displayName}
                              </span>
                              <WeightClassRowLabel
                                weightClass={model.weightClass}
                                runSizeGb={model.runSizeGb}
                              />
                              <span className="flex-none text-[12px] font-normal text-neutral-400">
                                {addingModelId === model.id
                                  ? 'Adding…'
                                  : `~${model.etaSeconds}s`}
                              </span>
                            </button>
                          ))}
                        </div>
                      ))}
                      {matching.length === 0 && (
                        <span className="px-2 py-1 text-[12px] text-neutral-400">
                          No models match “{query.trim()}”.
                        </span>
                      )}
                    </div>
                  </>
                )}

                {addError && !confirming && (
                  <span className="px-2 py-1 text-[12px] text-danger" role="alert">
                    {addError}
                  </span>
                )}
                <span className="px-2 pb-1 pt-1.5 text-[12px] leading-[1.45] text-neutral-400">
                  Picking the model shown on the other side swaps them. New models
                  run the same prompt through their hosted API.
                </span>
              </>
            )}
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>

      {active && (
        <span className="hidden min-[560px]:inline-flex">
          <ComparisonWeightClassChip
            weightClass={active.model.weightClass}
            runSizeGb={active.model.runSizeGb}
          />
        </span>
      )}
      <div className="flex-1" />
      {active && replayInProgress.has(active.model.slug) && (
        <span
          data-replay-in-progress
          className="hidden shrink-0 whitespace-nowrap rounded-[var(--r)] border border-accent-700 px-1.5 py-1 text-[10.5px] font-medium leading-none text-accent-200 min-[900px]:inline-flex"
        >
          Replay in progress
        </span>
      )}
      {meta && (
        <span
          data-response-meta
          className="hidden shrink-0 whitespace-nowrap text-[12px] text-neutral-400 min-[900px]:inline"
        >
          {meta}
        </span>
      )}
    </div>
  );
}
