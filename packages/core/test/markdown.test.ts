import { describe, expect, it } from 'vitest';
import {
  AnnotationRangeError,
  annotatableRanges,
  buildBlocks,
  validateAnnotationRange,
} from '../src/domain/markdown';

function rangeError(action: () => unknown) {
  try {
    action();
    return null;
  } catch (error) {
    return error instanceof AnnotationRangeError ? error.code : 'unexpected';
  }
}

function runTexts(markdown: string) {
  return annotatableRanges(markdown).map((range) => range.text);
}

describe('annotatable runs', () => {
  it('records UTF-16 offsets into the raw markdown', () => {
    const markdown = 'Hello world';
    expect(annotatableRanges(markdown)).toEqual([
      { start: 0, end: 11, text: 'Hello world' },
    ]);

    expect(validateAnnotationRange(markdown, 0, 5)).toEqual({
      quote: 'Hello',
      start: 0,
      end: 5,
    });
  });

  it('counts an emoji as two UTF-16 code units so browser selection offsets match', () => {
    const markdown = 'Hello 😀 world';
    expect(annotatableRanges(markdown)).toEqual([
      { start: 0, end: 14, text: markdown },
    ]);

    expect(validateAnnotationRange(markdown, 6, 8)).toEqual({
      quote: '😀',
      start: 6,
      end: 8,
    });
  });

  it('counts CJK characters as one code unit each', () => {
    const markdown = 'A模型B';
    expect(validateAnnotationRange(markdown, 1, 3)).toEqual({
      quote: '模型',
      start: 1,
      end: 3,
    });
  });

  it('refuses raw markdown escapes because the decoded value drifts from the source', () => {
    expect(runTexts('\\*not italic\\*')).toEqual([]);
    expect(rangeError(() => validateAnnotationRange('\\*not italic\\*', 2, 6))).toBe(
      'unannotatable_range',
    );
  });

  it('refuses HTML entities for the same reason', () => {
    expect(runTexts('AT&amp;T')).toEqual([]);
  });

  it('keeps each formatting run separate so a selection cannot cross it', () => {
    const markdown = 'plain **bold** end';
    expect(annotatableRanges(markdown)).toEqual([
      { start: 0, end: 6, text: 'plain ' },
      { start: 8, end: 12, text: 'bold' },
      { start: 14, end: 18, text: ' end' },
    ]);

    expect(validateAnnotationRange(markdown, 8, 12).quote).toBe('bold');
    expect(rangeError(() => validateAnnotationRange(markdown, 0, 12))).toBe(
      'unannotatable_range',
    );
    expect(rangeError(() => validateAnnotationRange(markdown, 4, 9))).toBe(
      'unannotatable_range',
    );
  });

  it('refuses a selection that crosses inline code boundaries', () => {
    const markdown = 'run `go test` now';
    expect(validateAnnotationRange(markdown, 5, 12).quote).toBe('go test');
    expect(rangeError(() => validateAnnotationRange(markdown, 0, 12))).toBe(
      'unannotatable_range',
    );
  });

  it('refuses a selection that crosses a paragraph boundary', () => {
    const markdown = 'First para.\n\nSecond para.';
    expect(rangeError(() => validateAnnotationRange(markdown, 4, 16))).toBe(
      'unannotatable_range',
    );
  });
});

describe('code blocks', () => {
  it('annotates the contents of a fenced code block, not its fence', () => {
    const markdown = 'Intro.\n\n```go\nconst x = 1\n```\n';
    const start = markdown.indexOf('const x = 1');

    expect(annotatableRanges(markdown)).toContainEqual({
      start,
      end: start + 'const x = 1'.length,
      text: 'const x = 1',
    });
    expect(validateAnnotationRange(markdown, start, start + 5).quote).toBe('const');
    expect(rangeError(() => validateAnnotationRange(markdown, start - 1, start + 5))).toBe(
      'unannotatable_range',
    );
  });

  it('counts emoji inside a fenced code block as code units', () => {
    const markdown = '```\n🚀 go\n```\n';
    const start = markdown.indexOf('🚀');

    expect(validateAnnotationRange(markdown, start, start + 2)).toEqual({
      quote: '🚀',
      start,
      end: start + 2,
    });
  });

  it('renders an indented code block but leaves it unannotatable', () => {
    const markdown = 'Intro.\n\n    const x = 1\n';
    const code = buildBlocks(markdown).find((block) => block.type === 'code');

    expect(code).toMatchObject({ type: 'code', text: 'const x = 1', annotatable: false });
    expect(runTexts(markdown)).not.toContain('const x = 1');
  });
});

