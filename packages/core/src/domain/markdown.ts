import { unified } from 'unified';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import remarkParse from 'remark-parse';

export type InlineMarks = {
  bold?: boolean;
  italic?: boolean;
  code?: boolean;
  href?: string;
};

export type Run = {
  text: string;
  start: number;
  annotatable: boolean;
  marks: InlineMarks;
  /** LaTeX source for a `$$…$$` run, or a `$…$` run that carries TeX syntax. */
  math?: boolean;
  /** A `$$…$$` run reads as display math even inside a paragraph. */
  mathDisplay?: boolean;
};

export type Block =
  | { type: 'paragraph'; runs: Run[] }
  | { type: 'heading'; depth: number; runs: Run[] }
  | { type: 'code'; text: string; start: number; annotatable: boolean; lang?: string }
  | { type: 'math'; text: string; start: number }
  | { type: 'list'; ordered: boolean; items: Run[][] }
  | {
      type: 'table';
      align: Array<'left' | 'right' | 'center' | null>;
      header: Run[][];
      rows: Run[][][];
    }
  | { type: 'blockquote'; blocks: Block[] }
  | { type: 'hr' };

type Positioned = {
  position?: {
    start?: { offset?: number | null };
    end?: { offset?: number | null };
  };
};

type InlineNode = Positioned & {
  type: string;
  value?: string;
  url?: string;
  alt?: string | null;
  children?: InlineNode[];
};

type BlockNode = Positioned & {
  type: string;
  depth?: number;
  value?: string;
  lang?: string | null;
  ordered?: boolean | null;
  align?: Array<'left' | 'right' | 'center' | null>;
  children?: BlockNode[];
  data?: unknown;
};

// Single-dollar math is off on purpose: a currency `$` would otherwise pair
// with the next price and swallow the prose (and any `**`/links) between them.
// `plainTextRuns` opts `$…$` spans back into math when they carry TeX syntax.
const parser = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkMath, { singleDollarTextMath: false });

function parseTree(markdown: string) {
  return parser.parse(markdown) as unknown as { children: BlockNode[] };
}

function startOf(node: Positioned): number | null {
  const offset = node.position?.start?.offset;
  return typeof offset === 'number' ? offset : null;
}

function endOf(node: Positioned): number | null {
  const offset = node.position?.end?.offset;
  return typeof offset === 'number' ? offset : null;
}

function mergeMarks(base: InlineMarks, extra: InlineMarks): InlineMarks {
  return { ...base, ...extra };
}

function inlineCodeRun(node: InlineNode, content: string, marks: InlineMarks): Run | null {
  const start = startOf(node);
  const end = endOf(node);
  const value = node.value ?? '';
  if (start === null || end === null || !value) return null;

  const raw = content.slice(start, end);
  const index = raw.indexOf(value);
  if (index < 0) return null;

  return {
    text: value,
    start: start + index,
    annotatable: true,
    marks: mergeMarks(marks, { code: true }),
  };
}

/** A `$…$` span must contain TeX punctuation to be math, not currency. */
const TEX_SYNTAX = /[\\_^{}]/;

/** A bare word inside `$…$` is prose, e.g. `$5 and the cost is $`. */
const BARE_WORD = /^[A-Za-z]{2,}$/;

/**
 * `$…$` no longer reaches the parser as math, so look for candidates in the
 * decoded text of a text node. Only spans with TeX syntax are promoted, and a
 * span containing an ordinary word is prose even when it has an underscore
 * (`$5 at my_site.com and $`). `$x$` stays literal because it is ambiguous.
 */
function looksLikeInlineMath(value: string): boolean {
  if (!TEX_SYNTAX.test(value)) return false;
  return !value.split(/\s+/).some((token) => BARE_WORD.test(token));
}

/**
 * Split a text node into text and TeX runs. `start` is the node's offset in the
 * raw markdown; only plain text nodes are split, so the offsets stay exact.
 */
function plainTextRuns(text: string, start: number, marks: InlineMarks): Run[] {
  const runs: Run[] = [];
  let cursor = 0;

  for (const match of text.matchAll(/\$([^$\n]+)\$/g)) {
    const inner = match[1];
    const index = match.index ?? 0;
    if (!looksLikeInlineMath(inner)) continue;
    if (/^\s/.test(inner) || /\s$/.test(inner)) continue;
    if (index > cursor) {
      runs.push({
        text: text.slice(cursor, index),
        start: start + cursor,
        annotatable: true,
        marks,
      });
    }
    runs.push({
      text: inner,
      // The delimiters are one code unit each, so the run starts after `$`.
      start: start + index + 1,
      annotatable: false,
      marks,
      math: true,
    });
    cursor = index + match[0].length;
  }

  if (cursor < text.length) {
    runs.push({
      text: text.slice(cursor),
      start: start + cursor,
      annotatable: true,
      marks,
    });
  }

  return runs;
}

