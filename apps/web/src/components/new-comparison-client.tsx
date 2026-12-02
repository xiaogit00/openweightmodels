'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  CaretDown,
  Check,
  CircleNotch,
  Cloud,
  FileText,
  MagnifyingGlass,
  PencilSimple,
  Play,
  SquaresFour,
  UploadSimple,
  WarningCircle,
  X,
} from '@phosphor-icons/react';
import {
  EFFORT_LEVELS,
  MAX_AUTHOR_OUTPUT_CHARS,
  MAX_PROMPT_CHARS,
  UploadValidationError,
  buildModelPickerView,
  categorySlug,
  decodeUtf8,
  defaultTitleForImport,
  estimateConversationInputTokens,
  formatRunSize,
  groupModelsByClass,
  matchModelFromFrontMatter,
  matchVendorModels,
  modelDisabled,
  parameterSummary,
  parseConversationUpload,
  parseModelClassTab,
  summariseMarkdown,
  validateFileSize,
  vendorLabel,
  weightClassLabel,
  type CategoryOption,
  type ConversationImport,
  type ConversationTurnInput,
  type ModelClassTab,
  type SelectableModel,
  type SelectedCategory,
  type WeightClassKey,
} from '@owm/core/client';
import { SiteHeader } from './site-header';
import { CategoryPicker, categorySelection } from './category-picker';
import { ComparisonPreview } from './comparison-preview';
import { HowToGetThisFile } from './how-to-get-this-file';
import { EffortGlyph } from './ui/effort-glyph';
import { MemoryBar } from './ui/memory-bar';
import { MicroLabel } from './ui/micro-label';
import { ModelIcon } from './ui/model-icon';
import { SegmentedControl } from './ui/segmented-control';
import { SizeGlyph } from './ui/size-glyph';
import { EXPORT_GUIDE_PATH, LIMITS_LABEL } from '@/lib/export-guidance';
import {
  chooseAuthorModel,
  describeNewComparison,
  removeSelectedModel,
  selectionMeta,
  setOwnResponse,
  switchTab,
  togglePeerModel,
  type ComparisonTab,
  type FormSelection,
  type OwnResponse,
} from '@/lib/new-comparison-form';
import { cn, plural } from '@/lib/utils';

export type FormModel = SelectableModel & {
  monogram: string;
  avatarUrl: string | null;
  provider: string;
  publisher: string;
  openWeights: boolean;
  family: string;
  weightClass: WeightClassKey | null;
  runSizeGb: number | null;
  totalParams: string | null;
  activeParams: string | null;
};

type LoadedFile = {
  file: File;
  imported: ConversationImport;
  sizeLabel: string;
};

type FormError = {
  code: string;
  message: string;
};

/** Upload refusals the export guide can explain, including server re-parses. */
const UPLOAD_ERROR_CODES = new Set([
  'unsupported_file_type',
  'file_too_large',
  'empty_file',
  'binary_file',
  'invalid_utf8',
  'invalid_front_matter',
  'invalid_prompt',
  'invalid_model',
  'prompt_too_long',
  'empty_body',
  'invalid_text',
  'output_too_long',
  'conversation_too_large',
  'conversation_too_long',
  'too_many_turns',
  'empty_prompt',
  'missing_user_message',
  'empty_reply',
  'missing_reply',
  'no_sections',
  'raw_chat_paste',
]);

const FIELD_LABEL = 'text-[13px] font-medium text-neutral-200';
const FIELD_HINT = 'text-[12.5px] font-normal text-neutral-400';
const FIELD_INPUT =
  'w-full rounded-xs border border-neutral-700 bg-bg px-3 text-[14px] text-text placeholder:text-neutral-400 focus:border-accent';

function StepMarker({ number, done }: { number: number; done: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        'grid h-[26px] w-[26px] flex-none place-items-center rounded-xs text-[12.5px] font-semibold',
        done ? 'bg-accent-800 text-accent-100' : 'bg-neutral-800 text-neutral-300',
      )}
    >
      {done ? <Check size={13} weight="bold" /> : number}
    </span>
  );
}

function StepHeader({
  number,
  title,
  done,
  children,
}: {
  number: number;
  title: string;
  done: boolean;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <StepMarker number={number} done={done} />
      <h2 className="m-0 whitespace-nowrap font-heading text-[18px] font-medium">
        {title}
      </h2>
      {children}
    </div>
  );
}

function sizeLabel(bytes: number, text: string) {
  const lines = text.split('\n').length;
  return `${(bytes / 1024).toFixed(1)} KB · ${lines} lines`;
}

function PromptEditor({
  value,
  onChange,
  label,
  aside,
  rows = 2,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  aside?: string;
  rows?: number;
  placeholder?: string;
}) {
  return (
    <label className="flex min-w-0 flex-col gap-2">
      <span className={cn('flex items-baseline justify-between gap-3', FIELD_LABEL)}>
        <span>{label}</span>
        {aside ? <span className={FIELD_HINT}>{aside}</span> : null}
      </span>
      <textarea
        value={value}
        onChange={(event) => onChange(event.target.value)}
        rows={rows}
        maxLength={MAX_PROMPT_CHARS}
        placeholder={placeholder}
        className={cn(
          FIELD_INPUT,
          'resize-y px-3.5 py-3 text-[14.5px] leading-[1.6]',
        )}
      />
    </label>
  );
}

/**
 * A styled listbox for the author-supplied Model. The selected Model is shown
 * with its initials and name; the menu groups Models by Weight class, then
 * Frontier API. The same control labels the Model as "Written by" when the
 * author pastes a reply and "Generated by" when they upload a conversation.
 */
