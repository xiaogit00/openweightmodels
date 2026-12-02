import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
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
