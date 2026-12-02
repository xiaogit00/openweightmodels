import { describe, expect, it } from 'vitest';
import { highlightCode } from '../src/components/code-highlight';

const code = 'const answer = 42;';

describe('highlightCode', () => {
  it('tokenises a known language and keeps offsets contiguous', () => {
    const segments = highlightCode(code, 'js');

    expect(segments.map((segment) => segment.text).join('')).toBe(code);
    expect(segments.some((segment) => segment.className?.includes('hljs-keyword'))).toBe(
      true,
    );

    let offset = 0;
    for (const segment of segments) {
      expect(segment.start).toBe(offset);
      offset += segment.text.length;
    }
    expect(offset).toBe(code.length);
  });

  it('auto-detects the language when the fence has none', () => {
    const source = 'def add(a, b):\n    return a + b';
    const segments = highlightCode(source);

    expect(segments.map((segment) => segment.text).join('')).toBe(source);
    expect(segments.some((segment) => segment.className?.includes('hljs-keyword'))).toBe(
      true,
    );
  });

  it('leaves unknown languages as plain text', () => {
    expect(highlightCode('const answer = 42;', 'mermaid')).toEqual([
      { text: code, start: 0 },
    ]);
  });

  it('handles empty code', () => {
    expect(highlightCode('', 'js')).toEqual([]);
  });
});
