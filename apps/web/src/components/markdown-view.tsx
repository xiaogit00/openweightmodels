'use client';

import { Fragment, useMemo } from 'react';
import katex from 'katex';
import type { AnnotationView, Block, Run } from '@owm/core/client';
import { ANNOTATION_KIND_META } from '@owm/core/client';
import { cn } from '@/lib/utils';
import { highlightCode, type CodeSegment } from './code-highlight';

type Props = {
  responseId: string;
  blocks: Block[];
  annotations: AnnotationView[];
  annOn: boolean;
  kindFilter: string;
  openId: string | null;
  onOpen: (annotationId: string, trigger: HTMLElement) => void;
};

function runStyle(run: Run, href: string | undefined) {
  return {
    fontWeight: run.marks.bold ? 600 : undefined,
    fontStyle: run.marks.italic ? 'italic' : undefined,
    textDecoration: href ? 'underline' : undefined,
    color: href ? 'var(--color-accent-300)' : undefined,
  } as React.CSSProperties;
}

const LINK_PROTOCOLS = new Set(['http:', 'https:', 'mailto:', 'tel:']);

/** Reject `javascript:`, `data:` and other unsafe schemes before rendering. */
export function safeHref(href: string | undefined): string | undefined {
  if (!href) return undefined;
  const trimmed = href.trim();
  if (!trimmed) return undefined;

  try {
    const url = new URL(trimmed, 'https://openweightmodels.invalid/');
    return LINK_PROTOCOLS.has(url.protocol) ? trimmed : undefined;
  } catch {
    return undefined;
  }
}

function externalLinkProps(href: string) {
  return /^(https?:)?\/\//i.test(href)
    ? { target: '_blank' as const, rel: 'noopener noreferrer nofollow ugc' }
    : {};
}

/**
 * Render LaTeX with KaTeX. `throwOnError: false` keeps an invalid expression
 * visible as its source instead of blanking the whole Response. KaTeX output
 * is trusted markup built from the TeX string, not raw HTML from the model.
 */