function ModelListbox({
  label,
  models,
  value,
  onChange,
}: {
  label: string;
  models: FormModel[];
  value: string;
  onChange: (modelId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const selected = models.find((model) => model.id === value) ?? null;
  const groups = groupModelsByClass(models).map((group) => ({
    label:
      group.key === 'frontier'
        ? 'Frontier API'
        : `Open weights · ${group.label.replace(/ weight$/, '')}`,
    models: group.models,
  }));

  function options() {
    return Array.from(
      panelRef.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? [],
    );
  }

  function moveTo(index: number) {
    const all = options();
    if (!all.length) return;
    const next = all[Math.max(0, Math.min(all.length - 1, index))];
    for (const option of all) option.tabIndex = -1;
    next.tabIndex = 0;
    next.focus();
  }

  function close(refocus = true) {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  }

  function choose(modelId: string) {
    onChange(modelId);
    close();
  }

  // Focus the selected option when the menu opens, and close it on an outside
  // pointer press. Keyboard use is handled by the panel and the trigger.
  useEffect(() => {
    if (!open) return;
    const all = options();
    const selectedIndex = all.findIndex(
      (option) => option.getAttribute('aria-selected') === 'true',
    );
    const first = all[selectedIndex >= 0 ? selectedIndex : 0];
    for (const option of all) option.tabIndex = -1;
    if (first) {
      first.tabIndex = 0;
      first.focus();
    }

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (panelRef.current?.contains(target) || triggerRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
    // `options` reads the panel that only exists while open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function onPanelKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    const all = options();
    const index = all.indexOf(document.activeElement as HTMLElement);
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        moveTo(index + 1);
        break;
      case 'ArrowUp':
        event.preventDefault();
        moveTo(index - 1);
        break;
      case 'Home':
        event.preventDefault();
        moveTo(0);
        break;
      case 'End':
        event.preventDefault();
        moveTo(all.length - 1);
        break;
      case 'Escape':
        event.preventDefault();
        close();
        break;
      case 'Tab':
        // Let focus return to the trigger rather than stranding it on a menu
        // that is about to unmount; the next Tab moves on to the next field.
        event.preventDefault();
        close();
        break;
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <span className={FIELD_LABEL}>{label}</span>
      <div className="relative">
        <button
          ref={triggerRef}
          type="button"
          aria-haspopup="listbox"
          aria-expanded={open}
          // Keep the field label and its current value in the accessible name.
          // The visible "Select model…" must also be a substring of it.
          aria-label={`${label}: ${selected?.displayName ?? 'select model'}`}
          onClick={() => setOpen((isOpen) => !isOpen)}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              setOpen(true);
            } else if (event.key === 'Escape' && open) {
              event.preventDefault();
              close();
            }
          }}
          className={cn(
            'flex h-10 w-full items-center gap-2.5 rounded-xs border bg-bg px-3 text-left text-[14px] transition-colors',
            open
              ? 'border-accent'
              : 'border-neutral-700 hover:border-neutral-500',
            selected ? 'text-text' : 'text-neutral-400',
          )}
        >
          {selected ? (
            <ModelIcon
              avatarUrl={selected.avatarUrl}
              monogram={selected.monogram}
              size={20}
              tone="accent"
            />
          ) : null}
          <span className="min-w-0 flex-1 truncate">
            {selected ? selected.displayName : 'Select model…'}
          </span>
          <CaretDown size={13} className="flex-none text-neutral-400" aria-hidden />
        </button>

        {open && (
          <div
            ref={panelRef}
            role="listbox"
            aria-label={label}
            onKeyDown={onPanelKeyDown}
            className="popover-surface absolute inset-x-0 top-[calc(100%+6px)] z-30 max-h-[320px] gap-0 overflow-y-auto p-1.5"
          >
            <button
              type="button"
              role="option"
              aria-selected={!value}
              tabIndex={-1}
              onClick={() => choose('')}
              className={cn(
                'flex h-[34px] w-full items-center rounded-xs px-2 text-left text-[13.5px] text-neutral-400 hover:bg-neutral-800',
                !value && 'bg-neutral-800',
              )}
            >
              <span className="min-w-0 flex-1">Select model…</span>
              {!value && (
                <Check
                  size={14}
                  weight="bold"
                  className="flex-none text-accent-300"
                  aria-hidden
                />
              )}
            </button>
            {groups.map((group) => (
              <div key={group.label} role="group" aria-label={group.label}>
                <div aria-hidden className="micro-label px-2 pb-1 pt-2.5">
                  {group.label}
                </div>
                {group.models.map((model) => {
                  const chosen = model.id === value;
                  return (
                    <button
                      key={model.id}
                      type="button"
                      role="option"
                      aria-selected={chosen}
                      tabIndex={-1}
                      onClick={() => choose(model.id)}
                      className={cn(
                        'flex h-[34px] w-full items-center gap-2 rounded-xs px-2 text-left text-[13.5px] text-text transition-colors hover:bg-neutral-800',
                        chosen && 'bg-neutral-800',
                      )}
                    >
                      <span className="min-w-0 flex-1 truncate">
                        {model.displayName}
                      </span>
                      {chosen && (
                        <Check
                          size={14}
                          weight="bold"
                          className="flex-none text-accent-300"
                          aria-hidden
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            ))}
            {models.length === 0 && (
              <p className="m-0 px-2 py-3 text-[13px] leading-[1.45] text-neutral-400">
                No models are available. Ask an Admin to enable one.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

type AuthorTag = 'PASTED' | 'IMPORTED';

function PeerModelPicker({
  models,
  authorModelId,
  authorTag,
  helper,
  modelIds,
  maxModels,
  initialTab,
  onToggle,
  onRemove,
}: {
  models: FormModel[];
  authorModelId: string;
  authorTag: AuthorTag | null;
  helper: string;
  modelIds: string[];
  maxModels: number;
  initialTab: ModelClassTab;
  onToggle: (modelId: string) => void;
  onRemove: (modelId: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<ModelClassTab>(initialTab);
  const searching = query.trim().length > 0;
  const view = useMemo(
    () =>
      buildModelPickerView({
        models,
        selectedIds: modelIds,
        query,
        tab,
      }),
    [models, modelIds, query, tab],
  );

  // Browser history can move between snapshots of `/new?class=…`; keep the
  // tab in step with the address bar.
  useEffect(() => {
    const syncFromUrl = () => {
      const value = new URL(window.location.href).searchParams.get('class');
      setTab(parseModelClassTab(value));
    };
    window.addEventListener('popstate', syncFromUrl);
    return () => window.removeEventListener('popstate', syncFromUrl);
  }, []);

  function changeTab(next: ModelClassTab) {
    setTab(next);
    // The tab is page-local state; replace the URL without a server round trip
    // so the author's form state survives a reload-backed link.
    const url = new URL(window.location.href);
    if (next === 'all') url.searchParams.delete('class');
    else url.searchParams.set('class', next);
    window.history.replaceState(null, '', url);
  }

  function onTabKeyDown(
    event: React.KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) {
    const last = view.tabs.length - 1;
    let next = index;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      next = index === last ? 0 : index + 1;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      next = index === 0 ? last : index - 1;
    } else if (event.key === 'Home') {
      next = 0;
    } else if (event.key === 'End') {
      next = last;
    } else {
      return;
    }
    event.preventDefault();
    changeTab(view.tabs[next]!.key);
    const buttons =
      event.currentTarget.parentElement?.querySelectorAll<HTMLElement>(
        '[role="tab"]',
      );
    buttons?.[next]?.focus();
  }

  const tabName =
    view.activeTab === 'all'
      ? ''
      : view.activeTab === 'frontier'
        ? 'Frontier API'
        : weightClassLabel(view.activeTab);
  const noMatch = searching
    ? `No models match “${query.trim()}”${tabName ? ` in ${tabName}` : ''}.`
    : 'No models in this class.';
  const columnTemplate = view.tabs
    .map((entry) =>
      entry.key === 'super-heavy' ? 'minmax(104px,1.35fr)' : 'minmax(84px,1fr)',
    )
    .join(' ');

  const renderSection = (section: (typeof view.sections)[number]) => (
    <div
      key={section.key}
      className="flex flex-col gap-2.5"
      data-model-section={section.key}
    >
      <div className="flex flex-wrap items-center gap-2.5">
        {section.key !== 'frontier' && (
          <SizeGlyph weightClass={section.key} variant="mini" />
        )}
        <h3 className="m-0 text-[10.5px] font-medium uppercase tracking-[0.08em] text-neutral-300">
          {section.label}
        </h3>
        {section.hint ? (
          <span className="text-[12px] font-normal text-neutral-400">
            {section.hint}
          </span>
        ) : null}
      </div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-2">
        {section.models.map((model) => {
          const isAuthorModel = Boolean(authorModelId) && model.id === authorModelId;
          const selected = modelIds.includes(model.id);
          const disabled = modelDisabled(
            model.id,
            authorModelId || null,
            modelIds,
            maxModels,
          );
          const weightClass = model.weightClass;
          const cardTitle = [
            model.displayName,
            weightClassLabel(weightClass),
            isAuthorModel
              ? 'your output, not called'
              : model.runSizeGb
                ? `${formatRunSize(model.runSizeGb)} to run`
                : 'size undisclosed',
            model.totalParams
              ? parameterSummary(model.totalParams, model.activeParams)
              : null,
          ]
            .filter(Boolean)
            .join(' · ');

          return (
            <button
              key={model.id}
              type="button"
              aria-pressed={selected}
              disabled={disabled}
              title={cardTitle}
              data-model-weight={model.openWeights ? 'open' : 'frontier'}
              data-weight-class={weightClass ?? 'frontier'}
              onClick={() => onToggle(model.id)}
              className={cn(
                'flex flex-col gap-2.5 rounded-xs border bg-transparent p-[10px_12px_12px] text-left text-text transition-colors',
                selected
                  ? 'border-accent-600 bg-accent-900'
                  : 'border-neutral-700',
                disabled
                  ? isAuthorModel
                    ? 'cursor-not-allowed'
                    : 'cursor-not-allowed opacity-45'
                  : 'cursor-pointer hover:border-neutral-500',
              )}
            >
              <span className="flex w-full items-center gap-3">
                <ModelIcon
                  avatarUrl={model.avatarUrl}
                  monogram={model.monogram}
                  size={28}
                  tone={selected ? 'accent' : 'neutral'}
                  className={
                    selected ? undefined : 'bg-neutral-800 text-neutral-200'
                  }
                />
                <span className="flex min-w-0 flex-1 flex-col gap-px">
                  <span className="truncate text-[14px] font-medium">
                    {isAuthorModel && (
                      <span className="sr-only">Author-supplied model. </span>
                    )}
                    {model.displayName}
                    <span className="sr-only">
                      {' '}
                      {weightClassLabel(weightClass)}
                    </span>
                  </span>
                  <span className={cn('truncate', FIELD_HINT)}>
                    {isAuthorModel
                      ? 'Your output · not called'
                      : `${model.publisher}${
                          model.totalParams ? ` · ${model.totalParams}` : ''
                        } · ~${model.etaSeconds}s`}
                  </span>
                </span>
                <span
                  className={cn(
                    'grid h-[18px] w-[18px] flex-none place-items-center rounded-full border',
                    selected
                      ? 'border-accent bg-accent text-on-accent'
                      : 'border-neutral-600',
                  )}
                >
                  {selected && <Check size={11} weight="bold" aria-hidden />}
                </span>
              </span>
              {model.runSizeGb !== null ? (
                <MemoryBar runSizeGb={model.runSizeGb} selected={selected} />
              ) : (
                <span className="text-[12px] font-normal text-neutral-500">
                  Size undisclosed
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="flex flex-col gap-5">
      <div className="flex h-10 min-w-0 items-center gap-2.5 rounded-xs border border-neutral-700 bg-bg px-3 text-neutral-400 focus-within:border-accent">
        <MagnifyingGlass size={15} aria-hidden />
        <label htmlFor="model-search" className="sr-only">
          Search models
        </label>
        <input
          id="model-search"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search by name, publisher or weight class…"
          className="min-w-0 flex-1 border-0 bg-transparent p-0 text-[14px] text-text placeholder:text-neutral-400 focus-visible:outline-none"
        />
      </div>

      <div
        role="tablist"
        aria-label="Weight class"
        className="grid gap-1 overflow-x-auto overflow-y-hidden rounded-lg border border-neutral-800 bg-surface p-[3px]"
        style={{ gridTemplateColumns: columnTemplate }}
      >
        {view.tabs.map((entry, index) => {
          const active = entry.key === view.activeTab;
          return (
            <button
              key={entry.key}
              type="button"
              role="tab"
              id={`weight-class-tab-${entry.key}`}
              aria-controls="weight-class-panel"
              aria-selected={active}
              tabIndex={active ? 0 : -1}
              data-weight-tab={entry.key}
              onClick={() => changeTab(entry.key)}
              onKeyDown={(event) => onTabKeyDown(event, index)}
              className={cn(
                'flex min-w-0 flex-col items-start gap-1.5 rounded-xs px-2 pb-[7px] pt-2 text-left transition-colors',
                active
                  ? 'bg-neutral-700 text-text'
                  : 'bg-transparent text-neutral-400 hover:text-text',
              )}
            >
              <span aria-hidden className="flex h-[13px] items-end">
                {entry.key === 'all' ? (
                  <SquaresFour size={13} />
                ) : entry.key === 'frontier' ? (
                  <Cloud size={13} />
                ) : (
                  <SizeGlyph weightClass={entry.key} />
                )}
              </span>
              <span className="max-w-full truncate text-[12.5px] font-medium">
                {entry.label}
              </span>
              <span
                className={cn(
                  'whitespace-nowrap text-[11px]',
                  active ? 'text-neutral-300' : 'text-neutral-400',
                )}
              >
                {entry.subline}
              </span>
            </button>
          );
        })}
      </div>

      {view.selected.length > 0 && (
        <div className="flex flex-col gap-2.5" data-selected-models>
          <MicroLabel>SELECTED</MicroLabel>
          <div className="flex flex-wrap gap-2">
            {view.selected.map((model) => {
              const isAuthorModel =
                Boolean(authorModelId) && model.id === authorModelId;
              return (
                <button
                  key={model.id}
                  type="button"
                  onClick={() => onRemove(model.id)}
                  title={`Remove ${model.displayName}`}
                  data-weight-class={model.weightClass ?? 'frontier'}
                  className="flex h-8 items-center gap-2 rounded-xs border border-neutral-700 bg-transparent py-0 pl-1.5 pr-2 text-[13px] font-medium text-text transition-colors hover:border-neutral-500"
                >
                  <span className="sr-only">Remove </span>
                  <ModelIcon
                    avatarUrl={model.avatarUrl}
                    monogram={model.monogram}
                    size={20}
                    tone={isAuthorModel ? 'accent' : 'neutral'}
                    className={
                      isAuthorModel ? undefined : 'bg-neutral-800 text-neutral-200'
                    }
                  />
                  <span className="max-w-[180px] truncate">{model.displayName}</span>
                  {model.weightClass && (
                    <>
                      <span className="sr-only">
                        {weightClassLabel(model.weightClass)}
                      </span>
                      <SizeGlyph
                        weightClass={model.weightClass}
                        variant="mini"
                        title={weightClassLabel(model.weightClass)}
                      />
                    </>
                  )}
                  {isAuthorModel && authorTag && (
                    <span className="rounded-xs border border-accent-700 px-[5px] text-[9px] font-semibold leading-4 tracking-[0.08em] text-accent-200">
                      {authorTag}
                    </span>
                  )}
                  <X size={12} className="flex-none text-neutral-400" aria-hidden />
                </button>
              );
            })}
          </div>
          <span className="text-[12.5px] font-normal leading-[1.5] text-neutral-400 [text-wrap:pretty]">
            {helper}
          </span>
        </div>
      )}

      <div
        role="tabpanel"
        id="weight-class-panel"
        aria-labelledby={`weight-class-tab-${view.activeTab}`}
        tabIndex={0}
        className="flex flex-col gap-5 focus-visible:outline-none"
      >
        {view.sections.map(renderSection)}

        {view.empty && (
          <p
            role="status"
            className="m-0 py-5 text-[14px] leading-[1.5] text-neutral-400"
          >
            {view.empty === 'registry'
              ? 'No models are available. Ask an Admin to enable one.'
              : noMatch}
          </p>
        )}
      </div>

      <span className="text-[12px] font-normal text-neutral-400">
        Size is the memory to run a model yourself at 4-bit, on a log scale from
        3 GB to 2 TB. Comparisons always call the hosted API.
      </span>
    </div>
  );
}

export function NewComparisonClient({
  models,
  categoryLibrary,
  handle,
  maxModels,
  initialClass = 'all',
}: {
  models: FormModel[];
  categoryLibrary: CategoryOption[];
  handle: string;
  maxModels: number;
  initialClass?: ModelClassTab;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const titleTouched = useRef(false);
  const [tab, setTab] = useState<ComparisonTab>('write');
  const [own, setOwn] = useState<OwnResponse | null>(null);
  const [ownId, setOwnId] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<LoadedFile | null>(null);
  const [authorOutput, setAuthorOutput] = useState('');
  const [prompt, setPrompt] = useState('');
  const [title, setTitle] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [selectedCategories, setSelectedCategories] = useState<SelectedCategory[]>([]);
  const [effort, setEffort] = useState(2);
  const [dragging, setDragging] = useState(false);
  const [fileError, setFileError] = useState<FormError | null>(null);
  const [modelNotice, setModelNotice] = useState<string | null>(null);
  const [ownNotice, setOwnNotice] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<FormError | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const selection: FormSelection = { tab, own, ownId, selected };
  // Upload parsing is async; read the latest selection when it finishes so a
  // Model picked while the file was loading still counts at the cap.
  const selectionRef = useRef(selection);
  selectionRef.current = selection;
  // The upload tab compares every Turn; Write is always one Turn.
  const turnCount = tab === 'upload' ? loaded?.imported.turns.length ?? 1 : 1;
  const description = describeNewComparison({
    ...selection,
    prompt,
    authorOutput,
    hasFile: Boolean(loaded),
    turnCount,
    maxModels,
    models,
  });
  const meta = selectionMeta(selection, models, maxModels);
  const authorModel = description.authorModelId
    ? models.find((model) => model.id === description.authorModelId) ?? null
    : null;
  const selectedModels = selected
    .map((id) => models.find((model) => model.id === id))
    .filter((model): model is FormModel => Boolean(model));
  const hasAuthorReply =
    tab === 'upload' ? Boolean(loaded) : own === 'paste' && Boolean(authorOutput.trim());
  const authorReplyBody =
    own === 'paste'
      ? authorOutput
      : own === 'import' && authorModel
        ? loaded?.imported.turns[0]?.authorOutput ?? ''
        : '';
  const firstSnippet = authorReplyBody?.trim()
    ? summariseMarkdown(authorReplyBody, 180)
    : undefined;
  const previewTurns: ConversationTurnInput[] = (loaded?.imported.turns ?? []).map(
    (turn, index) =>
      index === 0 && loaded?.imported.format !== 'ai-exporter'
        ? { ...turn, prompt }
        : turn,
  );
  // Write mode has one Turn, and its Prompt is the whole input estimate. A
  // pasted reply only counts while the switch is on; the text is kept for the
  // author if they turn it back on, but it is not sent.
  const estimateTurns: ConversationTurnInput[] =
    tab === 'upload'
      ? previewTurns
      : [{ prompt, authorOutput: own === 'paste' ? authorOutput : '' }];
  const estimatedTokens = estimateConversationInputTokens(estimateTurns);

  // The aside treats the author-supplied Model as the first peer, so its
  // excerpt and name stay together even when it was added later.
  const previewModels = authorModel
    ? [authorModel, ...selectedModels.filter((model) => model.id !== authorModel.id)]
    : selectedModels;
  const previewFirst =
    own && !authorModel ? null : previewModels[0] ?? null;
  const previewOthers =
    own && !authorModel ? selectedModels : previewModels.slice(1);

  function applySelection(next: FormSelection) {
    setTab(next.tab);
    setOwn(next.own);
    setOwnId(next.ownId);
    setSelected(next.selected);
  }

  function changeTab(next: ComparisonTab) {
    applySelection(switchTab(selection, next));
    setOwnNotice(null);
    setModelNotice(null);
    setSubmitError(null);
  }

  function toggleOwn(on: boolean) {
    const next = setOwnResponse(selection, on);
    setOwn(next.own);
    setOwnId(next.ownId);
    setOwnNotice(null);
    setSubmitError(null);
  }

  function toggleModel(modelId: string) {
    applySelection(togglePeerModel(selection, modelId, maxModels));
  }

  function removeModel(modelId: string) {
    applySelection(removeSelectedModel(selection, modelId));
    setOwnNotice(null);
  }

  function chooseAuthor(next: string) {
    if (!next) {
      setOwnId(null);
      setOwnNotice(null);
      return;
    }
    const result = chooseAuthorModel(selection, next, maxModels);
    setOwnId(result.state.ownId);
    setSelected(result.state.selected);
    setOwnNotice(result.notice);
    if (!result.notice) setModelNotice(null);
  }

  async function loadFile(
    nextFile: File,
    overrides?: { title?: string; categories?: string[] },
  ) {
    setFileError(null);
    applySelection({
      ...selectionRef.current,
      tab: 'upload',
      own: 'import',
      ownId: null,
    });
    try {
      validateFileSize(nextFile.size);
      const text = decodeUtf8(new Uint8Array(await nextFile.arrayBuffer()));
      const imported = parseConversationUpload(text, nextFile.name);
      const matched = matchModelFromFrontMatter(imported.model, models);
      const vendorMatches = matchVendorModels(imported.vendor, models);
      const soleVendorMatch =
        vendorMatches.length === 1 ? vendorMatches[0]! : null;

      setLoaded({
        file: nextFile,
        imported,
        sizeLabel: sizeLabel(nextFile.size, text),
      });
      setPrompt(imported.turns[0]?.prompt ?? imported.prompt ?? '');
      setTitle(overrides?.title ?? defaultTitleForImport(imported));
      titleTouched.current = Boolean(overrides?.title);
      if (overrides?.categories) {
        setSelectedCategories(
          categorySelection(
            overrides.categories.map((name) => ({
              slug: categorySlug(name),
              name,
            })),
            categoryLibrary,
          ),
        );
      }

      const author = matched ?? soleVendorMatch;
      if (author) {
        const result = chooseAuthorModel(
          { ...selectionRef.current, tab: 'upload', own: 'import', ownId: null },
          author.id,
          maxModels,
        );
        setOwnId(result.state.ownId);
        setSelected(result.state.selected);
        setOwnNotice(result.notice);
        setModelNotice(
          !matched && soleVendorMatch && result.state.ownId === soleVendorMatch.id
            ? `This looks like a ${vendorLabel(imported.vendor)} conversation, so we selected ${soleVendorMatch.displayName}. Change it if another model wrote the replies.`
            : null,
        );
      } else if (imported.vendor) {
        setOwnId(null);
        const name = vendorLabel(imported.vendor);
        setModelNotice(
          vendorMatches.length > 1
            ? `This looks like a ${name} conversation, which matches ${vendorMatches.length} models in the registry. Choose the one that generated the replies.`
            : `This looks like a ${name} conversation, but no registry model matches it. Choose the model that generated the replies.`,
        );
      } else if (imported.model) {
        setOwnId(null);
        setModelNotice(
          `We couldn't match “${imported.model}” to a model in the registry. Choose the model that generated this output.`,
        );
      } else {
        setOwnId(null);
        setModelNotice(null);
      }
    } catch (error) {
      setFileError(
        error instanceof UploadValidationError
          ? { code: error.code, message: error.message }
          : {
              code: 'unreadable_file',
              message:
                'That file could not be read as text. Export the conversation as markdown and try again.',
            },
      );
    }
  }

  function pickFile(file: File | undefined) {
    if (file) void loadFile(file);
  }

  function changePrompt(next: string) {
    setPrompt(next);
    // A bare markdown upload has no Prompt until the author types one, so keep
    // following it with the default title until the title is edited by hand.
    if (!titleTouched.current) {
      setTitle(summariseMarkdown(next, 80) || loaded?.imported.titleFromFile || '');
    }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!description.ready || submitting) return;

    setSubmitError(null);
    setSubmitting(true);

    try {
      const body = new FormData();
      if (tab === 'upload' && loaded) {
        body.set('file', loaded.file);
      } else if (own === 'paste') {
        body.set('author_output', authorOutput);
      }
      if (own && ownId) body.set('author_model_id', ownId);
      body.set('prompt', prompt);
      body.set('title', title);
      body.set('effort', String(effort));
      for (const category of selectedCategories) body.append('categories', category.name);
      for (const modelId of selected) body.append('model_ids', modelId);

      const response = await fetch('/api/comparisons', { method: 'POST', body });
      const payload = (await response.json().catch(() => null)) as
        | { id?: string; error?: { code?: string; message?: string } }
        | null;

      if (!response.ok || !payload?.id) {
        const failure = new Error(
          payload?.error?.message ?? 'Could not schedule this comparison. Try again.',
        ) as Error & { code?: string };
        failure.code = payload?.error?.code;
        throw failure;
      }

      router.push(`/comparisons/${payload.id}/job`);
    } catch (error) {
      setSubmitError({
        code:
          error instanceof UploadValidationError
            ? error.code
            : error instanceof Error && 'code' in error && error.code
              ? String(error.code)
              : 'schedule_failed',
        message:
          error instanceof Error
            ? error.message
            : 'Could not schedule this comparison. Try again.',
      });
      setSubmitting(false);
    }
  }

  const submitLabel = submitting
    ? 'Scheduling…'
    : description.ready
      ? `Run on ${plural(selected.length, 'model')}`
      : 'Run comparison';

  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader handle={handle} variant="page" showNew={false} />

      <main className="mx-auto flex w-full max-w-[1200px] flex-wrap items-start gap-x-12 gap-y-10 px-8 pb-20 pt-7">
        <form
          onSubmit={submit}
          className="flex min-w-0 shrink grow-[999] basis-[520px] flex-col gap-5"
        >
          <div className="flex flex-col gap-2.5 pb-2">
            <h1 className="m-0 font-heading text-[30px] font-medium leading-[1.15] tracking-[-0.02em]">
              New comparison
            </h1>
            <span className="max-w-[620px] text-[14.5px] font-normal leading-[1.6] text-neutral-300 [text-wrap:pretty]">
              Write a prompt and pick up to {maxModels} models. We call each
              model&apos;s hosted API and line the responses up side by side.
            </span>
          </div>

          <section
            aria-label="Step 1 · Prompt"
            className="flex flex-col gap-5 rounded-lg border border-neutral-700 bg-bg p-6"
          >
            <StepHeader number={1} title="Prompt" done={description.stepOneDone}>
              <SegmentedControl
                label="Prompt source"
                className="ml-auto w-full flex-col sm:w-auto sm:flex-row"
                itemClassName="h-[30px] px-3 text-[13px]"
                activeItemClassName="bg-neutral-700"
                value={tab}
                options={[
                  {
                    value: 'write',
                    label: 'Write a prompt',
                    icon: <PencilSimple size={14} aria-hidden />,
                  },
                  {
                    value: 'upload',
                    label: 'Upload a conversation',
                    icon: <UploadSimple size={14} aria-hidden />,
                  },
                ]}
                onChange={changeTab}
              />
            </StepHeader>

            <input
              ref={inputRef}
              type="file"
              accept=".md,.markdown,.txt"
              aria-label="Conversation file"
              className="sr-only"
              onChange={(event) => {
                pickFile(event.target.files?.[0]);
                event.target.value = '';
              }}
            />

            {tab === 'write' ? (
              <>
                <PromptEditor
                  value={prompt}
                  onChange={changePrompt}
                  label="Prompt"
                  aside={
                    prompt.length
                      ? `${prompt.length.toLocaleString('en-US')} / 10,000`
                      : undefined
                  }
                  rows={5}
                  placeholder="Write the prompt every model will answer…"
                />

                <div
                  className={cn(
                    'flex flex-col rounded-lg border transition-colors',
                    own === 'paste'
                      ? 'border-accent-700 bg-accent-900'
                      : 'border-neutral-700 bg-transparent',
                  )}
                >
                  <button
                    type="button"
                    role="switch"
                    aria-checked={own === 'paste'}
                    onClick={() => toggleOwn(own !== 'paste')}
                    className="flex items-start gap-3 px-4 py-3.5 text-left text-text"
                  >
                    <span
                      aria-hidden
                      className={cn(
                        'mt-0.5 grid h-[18px] w-[18px] flex-none place-items-center rounded-xs border',
                        own === 'paste'
                          ? 'border-accent bg-accent text-on-accent'
                          : 'border-neutral-600 bg-transparent',
                      )}
                    >
                      {own === 'paste' && <Check size={12} weight="bold" />}
                    </span>
                    <span className="flex flex-1 flex-col gap-[3px]">
                      <span className="text-[14px] font-medium">
                        Bring your own response
                      </span>
                      <span className="text-[13px] font-normal leading-[1.5] text-neutral-400 [text-wrap:pretty]">
                        Already ran this prompt somewhere? Paste one model&apos;s
                        reply. It becomes that model&apos;s answer and that model
                        isn&apos;t called again.
                      </span>
                    </span>
                    <span className="flex h-[22px] flex-none items-center rounded-xs bg-neutral-800 px-2 text-[12px] text-neutral-200">
                      Saves 1 call
                    </span>
                  </button>

                  {own === 'paste' && (
                    <div className="flex flex-col gap-3.5 px-4 pb-4 pl-[46px] pt-0.5">
                      <div className="max-w-[420px]">
                        <ModelListbox
                          label="Written by"
                          models={models}
                          value={ownId ?? ''}
                          onChange={chooseAuthor}
                        />
                      </div>
                      {ownNotice && (
                        <p
                          role="status"
                          className="m-0 flex items-start gap-2 text-[13px] font-normal leading-[1.5] text-neutral-300"
                        >
                          <WarningCircle
                            size={14}
                            className="mt-0.5 flex-none text-accent-300"
                            aria-hidden
                          />
                          {ownNotice}
                        </p>
                      )}
                      <label className="flex flex-col gap-2">
                        <span className={FIELD_LABEL}>Your response</span>
                        <textarea
                          value={authorOutput}
                          onChange={(event) => setAuthorOutput(event.target.value)}
                          rows={6}
                          maxLength={MAX_AUTHOR_OUTPUT_CHARS}
                          placeholder={
                            authorModel
                              ? `Paste what ${authorModel.displayName} wrote…`
                              : 'Paste the model’s reply…'
                          }
                          className={cn(
                            FIELD_INPUT,
                            'resize-y px-3.5 py-3 text-[14.5px] leading-[1.6]',
                          )}
                        />
                      </label>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <>
                <p className="m-0 text-[13px] font-normal leading-[1.6] text-neutral-400 [text-wrap:pretty]">
                  <span className='text-accent'>What is this:</span> This allows you to upload entire conversations as MD files, so
                  that it can be replayed on another model. Note: because your
                  own responses were dependent on your model&apos;s response,
                  this means that you&apos;ll effectively be &lsquo;talking
                  over&rsquo; the new models&apos; responses and shaping the
                  conversation according to your own session. It&apos;s not the
                  most accurate way to compare models but it&apos;s a rough tool
                  to quickly see how multi-turn conversations compare between
                  models.
                </p>
                {!loaded ? (
                  <>
                    <button
                      type="button"
                      onClick={() => inputRef.current?.click()}
                      onDragOver={(event) => {
                        event.preventDefault();
                        setDragging(true);
                      }}
                      onDragLeave={() => setDragging(false)}
                      onDrop={(event) => {
                        event.preventDefault();
                        setDragging(false);
                        pickFile(event.dataTransfer.files[0]);
                      }}
                      className={cn(
                        'flex w-full flex-col items-center gap-2.5 rounded-lg border-[1.5px] border-dashed px-6 py-9 text-center transition-colors',
                        dragging
                          ? 'border-accent bg-accent-900'
                          : 'border-neutral-600 bg-surface hover:border-accent-600',
                      )}
                    >
                      <UploadSimple size={26} className="text-neutral-300" aria-hidden />
                      <span className="text-[15px] font-medium text-text">
                        Drop a .md file, or{' '}
                        <span className="text-accent-300">browse</span>
                      </span>
                      <span className="max-w-[420px] text-[13px] font-normal leading-[1.55] text-neutral-400">
                        See below how to get the .md file:
                      </span>
                    </button>
                    <HowToGetThisFile />
                  </>
                ) : (
                  <div className="flex flex-col gap-5">
                    <div className="flex items-center gap-3.5 rounded-lg border border-neutral-800 bg-surface px-4 py-3.5">
                      <span className="grid h-9 w-9 flex-none place-items-center rounded-xs bg-accent-900 text-accent-200">
                        <FileText size={18} aria-hidden />
                      </span>
                      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="truncate text-[14.5px] font-medium">
                          {loaded.file.name}
                        </span>
                        <span className={cn('truncate', FIELD_HINT)}>
                          {loaded.sizeLabel} · {plural(previewTurns.length, 'turn')}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => inputRef.current?.click()}
                        className="btn-secondary flex-none"
                      >
                        Replace
                      </button>
                    </div>

                    <div
                      className={cn(
                        'grid gap-4',
                        loaded.imported.format !== 'ai-exporter' &&
                          '[grid-template-columns:repeat(auto-fit,minmax(240px,1fr))]',
                      )}
                    >
                      <div className="max-w-[420px]">
                        <ModelListbox
                          label="Generated by"
                          models={models}
                          value={ownId ?? ''}
                          onChange={chooseAuthor}
                        />
                      </div>

                      {loaded.imported.format !== 'ai-exporter' && (
                        <PromptEditor
                          value={prompt}
                          onChange={changePrompt}
                          label={`Prompt${loaded.imported.prompt ? ' · from front-matter' : ''}`}
                        />
                      )}
                    </div>

                    {ownNotice && (
                      <p
                        role="status"
                        className="m-0 flex items-start gap-2 text-[13px] font-normal leading-[1.5] text-neutral-300"
                      >
                        <WarningCircle
                          size={14}
                          className="mt-0.5 flex-none text-accent-300"
                          aria-hidden
                        />
                        {ownNotice}
                      </p>
                    )}

                    <section
                      aria-label={`Imported ${plural(previewTurns.length, 'turn')}`}
                      className="flex flex-col gap-3"
                    >
                      <div className="flex items-baseline justify-between gap-3">
                        <span className={FIELD_LABEL}>
                          Check every turn before running
                        </span>
                        <span className={FIELD_HINT}>
                          {plural(previewTurns.length, 'turn')}
                        </span>
                      </div>

                      <ol className="m-0 flex list-none flex-col gap-2.5 p-0">
                        {previewTurns.map((turn, index) => (
                          <li
                            key={`${index}-${turn.prompt.slice(0, 12)}`}
                            className="flex flex-col gap-3.5 rounded-lg border border-neutral-800 bg-surface px-5 py-[18px]"
                          >
                            <MicroLabel>Turn {index + 1}</MicroLabel>
                            <p className="m-0 max-w-[85%] self-end rounded-bubble bg-neutral-800 px-3.5 py-2.5 text-[14px] leading-[1.55] text-text [overflow-wrap:anywhere] [text-wrap:pretty]">
                              {summariseMarkdown(turn.prompt, 400) ||
                                'The Prompt field above will be used.'}
                            </p>
                            <div className="flex flex-col gap-1.5">
                              <span className="text-[12.5px] font-medium text-neutral-400">
                                Reply
                                {loaded.imported.vendors[index] ? (
                                  <span className="font-normal">
                                    {' '}
                                    · {vendorLabel(loaded.imported.vendors[index]!)}
                                  </span>
                                ) : null}
                              </span>
                              <p className="m-0 line-clamp-3 text-[14px] leading-[1.65] text-neutral-200 [overflow-wrap:anywhere]">
                                {summariseMarkdown(turn.authorOutput, 300)}
                              </p>
                            </div>
                          </li>
                        ))}
                      </ol>
                    </section>

                    {loaded.imported.warnings.map((warning) => (
                      <p
                        key={`${warning.code}-${warning.message}`}
                        role="status"
                        className="m-0 flex items-start gap-2 text-[13px] font-normal leading-[1.5] text-neutral-200"
                      >
                        <WarningCircle
                          size={14}
                          className="mt-0.5 flex-none text-accent-300"
                          aria-hidden
                        />
                        {warning.message}
                      </p>
                    ))}

                    {modelNotice && (
                      <p
                        role="status"
                        className="m-0 flex items-start gap-2 text-[13px] font-normal leading-[1.5] text-neutral-300"
                      >
                        <WarningCircle
                          size={14}
                          className="mt-0.5 flex-none text-accent-300"
                          aria-hidden
                        />
                        {modelNotice}
                      </p>
                    )}
                  </div>
                )}

                <span className="text-[13px] font-normal text-neutral-400">
                  Limits: {LIMITS_LABEL}
                </span>
              </>
            )}

            {tab === 'upload' && fileError && (
              <div
                role="alert"
                className="flex flex-col gap-1 text-[13px] font-normal leading-[1.5] text-danger"
              >
                <p className="m-0 flex items-start gap-2">
                  <WarningCircle size={14} className="mt-0.5 flex-none" aria-hidden />
                  {fileError.message}
                </p>
                <Link
                  href={EXPORT_GUIDE_PATH}
                  className="ml-[22px] font-medium text-accent-300 hover:text-accent-200"
                >
                  See how to fix an export
                </Link>
              </div>
            )}

            {hasAuthorReply && (
              <p className="m-0 text-[13px] leading-[1.5] text-neutral-400">
                {plural(turnCount, 'turn')} · ~
                {estimatedTokens.toLocaleString('en-US')} input tokens per model
              </p>
            )}
          </section>

          <section
            aria-label="Step 2 · Models to compare"
            className="flex flex-col gap-5 rounded-lg border border-neutral-700 bg-bg p-6"
          >
            <StepHeader
              number={2}
              title="Models to compare"
              done={description.stepTwoDone}
            >
              <span className="ml-auto text-[13px] font-normal text-neutral-400">
                {meta.countLabel}
              </span>
            </StepHeader>

            <PeerModelPicker
              models={models}
              authorModelId={description.authorModelId ?? ''}
              authorTag={
                description.authorModelId
                  ? own === 'paste'
                    ? 'PASTED'
                    : 'IMPORTED'
                  : null
              }
              helper={meta.helper}
              modelIds={selected}
              maxModels={maxModels}
              initialTab={initialClass}
              onToggle={toggleModel}
              onRemove={removeModel}
            />
          </section>

          <section
            aria-label="Step 3 · Details"
            className="flex flex-col gap-5 rounded-lg border border-neutral-700 bg-bg p-6"
          >
            <StepHeader
              number={3}
              title="Details"
              done={Boolean(title.trim() && selectedCategories.length)}
            />

            <label className="flex flex-col gap-2">
              <span className={cn('flex items-baseline justify-between gap-3', FIELD_LABEL)}>
                <span>Title</span>
                <span className={FIELD_HINT}>{title.length} / 200</span>
              </span>
              <input
                value={title}
                onChange={(event) => {
                  titleTouched.current = true;
                  setTitle(event.target.value);
                }}
                placeholder="What's being compared?"
                maxLength={200}
                className={cn(FIELD_INPUT, 'h-[42px] px-3.5 text-[14.5px]')}
              />
            </label>

            <CategoryPicker
              library={categoryLibrary}
              value={selectedCategories}
              onChange={setSelectedCategories}
            />

            <div className="flex flex-col gap-2.5" role="group" aria-label="Effort level">
              <span className={FIELD_LABEL}>Effort level</span>
              <div className="grid grid-cols-3 gap-2">
                {EFFORT_LEVELS.map((level) => {
                  const isSelected = effort === level.value;
                  return (
                    <button
                      key={level.value}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => setEffort(level.value)}
                      className={cn(
                        'flex flex-col items-start gap-1.5 rounded-xs border px-3.5 py-3 text-left transition-colors',
                        isSelected
                          ? 'border-accent-600 bg-accent-900'
                          : 'border-neutral-700 hover:border-accent-600',
                      )}
                    >
                      <span className="flex items-center gap-2 text-[14px] font-medium text-text">
                        <EffortGlyph effort={level.value} />
                        {level.label}
                      </span>
                      <span className="text-[12.5px] font-normal text-neutral-400">
                        {level.sub}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          {submitError && (
            <div
              role="alert"
              className="flex flex-col gap-1 rounded-lg border border-danger/40 bg-danger-surface px-3.5 py-2.5 text-[13px] font-normal leading-[1.5] text-danger"
            >
              <p className="m-0 flex items-start gap-2">
                <X size={14} className="mt-0.5 flex-none" aria-hidden />
                {submitError.message}
              </p>
              {tab === 'upload' && UPLOAD_ERROR_CODES.has(submitError.code) && (
                <Link
                  href={EXPORT_GUIDE_PATH}
                  className="ml-[22px] font-medium text-accent-300 hover:text-accent-200"
                >
                  See how to fix an export
                </Link>
              )}
            </div>
          )}

          <div className="flex flex-col gap-2.5 pt-1">
            <div className="flex flex-wrap items-center gap-4">
              <button
                type="submit"
                disabled={!description.ready || submitting}
                className={cn(
                  'btn-primary btn-lg',
                  submitting && 'bg-accent text-on-accent',
                )}
              >
                {submitting ? (
                  <CircleNotch size={15} className="anim-spin" aria-hidden />
                ) : (
                  <Play size={15} aria-hidden />
                )}
                {submitLabel}
              </button>
              <span className="text-[13px] font-normal leading-[1.5] text-neutral-300">
                {submitting
                  ? 'Creating the job and queueing its turns…'
                  : description.hint}
              </span>
            </div>
            {description.ready && (
              <span className="text-[12.5px] font-normal text-neutral-400">
                {description.estimate}
              </span>
            )}
          </div>
        </form>

        <ComparisonPreview
          className="shrink grow basis-[280px] max-w-[360px] lg:top-[93px]"
          first={
            previewFirst
              ? {
                  name: previewFirst.displayName,
                  monogram: previewFirst.monogram,
                  avatarUrl: previewFirst.avatarUrl,
                }
              : null
          }
          others={previewOthers.map((model) => ({
            name: model.displayName,
            monogram: model.monogram,
            avatarUrl: model.avatarUrl,
          }))}
          title={title}
          categories={selectedCategories}
          effort={effort}
          turnCount={turnCount}
          firstSnippet={firstSnippet}
          firstFallback="Generated after you run"
          secondFallback="Generated after you run"
          status={{ label: 'Draft', tone: 'draft' }}
          handle={handle}
          note="Live preview of the card other people will see."
        />
      </main>
    </div>
  );
}
