import { parseDocument } from 'yaml';

/** An uploaded Conversation file may not exceed 0.5 MB. */
export const MAX_UPLOAD_BYTES = 500 * 1024;
export const MAX_PROMPT_CHARS = 10_000;
export const MAX_TITLE_CHARS = 200;
/**
 * A pasted author-supplied reply is bounded like the replayed text a whole
 * Conversation may hold, so one request cannot carry an unbounded body.
 */
export const MAX_AUTHOR_OUTPUT_CHARS = 100_000;
/** A Conversation is at most six Turns, each with one supplied reply. */
export const MAX_CONVERSATION_TURNS = 6;
/** The uploaded conversation file may not exceed 0.5 MB. */
export const MAX_CONVERSATION_BYTES = MAX_UPLOAD_BYTES;
/**
 * Everything replayed across the Conversation — every Prompt and every supplied
 * reply — is bounded so one Comparison cannot carry an unbounded prompt.
 */
export const MAX_CONVERSATION_CHARS = 100_000;
export const ALLOWED_EXTENSIONS = ['.md', '.markdown', '.txt'] as const;

export type ConversationTurnInput = {
  prompt: string;
  authorOutput: string;
};

export class UploadValidationError extends Error {
  readonly code: string;
  readonly status = 400;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'UploadValidationError';
    this.code = code;
  }
}

export type ParsedUpload = {
  body: string;
  prompt: string | null;
  model: string | null;
  titleFromFile: string;
  fileName: string;
};

export function validateFileName(name: string) {
  const lower = name.toLowerCase();
  if (!ALLOWED_EXTENSIONS.some((extension) => lower.endsWith(extension))) {
    throw new UploadValidationError(
      'unsupported_file_type',
      'Use a .md, .markdown or .txt file. If your chat is in another format, export it as markdown first.',
    );
  }
}

export function validateFileSize(size: number) {
  if (size > MAX_UPLOAD_BYTES) {
    throw new UploadValidationError(
      'file_too_large',
      `Files must be ${MAX_UPLOAD_BYTES / 1024} KB or smaller. Export only the turns you want to compare and try again.`,
    );
  }
  if (size === 0) {
    throw new UploadValidationError(
      'empty_file',
      'That file is empty. Export the conversation again, or download the sample export to check the format.',
    );
  }
}

export function decodeUtf8(bytes: Uint8Array) {
  if (bytes.includes(0)) {
    throw new UploadValidationError(
      'binary_file',
      'That file does not look like text. Export the conversation as markdown and upload the .md file.',
    );
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new UploadValidationError(
      'invalid_utf8',
      'That file is not valid UTF-8. Re-export it as markdown and try again.',
    );
  }
}

export function titleFromFileName(name: string) {
  const stem = name.replace(/\.(md|markdown|txt)$/i, '').replace(/[-_]+/g, ' ').trim();
  if (!stem) return 'Untitled comparison';
  return stem.charAt(0).toUpperCase() + stem.slice(1);
}

function extractFrontMatter(text: string) {
  if (!text.startsWith('---\n') && !text.startsWith('---\r\n')) {
    return { frontMatter: null, body: text };
  }

  const match = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  if (!match) {
    throw new UploadValidationError(
      'invalid_front_matter',
      'The YAML front-matter is missing its closing --- line. Add the line, or remove the front-matter and upload plain markdown.',
    );
  }

  return {
    frontMatter: match[1] ?? '',
    body: text.slice(match[0].length),
  };
}

export function parseMarkdownUpload(text: string, fileName: string): ParsedUpload {
  validateFileName(fileName);
  const normalised = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const { frontMatter, body } = extractFrontMatter(normalised);

  let prompt: string | null = null;
  let model: string | null = null;

  if (frontMatter !== null) {
    let value: unknown;
    try {
      const document = parseDocument(frontMatter, { schema: 'core' });
      if (document.errors.length) {
        throw new Error(document.errors[0]?.message ?? 'Invalid YAML');
      }
      value = document.toJS({ maxAliasCount: 0 });
    } catch (error) {
      throw new UploadValidationError(
        'invalid_front_matter',
        `Could not parse the YAML front-matter: ${(error as Error).message}. Fix the YAML, or remove the front-matter and upload plain markdown.`,
      );
    }

    if (value !== null && value !== undefined) {
      if (typeof value !== 'object' || Array.isArray(value)) {
        throw new UploadValidationError(
          'invalid_front_matter',
          'Front-matter must be a mapping of keys to values. Fix the YAML, or remove the front-matter and upload plain markdown.',
        );
      }
      const record = value as Record<string, unknown>;
      if (record.prompt !== undefined) {
        if (typeof record.prompt !== 'string') {
          throw new UploadValidationError(
            'invalid_prompt',
            '`prompt:` must be a string. Quote the prompt, or remove the key.',
          );
        }
        prompt = record.prompt.trim();
        if (prompt.length > MAX_PROMPT_CHARS) {
          throw new UploadValidationError(
            'prompt_too_long',
            `Prompts are limited to ${MAX_PROMPT_CHARS.toLocaleString()} characters. Shorten this prompt and try again.`,
          );
        }
      }
      if (record.model !== undefined) {
        if (typeof record.model !== 'string') {
          throw new UploadValidationError(
            'invalid_model',
            '`model:` must be a string. Quote the model name, or remove the key.',
          );
        }
        model = record.model.trim() || null;
      }
    }
  }

  const trimmedBody = body.replace(/^\n+/, '').trimEnd();
  if (!trimmedBody.trim()) {
    throw new UploadValidationError(
      'empty_body',
      'The file has no reply text. Export the conversation again so every turn includes its reply.',
    );
  }

  return {
    body: trimmedBody,
    prompt: prompt || null,
    model,
    titleFromFile: titleFromFileName(fileName),
    fileName,
  };
}