describe('tables', () => {
  const markdown = [
    '| Airline | Price |',
    '| --- | ---: |',
    '| Scoot | S$114 |',
    '| KLM | S$207 |',
  ].join('\n');

  it('parses a GFM table into structured cells instead of raw source', () => {
    const table = buildBlocks(markdown).find((block) => block.type === 'table');

    expect(table).toMatchObject({
      type: 'table',
      align: [null, 'right'],
      header: [[{ text: 'Airline' }], [{ text: 'Price' }]],
      rows: [
        [[{ text: 'Scoot' }], [{ text: 'S$114' }]],
        [[{ text: 'KLM' }], [{ text: 'S$207' }]],
      ],
    });
  });

  it('keeps table cells annotatable at their source offsets', () => {
    const start = markdown.indexOf('Scoot');

    expect(validateAnnotationRange(markdown, start, start + 'Scoot'.length)).toEqual({
      quote: 'Scoot',
      start,
      end: start + 'Scoot'.length,
    });
  });
});

describe('math', () => {
  it('parses inline LaTeX into a non-annotatable run', () => {
    const markdown = 'Tweedie: $x_t = x_0 + \\sigma\\varepsilon$ works.';
    const paragraph = buildBlocks(markdown).find((block) => block.type === 'paragraph');

    expect(paragraph).toMatchObject({
      type: 'paragraph',
      runs: [
        { text: 'Tweedie: ', annotatable: true },
        {
          text: 'x_t = x_0 + \\sigma\\varepsilon',
          annotatable: false,
          math: true,
        },
        { text: ' works.', annotatable: true },
      ],
    });

    expect(annotatableRanges(markdown)).toEqual([
      { start: 0, end: 9, text: 'Tweedie: ' },
      { start: markdown.indexOf(' works.'), end: markdown.length, text: ' works.' },
    ]);
  });

  it('keeps TeX underscores and asterisks out of markdown emphasis', () => {
    const paragraph = buildBlocks('$a_b * c_d$').find((block) => block.type === 'paragraph');

    expect(paragraph).toMatchObject({
      runs: [{ text: 'a_b * c_d', math: true, annotatable: false, marks: {} }],
    });
  });

  it('leaves a dollar price range as prose', () => {
    const markdown = 'The price is $5 and the cost is $10.';
    const paragraph = buildBlocks(markdown).find((block) => block.type === 'paragraph');

    expect(paragraph).toMatchObject({
      runs: [{ text: markdown, annotatable: true }],
    });
    expect(annotatableRanges(markdown)).toEqual([
      { start: 0, end: markdown.length, text: markdown },
    ]);
  });

  it('does not let a dollar amount pair with the next price and swallow prose', () => {
    const markdown =
      '- **Scoot — ~US$130–131** (Direct, ~2h 55m). Cheapest examples: 19 Jan → 1 Feb ($130), 25 Jan → 5 Feb ($130), 20 Jan → 27 Jan ($131) per deals.airhint.com.';
    const list = buildBlocks(markdown).find((block) => block.type === 'list');

    expect(list).toMatchObject({
      type: 'list',
      items: [
        [
          {
            text: 'Scoot — ~US$130–131',
            annotatable: true,
            marks: { bold: true },
          },
          {
            text: ' (Direct, ~2h 55m). Cheapest examples: 19 Jan → 1 Feb ($130), 25 Jan → 5 Feb ($130), 20 Jan → 27 Jan ($131) per deals.airhint.com.',
            annotatable: true,
            marks: {},
          },
        ],
      ],
    });
    expect(runTexts(markdown)).toEqual([
      'Scoot — ~US$130–131',
      ' (Direct, ~2h 55m). Cheapest examples: 19 Jan → 1 Feb ($130), 25 Jan → 5 Feb ($130), 20 Jan → 27 Jan ($131) per deals.airhint.com.',
    ]);
  });

  it('leaves a currency range in a table cell as prose', () => {
    const markdown = [
      '| Airline | Price |',
      '| --- | --- |',
      '| Scoot | S$114–S$117 |',
    ].join('\n');
    const table = buildBlocks(markdown).find((block) => block.type === 'table');

    expect(table).toMatchObject({
      rows: [[[{ text: 'Scoot' }], [{ text: 'S$114–S$117', annotatable: true }]]],
    });
  });

  it('does not treat an underscore between prices as TeX', () => {
    const markdown = 'Fares from $5 at my_site.com and $10.';
    const paragraph = buildBlocks(markdown).find((block) => block.type === 'paragraph');

    expect(paragraph).toMatchObject({
      runs: [{ text: markdown, annotatable: true }],
    });
  });

  it('leaves an ambiguous single-dollar span literal', () => {
    expect(buildBlocks('$x$')).toEqual([
      {
        type: 'paragraph',
        runs: [{ text: '$x$', start: 0, annotatable: true, marks: {} }],
      },
    ]);
  });

  it('splits several inline TeX spans out of one text run', () => {
    const paragraph = buildBlocks('a $b_i$ c $d_j$ e').find(
      (block) => block.type === 'paragraph',
    );

    expect(paragraph).toMatchObject({
      runs: [
        { text: 'a ', annotatable: true },
        { text: 'b_i', math: true, annotatable: false },
        { text: ' c ', annotatable: true },
        { text: 'd_j', math: true, annotatable: false },
        { text: ' e', annotatable: true },
      ],
    });
  });

  it('promotes inline TeX inside bold text without losing the mark', () => {
    const paragraph = buildBlocks('**Energy $E = mc^2$ here**').find(
      (block) => block.type === 'paragraph',
    );

    expect(paragraph).toMatchObject({
      runs: [
        { text: 'Energy ', annotatable: true, marks: { bold: true } },
        { text: 'E = mc^2', math: true, annotatable: false, marks: { bold: true } },
        { text: ' here', annotatable: true, marks: { bold: true } },
      ],
    });
  });

  it('parses display LaTeX as its own block', () => {
    const markdown = '$$\\mathbb{E}[x_0 \\mid x_t] = x_t$$';
    expect(buildBlocks(markdown)).toEqual([
      { type: 'math', text: '\\mathbb{E}[x_0 \\mid x_t] = x_t', start: 0 },
    ]);
  });

  it('keeps display math inside a sentence as a display run', () => {
    const markdown = 'Formula: $$E = mc^2$$ follows.';
    const paragraph = buildBlocks(markdown).find((block) => block.type === 'paragraph');

    expect(paragraph).toMatchObject({
      runs: [
        { text: 'Formula: ' },
        { text: 'E = mc^2', math: true, mathDisplay: true, annotatable: false },
        { text: ' follows.' },
      ],
    });
  });
});