function inlineRuns(
  nodes: InlineNode[] | undefined,
  content: string,
  marks: InlineMarks = {},
): Run[] {
  const runs: Run[] = [];

  for (const node of nodes ?? []) {
    switch (node.type) {
      case 'text': {
        const start = startOf(node);
        const end = endOf(node);
        const value = node.value ?? '';
        if (start === null || end === null || !value) break;
        const raw = content.slice(start, end);
        // An escaped text node's decoded value is shorter than its source, so
        // offsets into it would drift. Render it, but do not split math out.
        if (raw !== value) {
          runs.push({ text: value, start, annotatable: false, marks });
          break;
        }
        runs.push(...plainTextRuns(value, start, marks));
        break;
      }
      case 'inlineCode': {
        const run = inlineCodeRun(node, content, marks);
        if (run) runs.push(run);
        break;
      }
      case 'strong':
        runs.push(...inlineRuns(node.children, content, mergeMarks(marks, { bold: true })));
        break;
      case 'emphasis':
        runs.push(...inlineRuns(node.children, content, mergeMarks(marks, { italic: true })));
        break;
      case 'delete':
        runs.push(...inlineRuns(node.children, content, marks));
        break;
      case 'inlineMath': {
        const start = startOf(node);
        const end = endOf(node);
        if (start === null || !node.value) break;
        const raw = end === null ? '' : content.slice(start, end);
        // Single-dollar math is disabled, so only `$$…$$` reaches this branch.
        runs.push({
          text: node.value,
          start,
          annotatable: false,
          marks,
          math: true,
          mathDisplay: raw.startsWith('$$'),
        });
        break;
      }
      case 'link':
        runs.push(
          ...inlineRuns(
            node.children,
            content,
            mergeMarks(marks, { href: node.url ?? undefined }),
          ),
        );
        break;
      case 'break':
        runs.push({ text: '\n', start: startOf(node) ?? 0, annotatable: false, marks });
        break;
      case 'image': {
        const start = startOf(node);
        if (start !== null && node.alt) {
          runs.push({ text: node.alt, start, annotatable: false, marks });
        }
        break;
      }
      case 'html': {
        const start = startOf(node);
        const end = endOf(node);
        if (start !== null && end !== null) {
          runs.push({
            text: content.slice(start, end),
            start,
            annotatable: false,
            marks,
          });
        }
        break;
      }
      default:
        if (node.children) {
          runs.push(...inlineRuns(node.children, content, marks));
        }
        break;
    }
  }

  return runs;
}

function codeBlock(node: BlockNode, content: string): Block | null {
  const start = startOf(node);
  const end = endOf(node);
  const value = node.value ?? '';
  if (start === null || end === null) return null;

  const raw = content.slice(start, end);
  let valueStart: number | null = null;

  const fenced = raw.startsWith('```') || raw.startsWith('~~~');
  if (!fenced) {
    // An indented block's raw slice starts with its indentation, so an offset
    // into the decoded value would drift. Render it, but do not annotate it.
    return {
      type: 'code',
      text: value,
      start,
      annotatable: false,
      lang: node.lang ?? undefined,
    };
  }

  const firstNewline = raw.indexOf('\n');
  if (firstNewline >= 0) valueStart = start + firstNewline + 1;
  if (valueStart === null || content.slice(valueStart, valueStart + value.length) !== value) {
    const index = raw.indexOf(value);
    valueStart = index >= 0 ? start + index : null;
  }

  const annotatable =
    valueStart !== null && content.slice(valueStart, valueStart + value.length) === value;

  return {
    type: 'code',
    text: value,
    start: valueStart ?? start,
    annotatable,
    lang: node.lang ?? undefined,
  };
}

function listItemRuns(node: BlockNode, content: string): Run[] {
  const runs: Run[] = [];
  for (const child of node.children ?? []) {
    if (child.type === 'paragraph' || child.type === 'heading') {
      runs.push(...inlineRuns(child.children as InlineNode[], content));
    } else if (child.type === 'list') {
      for (const item of child.children ?? []) {
        runs.push(...listItemRuns(item, content));
      }
    }
  }
  return runs;
}

function tableCells(node: BlockNode | undefined, content: string): Run[][] {
  return (node?.children ?? []).map((cell) =>
    inlineRuns(cell.children as InlineNode[], content),
  );
}

