import { createLowlight, common } from 'lowlight';

/**
 * A run of highlighted code. `start` is an offset into the whole block, so the
 * client can line syntax tokens up with Annotation offsets.
 */
export type CodeSegment = {
  text: string;
  start: number;
  className?: string;
};

const lowlight = createLowlight(common);

type HastNode = {
  type: string;
  value?: string;
  tagName?: string;
  properties?: { className?: unknown };
  children?: HastNode[];
};

function classNames(node: HastNode): string[] {
  const value = node.properties?.className;
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === 'string');
}

/**
 * Highlight fenced code into flat, offset-addressed segments. The flat shape
 * keeps Annotation spans (which are driven by character offsets) independent
 * of the highlighter's token tree. Unknown languages fall back to plain text,
 * and code with no language is auto-detected.
 */
export function highlightCode(text: string, lang?: string): CodeSegment[] {
  if (!text) return [];

  const language = lang?.trim().toLowerCase();
  let tree: { children: HastNode[] } | null = null;

  try {
    if (language && lowlight.registered(language)) {
      tree = lowlight.highlight(language, text) as unknown as { children: HastNode[] };
    } else if (!language) {
      tree = lowlight.highlightAuto(text) as unknown as { children: HastNode[] };
    }
  } catch {
    tree = null;
  }

  if (!tree) return [{ text, start: 0 }];

  const segments: CodeSegment[] = [];
  let offset = 0;

  const visit = (nodes: HastNode[], classes: string[]) => {
    for (const node of nodes) {
      if (node.type === 'text') {
        if (!node.value) continue;
        segments.push({
          text: node.value,
          start: offset,
          className: classes.length ? classes.join(' ') : undefined,
        });
        offset += node.value.length;
        continue;
      }
      if (node.type === 'element') {
        visit(node.children ?? [], [...classes, ...classNames(node)]);
      }
    }
  };

  visit(tree.children, []);

  // If the highlighter dropped or added characters, offsets no longer line up
  // with Annotations. Render the code as plain text instead of risking a
  // misaligned highlight.
  if (offset !== text.length) return [{ text, start: 0 }];

  return segments;
}
