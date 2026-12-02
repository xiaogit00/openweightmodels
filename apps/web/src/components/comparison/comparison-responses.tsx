'use client';

import { Check, Copy, WarningCircle } from '@phosphor-icons/react';
import { isPendingResponse } from '@owm/core/client';
import type { AnnotationView, Block, Run } from '@owm/core/client';
import { cn } from '@/lib/utils';
import { otherSide, type ComparisonSide } from '@/lib/comparison-sides';
import { MarkdownView } from '../markdown-view';
import { MicroLabel } from '../ui/micro-label';
import { ModelIcon } from '../ui/model-icon';
import { ModelPicker, type ModelPickerProps } from './model-picker';
import { GeneratingState, TurnStateLine } from './turn-state';
import type {
  AddableModel,
  ComparisonResponseView,
  RunAction,
  TurnInfo,
} from './types';

export type ComparisonSidesPicker = Pick<
  ModelPickerProps,
  | 'responses'
  | 'replayInProgress'
  | 'authorModelSlug'
  | 'provenance'
  | 'canAdd'
  | 'atCap'
  | 'models'
  | 'addingModelId'
  | 'addError'
  | 'turnCount'
> & {
  openMenu: ComparisonSide | null;
  onOpenChange: (side: ComparisonSide, open: boolean) => void;
  onAssign: (side: ComparisonSide, slug: string) => void;
  onAdd: (side: ComparisonSide, model: AddableModel) => void;
  onSwap: () => void;
};

export type ComparisonResponsesProps = {
  turns: TurnInfo[];
  multiTurn: boolean;
  responseList: ComparisonResponseView[];
  sides: {
    left: ComparisonResponseView | null;
    right: ComparisonResponseView | null;
  };
  annOn: boolean;
  kind: string;
  annotations: AnnotationView[];
  openAnnotationId: string | null;
  onOpenAnnotation: (annotationId: string, trigger: HTMLElement) => void;
  /** 1-based Turn where a stopped Replay ends, keyed by Model slug. */
  stoppedAtBySlug: ReadonlyMap<string, number>;
  isAuthor: boolean;
  runBusy: { id: string; action: RunAction } | null;
  runError: { id: string; message: string } | null;
  onRun: (response: ComparisonResponseView, action: RunAction) => void;
  copiedResponseId: string | null;
  onCopyResponse: (response: ComparisonResponseView) => void;
  picker: ComparisonSidesPicker;
};

function turnMeta(response: ComparisonResponseView | null | undefined) {
  if (!response || response.status !== 'done') return '';
  return `${response.tokens.toLocaleString()} tok`;
}

function runText(run: Run): string {
  if (!run.math) return run.text;
  return `${run.mathDisplay ? '$$' : '$'}${run.text}${run.mathDisplay ? '$$' : '$'}`;
}

function blocksToText(blocks: Block[]): string {
  return blocks
    .map((block) => {
      if (block.type === 'paragraph' || block.type === 'heading') {
        return block.runs.map(runText).join('');
      }
      if (block.type === 'code') return block.text;
      if (block.type === 'math') return `$$${block.text}$$`;
      if (block.type === 'list') {
        return block.items
          .map(
            (item, index) =>
              `${block.ordered ? `${index + 1}. ` : '• '}${item
                .map(runText)
                .join('')}`,
          )
          .join('\n');
      }
      if (block.type === 'blockquote') return blocksToText(block.blocks);
      if (block.type === 'table') {
        return [block.header, ...block.rows]
          .map((row) =>
            row.map((cell) => cell.map(runText).join('')).join(' | '),
          )
          .join('\n');
      }
      return '';
    })
    .filter(Boolean)
    .join('\n\n');
}

export function copyResponseText(response: ComparisonResponseView): string {
  return blocksToText(response.blocks);
}

type CellProps = {
  side: ComparisonSide;
  turn: TurnInfo;
  index: number;
  multiTurn: boolean;
  response: ComparisonResponseView | null | undefined;
  model: ComparisonResponseView | null;
  annOn: boolean;
  kind: string;
  annotations: AnnotationView[];
  openAnnotationId: string | null;
  onOpenAnnotation: (annotationId: string, trigger: HTMLElement) => void;
  stoppedAtTurn: number | null;
  turnCount: number;
  isAuthor: boolean;
  runBusy: { id: string; action: RunAction } | null;
  runError: { id: string; message: string } | null;
  onRun: (response: ComparisonResponseView, action: RunAction) => void;
  copiedResponseId: string | null;
  onCopyResponse: (response: ComparisonResponseView) => void;
};