function MathNode({ text, display }: { text: string; display: boolean }) {
  const html = useMemo(
    () =>
      katex.renderToString(text, {
        displayMode: display,
        throwOnError: false,
        strict: 'ignore',
        trust: false,
      }),
    [text, display],
  );

  return (
    <span
      className={cn(
        'max-w-full',
        display ? 'block overflow-x-auto py-1' : 'inline-block align-baseline',
      )}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

type TextPiece = { text: string; annotation?: AnnotationView };

/** Annotations that overlap `[start, start + length)` on one Response. */
function visibleAnnotations(
  annotations: AnnotationView[],
  responseId: string,
  annOn: boolean,
  kindFilter: string,
  start: number,
  length: number,
) {
  if (!annOn) return [];

  return annotations
    .filter(
      (annotation) =>
        annotation.responseId === responseId &&
        (kindFilter === 'All' || annotation.kind === kindFilter) &&
        annotation.endOffset > start &&
        annotation.startOffset < start + length,
    )
    .sort((a, b) => a.startOffset - b.startOffset);
}

/** Split text at Annotation boundaries while keeping absolute offsets intact. */
function textPieces(text: string, start: number, visible: AnnotationView[]): TextPiece[] {
  const pieces: TextPiece[] = [];
  let cursor = 0;

  for (const annotation of visible) {
    const from = Math.max(0, annotation.startOffset - start);
    const to = Math.min(text.length, annotation.endOffset - start);
    if (to <= from) continue;
    if (from > cursor) pieces.push({ text: text.slice(cursor, from) });
    pieces.push({ text: text.slice(from, to), annotation });
    cursor = to;
  }

  if (cursor < text.length) pieces.push({ text: text.slice(cursor) });
  return pieces;
}

function AnnotationSpan({
  annotation,
  children,
  code = false,
  openId,
  onOpen,
}: {
  annotation: AnnotationView;
  children: React.ReactNode;
  code?: boolean;
  openId: string | null;
  onOpen: (annotationId: string, trigger: HTMLElement) => void;
}) {
  const open = openId === annotation.id;
  const kindLabel =
    ANNOTATION_KIND_META[annotation.kind as keyof typeof ANNOTATION_KIND_META]?.label ??
    'Annotation';

  return (
    <span
      id={`annotation-${annotation.id}`}
      data-annotation-span="1"
      data-annotation-id={annotation.id}
      role="button"
      tabIndex={0}
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-label={`Open ${kindLabel} annotation: ${annotation.quote}`}
      onClick={(event) => {
        // A link run wraps this span; opening the annotation must win over
        // navigating the surrounding anchor.
        event.preventDefault();
        event.stopPropagation();
        onOpen(annotation.id, event.currentTarget);
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        event.stopPropagation();
        onOpen(annotation.id, event.currentTarget);
      }}
      style={{
        // The accent fills the dark code background in both themes. Keeping
        // one translucent strength keeps `--code-fg` above 4.5:1 in dark,
        // where lime is much brighter than the light theme's red; the open
        // code span is marked with a ring instead of a stronger fill.
        background: code
          ? 'color-mix(in oklab, var(--color-accent) 30%, transparent)'
          : open
            ? 'var(--color-accent-800)'
            : 'var(--color-accent-900)',
        boxShadow:
          code && open
            ? 'inset 0 0 0 1px var(--color-accent), inset 0 -1.5px 0 var(--color-accent)'
            : 'inset 0 -1.5px 0 var(--color-accent)',
        cursor: 'pointer',
        borderRadius: 2,
      }}
    >
      {children}
    </span>
  );
}

function RunText({
  run,
  responseId,
  annotations,
  annOn,
  kindFilter,
  openId,
  onOpen,
}: Props & { run: Run }) {
  if (run.math) {
    return <MathNode text={run.text} display={Boolean(run.mathDisplay)} />;
  }

  const marks = run.marks;
  const visible = visibleAnnotations(
    annotations,
    responseId,
    annOn && run.annotatable,
    kindFilter,
    run.start,
    run.text.length,
  );
  const pieces = textPieces(run.text, run.start, visible);

  const href = safeHref(marks.href);

  const content = (
    <span
      data-run="1"
      data-response={responseId}
      data-start={run.start}
      data-annotatable={run.annotatable ? '1' : '0'}
      style={runStyle(run, href)}
      className={cn(
        marks.code &&
          'rounded-[var(--r)] bg-neutral-800 px-1 py-px text-[12.5px] text-neutral-200',
      )}
    >
      {pieces.length
        ? pieces.map((piece, index) =>
            piece.annotation ? (
              <AnnotationSpan
                key={index}
                annotation={piece.annotation}
                openId={openId}
                onOpen={onOpen}
              >
                {piece.text}
              </AnnotationSpan>
            ) : (
              <span key={index}>{piece.text}</span>
            ),
          )
        : run.text}
    </span>
  );

  if (!href) return content;

  return (
    <a
      href={href}
      {...externalLinkProps(href)}
      className="rounded-[2px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-300"
    >
      {content}
    </a>
  );
}

/** Syntax-highlighted code that still exposes Annotation spans. */
function CodeText({
  segments,
  baseStart,
  ...props
}: Props & { segments: CodeSegment[]; baseStart: number }) {
  const length = segments.reduce(
    (end, segment) => Math.max(end, segment.start + segment.text.length),
    0,
  );
  const visible = visibleAnnotations(
    props.annotations,
    props.responseId,
    props.annOn,
    props.kindFilter,
    baseStart,
    length,
  );

  const pieces: Array<TextPiece & { className?: string }> = [];
  for (const segment of segments) {
    for (const piece of textPieces(segment.text, baseStart + segment.start, visible)) {
      pieces.push({ ...piece, className: segment.className });
    }
  }

  // Keep one Annotation span across token boundaries; the highlight spans
  // nest inside it so keyboard users get a single tab stop per Annotation.
  const groups: Array<Array<TextPiece & { className?: string }>> = [];
  for (const piece of pieces) {
    const current = groups[groups.length - 1];
    if (current && current[0].annotation?.id === piece.annotation?.id) {
      current.push(piece);
    } else {
      groups.push([piece]);
    }
  }

  return (
    <>
      {groups.map((group, groupIndex) => {
        const content = group.map((piece, pieceIndex) => (
          <span key={pieceIndex} className={piece.className}>
            {piece.text}
          </span>
        ));
        const annotation = group[0].annotation;

        return annotation ? (
          <AnnotationSpan
            key={groupIndex}
            annotation={annotation}
            code
            openId={props.openId}
            onOpen={props.onOpen}
          >
            {content}
          </AnnotationSpan>
        ) : (
          <Fragment key={groupIndex}>{content}</Fragment>
        );
      })}
    </>
  );
}

function CodeBlock({
  block,
  ...props
}: Props & { block: Extract<Block, { type: 'code' }> }) {
  const segments = useMemo(
    () => highlightCode(block.text, block.lang),
    [block.text, block.lang],
  );

  return (
    <pre className="code-block px-4 py-3.5" tabIndex={0}>
      {block.annotatable ? (
        <span
          data-run="1"
          data-response={props.responseId}
          data-start={block.start}
          data-annotatable="1"
        >
          <CodeText segments={segments} baseStart={block.start} {...props} />
        </span>
      ) : (
        <CodeText segments={segments} baseStart={block.start} {...props} annOn={false} />
      )}
    </pre>
  );
}

function Inline({ runs, ...rest }: Props & { runs: Run[] }) {
  return (
    <>
      {runs.map((run, index) => (
        <RunText key={`${run.start}-${index}`} run={run} {...rest} />
      ))}
    </>
  );
}

const paragraph =
  'm-0 break-words text-[14.5px] font-normal leading-[1.7] text-neutral-100 [text-wrap:pretty]';

export function MarkdownView(props: Props) {
  const { blocks } = props;

  return (
    <div className="flex flex-col gap-3.5">
      {blocks.map((block, index) => {
        if (block.type === 'paragraph') {
          return (
            <p key={index} className={paragraph}>
              <Inline runs={block.runs} {...props} />
            </p>
          );
        }
        if (block.type === 'heading') {
          return (
            <p
              key={index}
              className={cn(
                'm-0 font-heading font-medium text-text',
                block.depth <= 2 ? 'text-[17px]' : 'text-[15px]',
              )}
            >
              <Inline runs={block.runs} {...props} />
            </p>
          );
        }
        if (block.type === 'code') {
          return <CodeBlock key={index} block={block} {...props} />;
        }
        if (block.type === 'math') {
          return <MathNode key={index} text={block.text} display />;
        }
        if (block.type === 'list') {
          const Tag = block.ordered ? 'ol' : 'ul';
          return (
            <Tag
              key={index}
              className="m-0 flex list-none flex-col gap-1.5 text-[14.5px] leading-[1.7] text-neutral-100"
            >
              {block.items.map((item, itemIndex) => (
                <li key={itemIndex} className="flex gap-2.5 pl-1">
                  <span
                    aria-hidden
                    className="min-w-4 shrink-0 text-[14px] leading-[1.7] text-neutral-400"
                  >
                    {block.ordered ? `${itemIndex + 1}.` : '•'}
                  </span>
                  <span className="min-w-0 flex-1 [text-wrap:pretty]">
                    <Inline runs={item} {...props} />
                  </span>
                </li>
              ))}
            </Tag>
          );
        }
        if (block.type === 'table') {
          return (
            <div
              key={index}
              role="region"
              aria-label="Table"
              tabIndex={0}
              className="overflow-x-auto rounded-md border border-neutral-800"
            >
              <table className="w-full border-collapse text-left text-[13.5px] leading-[1.6]">
                <thead className="bg-surface text-neutral-400">
                  <tr>
                    {block.header.map((cell, cellIndex) => (
                      <th
                        key={cellIndex}
                        scope="col"
                        className="px-3 py-2 align-top font-medium"
                        style={{ textAlign: block.align[cellIndex] ?? undefined }}
                      >
                        <Inline runs={cell} {...props} />
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {block.rows.map((row, rowIndex) => (
                    <tr key={rowIndex} className="border-t border-neutral-800 align-top">
                      {row.map((cell, cellIndex) => (
                        <td
                          key={cellIndex}
                          className="px-3 py-2 text-neutral-100"
                          style={{ textAlign: block.align[cellIndex] ?? undefined }}
                        >
                          <Inline runs={cell} {...props} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        if (block.type === 'blockquote') {
          return (
            <blockquote
              key={index}
              className="m-0 border-l-2 border-neutral-700 pl-3 text-neutral-300"
            >
              <div className="flex flex-col gap-2">
                {block.blocks.map((inner, innerIndex) =>
                  inner.type === 'paragraph' ? (
                    <p key={innerIndex} className="m-0 text-[14.5px] leading-[1.7]">
                      <Inline runs={inner.runs} {...props} />
                    </p>
                  ) : inner.type === 'math' ? (
                    <MathNode key={innerIndex} text={inner.text} display />
                  ) : null,
                )}
              </div>
            </blockquote>
          );
        }
        return <hr key={index} className="m-0 border-neutral-700" />;
      })}
    </div>
  );
}
