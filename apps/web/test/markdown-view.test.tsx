import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { AnnotationView } from '@owm/core/client';
import { MarkdownView, safeHref } from '../src/components/markdown-view';

function renderLink(href: string) {
  return renderToStaticMarkup(
    <MarkdownView
      responseId="response-1"
      blocks={[
        {
          type: 'paragraph',
          runs: [{ text: 'docs', start: 0, annotatable: true, marks: { href } }],
        },
      ]}
      annotations={[]}
      annOn={false}
      kindFilter="All"
      openId={null}
      onOpen={() => {}}
    />,
  );
}

function annotation(overrides: Partial<AnnotationView> = {}): AnnotationView {
  return {
    id: 'annotation-1',
    responseId: 'response-1',
    kind: 'good',
    startOffset: 6,
    endOffset: 12,
    quote: 'answer',
    createdAt: '2026-01-01T00:00:00.000Z',
    author: {
      id: 'user-1',
      handle: 'mira',
      avatarUrl: null,
      image: null,
    },
    votes: 0,
    voted: false,
    thread: [],
    ...overrides,
  };
}

describe('safeHref', () => {
  it('accepts web, mail and relative links', () => {
    expect(safeHref('https://example.com/path?q=1')).toBe('https://example.com/path?q=1');
    expect(safeHref('http://example.com')).toBe('http://example.com');
    expect(safeHref('mailto:hello@example.com')).toBe('mailto:hello@example.com');
    expect(safeHref('tel:+6512345678')).toBe('tel:+6512345678');
    expect(safeHref('/comparisons/123')).toBe('/comparisons/123');
    expect(safeHref('#section')).toBe('#section');
    expect(safeHref('  https://example.com  ')).toBe('https://example.com');
  });

  it('rejects scripts and other unsafe schemes', () => {
    expect(safeHref('javascript:alert(1)')).toBeUndefined();
    expect(safeHref(' JavaScript:alert(1)')).toBeUndefined();
    expect(safeHref('java\nscript:alert(1)')).toBeUndefined();
    expect(safeHref('data:text/html,<script>alert(1)</script>')).toBeUndefined();
    expect(safeHref('vbscript:msgbox(1)')).toBeUndefined();
    expect(safeHref('')).toBeUndefined();
    expect(safeHref(undefined)).toBeUndefined();
  });
});

describe('link rendering', () => {
  it('renders a markdown link as an anchor that opens in a new tab', () => {
    const markup = renderLink('https://example.com/docs');

    expect(markup).toContain('<a href="https://example.com/docs"');
    expect(markup).toContain('target="_blank"');
    expect(markup).toContain('rel="noopener noreferrer nofollow ugc"');
  });

  it('does not render an anchor for an unsafe scheme', () => {
    const markup = renderLink('javascript:alert(1)');

    expect(markup).not.toContain('<a ');
    expect(markup).toContain('docs');
  });
});

describe('code rendering', () => {
  function renderCode(annotations: AnnotationView[] = []) {
    return renderToStaticMarkup(
      <MarkdownView
        responseId="response-1"
        blocks={[
          {
            type: 'code',
            text: 'const answer = 42;',
            start: 10,
            annotatable: true,
            lang: 'js',
          },
        ]}
        annotations={annotations}
        annOn
        kindFilter="All"
        openId={null}
        onOpen={() => {}}
      />,
    );
  }

  it('highlights fenced code and keeps it annotatable as one run', () => {
    const markup = renderCode();

    expect(markup).toContain('class="hljs-keyword"');
    expect(markup).toContain('data-run="1"');
    expect(markup).toContain('data-start="10"');
    expect(markup).toContain('>const</span>');
    expect(markup).toContain('> answer = </span>');
    expect(markup).toContain('>42</span>');
  });

  it('nests annotation spans inside the highlighted token', () => {
    const markup = renderCode([annotation({ startOffset: 16, endOffset: 22 })]);

    expect(markup).toContain('data-annotation-span="1"');
    expect(markup).toContain('aria-label="Open Good annotation: answer"');
    expect(markup).toContain('>answer</span>');
  });

  it('keeps one annotation span when the selection crosses tokens', () => {
    const markup = renderCode([
      annotation({ startOffset: 16, endOffset: 27, quote: 'answer = 42' }),
    ]);

    expect(markup.match(/data-annotation-span="1"/g)).toHaveLength(1);
    expect(markup).toContain('class="hljs-number"');
  });
});