function ResponseCell({
  side,
  turn,
  index,
  multiTurn,
  response,
  model,
  annOn,
  kind,
  annotations,
  openAnnotationId,
  onOpenAnnotation,
  stoppedAtTurn,
  turnCount,
  isAuthor,
  runBusy,
  runError,
  onRun,
  copiedResponseId,
  onCopyResponse,
}: CellProps) {
  const done = response?.status === 'done';
  const pending = Boolean(response && isPendingResponse(response.status));
  const failed = response?.status === 'failed';
  const name = response?.model.name ?? model?.model.name ?? 'Model';
  const monogram = response?.model.monogram ?? model?.model.monogram ?? '–';
  const avatarUrl = response?.model.avatarUrl ?? model?.model.avatarUrl ?? null;
  // The accent tile follows the author-supplied Response to whichever side it
  // sits on; platform Models are always neutral.
  const authorSupplied =
    (response?.source ?? model?.source) === 'author';
  const meta = turnMeta(response);

  return (
    <div
      data-side={side}
      className={cn(
        'flex min-w-0 flex-col gap-5 border-x border-neutral-700 bg-bg px-6 pb-3 pt-6',
        index > 0 && 'border-t border-t-neutral-800',
        side === 'right' &&
          'max-[800px]:border-t max-[800px]:border-t-neutral-800',
      )}
    >
      {multiTurn && (
        <div className="flex items-center gap-2.5">
          <MicroLabel>Turn {index + 1}</MicroLabel>
          <div className="flex-1" />
          {meta && <span className="text-[12px] text-neutral-400">{meta}</span>}
        </div>
      )}

      <div
        data-turn-prompt
        className={cn(
          'max-w-[85%] self-end whitespace-pre-wrap break-words rounded-[var(--r-bubble)] bg-neutral-800 px-4 py-3 text-[14.5px] leading-[1.55] text-neutral-100 [text-wrap:pretty]',
          side === 'right' && 'max-[800px]:hidden',
        )}
      >
        {turn.prompt}
      </div>

      <div className="flex flex-col gap-3.5">
        <div className="flex items-center gap-2">
          <ModelIcon
            avatarUrl={avatarUrl}
            monogram={monogram}
            size={24}
            tone={authorSupplied ? 'accent' : 'neutral'}
          />
          <span className="text-[13px] font-medium text-neutral-300">{name}</span>
        </div>

        {done && response ? (
          <>
            <MarkdownView
              responseId={response.id}
              blocks={response.blocks}
              annotations={annotations}
              annOn={annOn}
              kindFilter={kind}
              openId={openAnnotationId}
              onOpen={onOpenAnnotation}
            />
            <div className="-ml-1.5 flex">
              <button
                type="button"
                aria-label="Copy response"
                title="Copy response"
                onClick={() => onCopyResponse(response)}
                className="grid h-7 w-7 place-items-center rounded-[var(--r)] text-neutral-400 transition-colors hover:bg-surface hover:text-text"
              >
                {copiedResponseId === response.id ? (
                  <Check size={15} aria-hidden />
                ) : (
                  <Copy size={15} aria-hidden />
                )}
              </button>
            </div>
          </>
        ) : pending && response ? (
          <GeneratingState response={response} />
        ) : (
          <div className="flex flex-col gap-2.5">
            <TurnStateLine
              response={response}
              stoppedAtTurn={stoppedAtTurn}
              turnNumber={turn.position + 1}
              turnCount={turnCount}
            />
            {failed && isAuthor && response && (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={Boolean(runBusy)}
                    onClick={() => onRun(response, 'retry')}
                    className="btn-secondary h-8 disabled:opacity-45"
                  >
                    {runBusy?.id === response.id && runBusy.action === 'retry'
                      ? 'Retrying…'
                      : 'Retry'}
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(runBusy)}
                    onClick={() => onRun(response, 'dismiss')}
                    className="btn-secondary h-8 disabled:opacity-45"
                  >
                    {runBusy?.id === response.id && runBusy.action === 'dismiss'
                      ? 'Skipping…'
                      : 'Skip remaining'}
                  </button>
                </div>
                {runError?.id === response.id && (
                  <span
                    className="flex items-center gap-1.5 text-[12px] text-danger"
                    role="alert"
                  >
                    <WarningCircle size={13} aria-hidden />
                    {runError.message}
                  </span>
                )}
              </>
            )}
            {failed && !multiTurn && (
              <span className="flex items-start gap-1.5 text-[12.5px] leading-[1.55] text-neutral-400">
                <WarningCircle size={13} className="mt-px shrink-0" aria-hidden />
                {isAuthor
                  ? 'Only you can see this failed response. Readers still see the comparison without it.'
                  : 'This response is not visible to readers.'}
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Two continuous response cards. Both headers are the same Model picker; the
 * right header carries the swap button in the 16px column gap. The header row
 * sticks under the site header; each Turn is one row so both columns start at
 * the same height. Below 800px the columns stack in Prompt → left → right
 * order and the headers stop sticking.
 */
export function ComparisonResponses({
  turns,
  multiTurn,
  responseList,
  sides,
  annOn,
  kind,
  annotations,
  openAnnotationId,
  onOpenAnnotation,
  stoppedAtBySlug,
  isAuthor,
  runBusy,
  runError,
  onRun,
  copiedResponseId,
  onCopyResponse,
  picker,
}: ComparisonResponsesProps) {
  const sideResponse = (side: ComparisonSide, position: number) => {
    const slug = sides[side]?.model.slug;
    if (!slug) return null;
    return (
      responseList.find(
        (response) =>
          response.model.slug === slug && response.turn.position === position,
      ) ?? null
    );
  };

  const renderPicker = (side: ComparisonSide) => (
    <ModelPicker
      side={side}
      active={sides[side]}
      other={sides[otherSide(side)]}
      responses={picker.responses}
      replayInProgress={picker.replayInProgress}
      authorModelSlug={picker.authorModelSlug}
      provenance={picker.provenance}
      canAdd={picker.canAdd}
      atCap={picker.atCap}
      models={picker.models}
      addingModelId={picker.addingModelId}
      addError={picker.addError}
      turnCount={picker.turnCount}
      open={picker.openMenu === side}
      onOpenChange={(open) => picker.onOpenChange(side, open)}
      onAssign={(slug) => picker.onAssign(side, slug)}
      onAdd={(model) => picker.onAdd(side, model)}
      onSwap={picker.onSwap}
    />
  );

  return (
    <div>
      <div className="z-10 grid grid-cols-1 gap-x-4 min-[800px]:sticky min-[800px]:top-[53px] min-[800px]:grid-cols-2">
        {renderPicker('left')}
        {renderPicker('right')}
      </div>

      <div className="grid grid-cols-1 gap-x-4 min-[800px]:grid-cols-2">
        {turns.map((turn, index) => (
          <section
            key={turn.position}
            data-turn={turn.position + 1}
            data-turn-section={turn.position}
            className="col-span-1 grid min-w-0 grid-cols-1 gap-x-4 min-[800px]:col-span-2 min-[800px]:grid-cols-2"
          >
            <ResponseCell
              side="left"
              turn={turn}
              index={index}
              multiTurn={multiTurn}
              response={sideResponse('left', turn.position)}
              model={sides.left}
              annOn={annOn}
              kind={kind}
              annotations={annotations}
              openAnnotationId={openAnnotationId}
              onOpenAnnotation={onOpenAnnotation}
              stoppedAtTurn={stoppedAtBySlug.get(sides.left?.model.slug ?? '') ?? null}
              turnCount={turns.length}
              isAuthor={isAuthor}
              runBusy={runBusy}
              runError={runError}
              onRun={onRun}
              copiedResponseId={copiedResponseId}
              onCopyResponse={onCopyResponse}
            />
            <ResponseCell
              side="right"
              turn={turn}
              index={index}
              multiTurn={multiTurn}
              response={sideResponse('right', turn.position)}
              model={sides.right}
              annOn={annOn}
              kind={kind}
              annotations={annotations}
              openAnnotationId={openAnnotationId}
              onOpenAnnotation={onOpenAnnotation}
              stoppedAtTurn={stoppedAtBySlug.get(sides.right?.model.slug ?? '') ?? null}
              turnCount={turns.length}
              isAuthor={isAuthor}
              runBusy={runBusy}
              runError={runError}
              onRun={onRun}
              copiedResponseId={copiedResponseId}
              onCopyResponse={onCopyResponse}
            />
          </section>
        ))}

        <div className="hidden h-4 rounded-b-lg border-x border-b border-neutral-700 bg-bg min-[800px]:block" />
        <div className="h-4 rounded-b-lg border-x border-b border-neutral-700 bg-bg" />
      </div>
    </div>
  );
}