describe('range validation', () => {
  const markdown = 'Hello world';

  it('rejects non-integer offsets', () => {
    expect(rangeError(() => validateAnnotationRange(markdown, 0.5, 3))).toBe('invalid_range');
    expect(rangeError(() => validateAnnotationRange(markdown, Number.NaN, 3))).toBe(
      'invalid_range',
    );
  });

  it('rejects empty and reversed ranges', () => {
    expect(rangeError(() => validateAnnotationRange(markdown, 3, 3))).toBe('invalid_range');
    expect(rangeError(() => validateAnnotationRange(markdown, 5, 3))).toBe('invalid_range');
  });

  it('rejects negative offsets and offsets past the end', () => {
    expect(rangeError(() => validateAnnotationRange(markdown, -1, 3))).toBe('invalid_range');
    expect(rangeError(() => validateAnnotationRange(markdown, 0, 12))).toBe('invalid_range');
  });

  it('rejects a whitespace-only quote', () => {
    expect(rangeError(() => validateAnnotationRange(markdown, 5, 6))).toBe('empty_quote');
  });

  it('allows adjacent ranges', () => {
    expect(validateAnnotationRange(markdown, 0, 5).quote).toBe('Hello');
    expect(validateAnnotationRange(markdown, 5, 11).quote).toBe(' world');
  });

  it('derives the quote from the run rather than trusting a client copy', () => {
    expect(validateAnnotationRange(markdown, 6, 11)).toEqual({
      quote: 'world',
      start: 6,
      end: 11,
    });
  });
});
