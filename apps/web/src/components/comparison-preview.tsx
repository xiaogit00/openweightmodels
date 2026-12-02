import type { CategoryRef } from '@owm/core/client';
import { Chip } from './ui/chip';
import { EffortGlyph } from './ui/effort-glyph';
import { InitialsBadge } from './ui/initials-badge';
import { MicroLabel } from './ui/micro-label';
import { ModelIcon } from './ui/model-icon';
import { cn, initials } from '@/lib/utils';

export type PreviewModel = {
  name: string;
  monogram: string;
  avatarUrl: string | null;
};

/**
 * The Board card shape, driven by form state. It mirrors the Board's card
 * pattern (surface, neutral-800 hairline, `--r-lg`, 18px gaps) without being a
 * second implementation of the clickable card: this one is inert and always a
 * Draft.
 */
export function ComparisonPreview({
  first,
  others,
  title,
  categories,
  effort,
  turnCount,
  firstSnippet,
  secondSnippet,
  firstFallback,
  secondFallback = 'Generated after scheduling',
  status,
  handle,
  note,
  className,
}: {
  first?: PreviewModel | null;
  others: PreviewModel[];
  title: string;
  categories: CategoryRef[];
  effort: number;
  turnCount?: number;
  firstSnippet?: string;
  secondSnippet?: string;
  /** Italic placeholder when the first reply has not been written yet. */
  firstFallback?: string;
  /** Italic placeholder when the second reply has not been written yet. */
  secondFallback?: string;
  status: { label: string; tone: 'draft' | 'generating' | 'ready' };
  handle: string;
  note: string;
  className?: string;
}) {
  const [second, ...rest] = others;
  const effortLabel = ['Low', 'Med', 'High'][Math.max(0, Math.min(2, effort - 1))];
  const category = categories[0]?.name;
  const generating = status.tone === 'generating';
  const ready = status.tone === 'ready';

  return (
    <aside
      className={cn(
        'flex flex-col gap-3 self-start lg:sticky lg:top-[76px]',
        className,
      )}
    >
      <MicroLabel>ON THE BOARD</MicroLabel>

      <div className="flex flex-col gap-[18px] rounded-lg border border-neutral-800 bg-surface px-5 pb-[18px] pt-5">
        <div className="flex min-w-0 items-center gap-2.5 text-[12px] text-neutral-300">
          <Chip
            className={cn(
              'h-[22px] px-2 text-[12px]',
              category ? 'text-neutral-200' : 'text-neutral-400',
            )}
          >
            {category ?? 'Category'}
          </Chip>
          <EffortGlyph effort={effort} title="Effort" />
          <span className="whitespace-nowrap">{effortLabel} effort</span>
          <span className="flex-1" />
          {turnCount !== undefined && (
            <span className="whitespace-nowrap">
              {turnCount} {turnCount === 1 ? 'turn' : 'turns'}
            </span>
          )}
        </div>

        <div
          className={cn(
            'line-clamp-2 font-heading text-[17px] font-medium leading-[1.35] tracking-[-0.01em] [text-wrap:pretty]',
            title ? 'text-text' : 'text-neutral-400',
          )}
        >
          {title || 'Your title appears here'}
        </div>

        <div className="flex flex-col gap-3.5">
          <div className="flex flex-col gap-1.5">
            <div className="flex min-w-0 items-center gap-2 text-[13px] text-neutral-200">
              <ModelIcon
                avatarUrl={first?.avatarUrl}
                monogram={first?.monogram ?? '–'}
                size={20}
                tone="accent"
              />
              <span className="truncate">{first?.name ?? 'Model'}</span>
            </div>
            <div
              className={cn(
                'line-clamp-2 text-[13.5px] leading-[1.6]',
                firstSnippet
                  ? 'text-neutral-300'
                  : firstFallback
                    ? 'italic text-neutral-400'
                    : 'text-neutral-300',
              )}
            >
              {firstSnippet || firstFallback || 'Model response preview'}
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex min-w-0 items-center gap-2 text-[13px] text-neutral-200">
              <ModelIcon
                avatarUrl={second?.avatarUrl}
                monogram={second?.monogram ?? '–'}
                size={20}
              />
              <span className="truncate">{second?.name ?? 'Compare to…'}</span>
              {rest.length > 0 && (
                <span className="flex-none whitespace-nowrap text-[12px] font-normal text-neutral-400">
                  +{rest.length} more
                </span>
              )}
            </div>
            <div
              className={cn(
                'line-clamp-2 text-[13.5px] leading-[1.6]',
                secondSnippet
                  ? 'text-neutral-300'
                  : 'italic text-neutral-400',
              )}
            >
              {secondSnippet || secondFallback}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 border-t border-neutral-800 pt-3.5 text-[12.5px] text-neutral-300">
          <InitialsBadge initials={initials(handle)} size={20} />
          <span className="text-neutral-200">@{handle}</span>
          <span>·</span>
          <span
            data-preview-status
            className={cn(
              'flex items-center gap-1.5',
              ready
                ? 'text-accent-200'
                : generating
                  ? 'text-accent-300'
                  : 'text-neutral-300',
            )}
          >
            <span
              aria-hidden
              className={cn(
                'h-1.5 w-1.5 rounded-full',
                ready
                  ? 'bg-accent-200'
                  : generating
                    ? 'anim-pulse-fast bg-accent-300'
                    : 'bg-neutral-500',
              )}
            />
            {status.label}
          </span>
        </div>
      </div>

      <span className="text-[13px] font-normal leading-[1.5] text-neutral-400 [text-wrap:pretty]">
        {note}
      </span>
    </aside>
  );
}