export function validatePrompt(prompt: string) {
  const trimmed = prompt.trim();
  if (!trimmed) {
    throw new UploadValidationError(
      'prompt_required',
      'Add a prompt for the first turn.',
    );
  }
  if (trimmed.length > MAX_PROMPT_CHARS) {
    throw new UploadValidationError(
      'prompt_too_long',
      `Prompts are limited to ${MAX_PROMPT_CHARS.toLocaleString()} characters. Shorten this prompt and try again.`,
    );
  }
  return trimmed;
}

/**
 * The "Write a prompt" path pastes the author-supplied reply instead of
 * uploading a file.
 */
export function validateAuthorOutput(output: string) {
  const trimmed = output.trim();
  if (!trimmed) {
    throw new UploadValidationError(
      'empty_body',
      'Paste the reply, or upload a conversation file instead.',
    );
  }
  // Postgres text cannot store NUL, and a pasted output with one is not text.
  if (trimmed.includes('\u0000')) {
    throw new UploadValidationError(
      'invalid_text',
      'That reply does not look like text. Paste plain text or upload a markdown file.',
    );
  }
  if (trimmed.length > MAX_AUTHOR_OUTPUT_CHARS) {
    throw new UploadValidationError(
      'output_too_long',
      `Replies are limited to ${MAX_AUTHOR_OUTPUT_CHARS.toLocaleString()} characters. Shorten this reply and try again.`,
    );
  }
  return trimmed;
}

/**
 * Validate a multi-Turn script before anything is written. The checks are the
 * same per Turn as the one-Turn paths, plus the Conversation-wide limits. A
 * single-Turn script is valid and is the degenerate case. When no Model supplied
 * its own replies, the script only needs Prompts.
 */
export function validateTurnScript(
  input: readonly ConversationTurnInput[],
  options: { requireAuthorOutput?: boolean } = {},
): ConversationTurnInput[] {
  const requireAuthorOutput = options.requireAuthorOutput ?? true;
  if (!input.length) {
    throw new UploadValidationError(
      'empty_conversation',
      'Add at least one turn before scheduling.',
    );
  }
  if (input.length > MAX_CONVERSATION_TURNS) {
    throw new UploadValidationError(
      'too_many_turns',
      `A conversation can hold at most ${MAX_CONVERSATION_TURNS} turns, but this one has ${input.length}. Export only the turns you want to compare and try again.`,
    );
  }

  const turns = input.map((turn) => ({
    prompt: validatePrompt(turn.prompt),
    authorOutput: requireAuthorOutput ? validateAuthorOutput(turn.authorOutput) : '',
  }));

  const characters = turns.reduce(
    (total, turn) => total + turn.prompt.length + turn.authorOutput.length,
    0,
  );
  if (characters > MAX_CONVERSATION_CHARS) {
    throw new UploadValidationError(
      'conversation_too_long',
      `A conversation can hold at most ${MAX_CONVERSATION_CHARS.toLocaleString()} characters across all prompts and replies, but this one has ${characters.toLocaleString()}. Remove or shorten some turns and try again.`,
    );
  }

  return turns;
}

export function validateConversationBytes(text: string) {
  const bytes = new TextEncoder().encode(text).length;
  if (bytes > MAX_CONVERSATION_BYTES) {
    throw new UploadValidationError(
      'conversation_too_large',
      `Conversation files must be ${
        MAX_CONVERSATION_BYTES / 1024
      } KB or smaller. Export only the turns you want to compare and try again.`,
    );
  }
}

export function validateTitle(title: string) {
  const trimmed = title.trim();
  if (!trimmed) {
    throw new UploadValidationError('title_required', 'A title is required.');
  }
  if (trimmed.length > MAX_TITLE_CHARS) {
    throw new UploadValidationError(
      'title_too_long',
      `Titles are limited to ${MAX_TITLE_CHARS} characters.`,
    );
  }
  return trimmed;
}

export function summariseMarkdown(markdown: string, max = 240) {
  const text = markdown
    .replace(/```[^\n]*\n([\s\S]*?)```/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/[*_~]/g, '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^>\s?/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/<\/?[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length <= max) return text;
  return `${text.slice(0, max).replace(/\s+\S*$/, '')}…`;
}

export function estimateTokens(markdown: string) {
  return Math.max(1, Math.ceil(markdown.length / 4));
}