function blockNodes(nodes: BlockNode[], content: string): Block[] {
  const blocks: Block[] = [];

  for (const node of nodes) {
    switch (node.type) {
      case 'paragraph': {
        const children = (node.children ?? []) as InlineNode[];
        // A paragraph that is exactly one display-math expression becomes a
        // display block, so it can break out of the text column and centre.
        const only = children.length === 1 ? children[0] : null;
        if (only?.type === 'inlineMath') {
          const start = startOf(only);
          const end = endOf(only);
          const raw = start !== null && end !== null ? content.slice(start, end) : '';
          if (start !== null && only.value && raw.startsWith('$$')) {
            blocks.push({ type: 'math', text: only.value, start });
            break;
          }
        }
        const runs = inlineRuns(children, content);
        if (runs.length) blocks.push({ type: 'paragraph', runs });
        break;
      }
      case 'heading': {
        const runs = inlineRuns(node.children as InlineNode[], content);
        blocks.push({ type: 'heading', depth: node.depth ?? 1, runs });
        break;
      }
      case 'code': {
        const block = codeBlock(node, content);
        if (block) blocks.push(block);
        break;
      }
      case 'math': {
        const start = startOf(node);
        if (start !== null && node.value) {
          blocks.push({ type: 'math', text: node.value, start });
        }
        break;
      }
      case 'list': {
        blocks.push({
          type: 'list',
          ordered: Boolean(node.ordered),
          items: (node.children ?? []).map((item) => listItemRuns(item, content)),
        });
        break;
      }
      case 'blockquote': {
        blocks.push({ type: 'blockquote', blocks: blockNodes(node.children ?? [], content) });
        break;
      }
      case 'thematicBreak':
        blocks.push({ type: 'hr' });
        break;
      case 'html': {
        const start = startOf(node);
        const end = endOf(node);
        if (start !== null && end !== null) {
          blocks.push({
            type: 'paragraph',
            runs: [
              {
                text: content.slice(start, end),
                start,
                annotatable: false,
                marks: {},
              },
            ],
          });
        }
        break;
      }
      case 'table': {
        const [header, ...rows] = node.children ?? [];
        blocks.push({
          type: 'table',
          align: node.align ?? [],
          header: tableCells(header, content),
          rows: rows.map((row) => tableCells(row, content)),
        });
        break;
      }
      default:
        break;
    }
  }

  return blocks;
}

export function buildBlocks(markdown: string): Block[] {
  try {
    return blockNodes(parseTree(markdown).children, markdown);
  } catch {
    return [
      {
        type: 'paragraph',
        runs: [{ text: markdown, start: 0, annotatable: false, marks: {} }],
      },
    ];
  }
}

export type AnnotatableRun = {
  start: number;
  end: number;
  text: string;
};

export function collectAnnotatableRuns(blocks: Block[], out: AnnotatableRun[] = []) {
  for (const block of blocks) {
    if (block.type === 'paragraph' || block.type === 'heading') {
      for (const run of block.runs) {
        if (run.annotatable) {
          out.push({ start: run.start, end: run.start + run.text.length, text: run.text });
        }
      }
    } else if (block.type === 'code') {
      if (block.annotatable) {
        out.push({ start: block.start, end: block.start + block.text.length, text: block.text });
      }
    } else if (block.type === 'list') {
      for (const item of block.items) {
        for (const run of item) {
          if (run.annotatable) {
            out.push({ start: run.start, end: run.start + run.text.length, text: run.text });
          }
        }
      }
    } else if (block.type === 'table') {
      for (const row of [block.header, ...block.rows]) {
        for (const cell of row) {
          for (const run of cell) {
            if (run.annotatable) {
              out.push({ start: run.start, end: run.start + run.text.length, text: run.text });
            }
          }
        }
      }
    } else if (block.type === 'blockquote') {
      collectAnnotatableRuns(block.blocks, out);
    }
  }
  return out;
}

export function annotatableRanges(markdown: string) {
  return collectAnnotatableRuns(buildBlocks(markdown));
}

export type AnnotationRange = {
  quote: string;
  start: number;
  end: number;
};

export class AnnotationRangeError extends Error {
  readonly code: string;
  readonly status = 400;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'AnnotationRangeError';
    this.code = code;
  }
}

export function validateAnnotationRange(
  markdown: string,
  start: number,
  end: number,
): AnnotationRange {
  if (!Number.isInteger(start) || !Number.isInteger(end)) {
    throw new AnnotationRangeError('invalid_range', 'Annotation offsets must be integers.');
  }
  if (start < 0 || end <= start || end > markdown.length) {
    throw new AnnotationRangeError('invalid_range', 'That selection is out of range.');
  }

  const run = annotatableRanges(markdown).find(
    (candidate) => start >= candidate.start && end <= candidate.end,
  );

  if (!run) {
    throw new AnnotationRangeError(
      'unannotatable_range',
      'Select text inside a single run — not across formatting or code boundaries.',
    );
  }

  const quote = run.text.slice(start - run.start, end - run.start);
  if (!quote.trim()) {
    throw new AnnotationRangeError('empty_quote', 'Select some text to annotate.');
  }

  return { quote, start, end };
}
