import {
  BOARD_PAGE_SIZE,
  createComparison,
  decodeUtf8,
  listComparisons,
  parseBoardFilters,
  validateFileSize,
  type ConversationTurnInput,
} from '@owm/core';
import { apiError, json } from '@/lib/api';
import { requireUser } from '@/lib/auth';
import { enforceRunLimit } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const filters = parseBoardFilters(params);
    const limitParam = params.get('limit');
    const requestedLimit = Number(limitParam);
    const limit =
      limitParam && Number.isFinite(requestedLimit) ? requestedLimit : BOARD_PAGE_SIZE;

    const result = await listComparisons({
      ...filters,
      cursor: params.get('cursor'),
      limit,
    });

    return json(result);
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireUser();
    await enforceRunLimit(user.id);
    const form = await request.formData();
    const file = form.get('file');
    const authorOutput = String(form.get('author_output') ?? '');
    const turnsRaw = form.get('turns');
    const hasFile = file instanceof File;
    const hasAuthorOutput = Boolean(authorOutput.trim());
    const hasTurns = typeof turnsRaw === 'string' && turnsRaw.trim().length > 0;

    if ([hasFile, hasAuthorOutput, hasTurns].filter(Boolean).length > 1) {
      return json(
        {
          error: {
            code: 'author_output_conflict',
            message: 'Provide a file, a pasted reply, or a turn script — not more than one.',
          },
        },
        { status: 400 },
      );
    }

    let turns: ConversationTurnInput[] | null = null;
    if (hasTurns) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(String(turnsRaw));
      } catch {
        return json(
          {
            error: {
              code: 'invalid_turns',
              message: 'The turn script is not valid JSON.',
            },
          },
          { status: 400 },
        );
      }
      if (
        !Array.isArray(parsed) ||
        parsed.some(
          (turn) =>
            typeof turn !== 'object' ||
            turn === null ||
            typeof (turn as { prompt?: unknown }).prompt !== 'string' ||
            typeof (turn as { authorOutput?: unknown }).authorOutput !== 'string',
        )
      ) {
        return json(
          {
            error: {
              code: 'invalid_turns',
              message: 'Each turn needs a prompt and an authorOutput string.',
            },
          },
          { status: 400 },
        );
      }
      turns = parsed.map((turn) => ({
        prompt: (turn as ConversationTurnInput).prompt,
        authorOutput: (turn as ConversationTurnInput).authorOutput,
      }));
    }

    let uploaded: { fileName: string; fileText: string } | null = null;
    if (file instanceof File) {
      validateFileSize(file.size);
      const bytes = new Uint8Array(await file.arrayBuffer());
      uploaded = { fileName: file.name, fileText: decodeUtf8(bytes) };
    }

    const authorModelId = String(form.get('author_model_id') ?? '');
    const prompt = String(form.get('prompt') ?? '');
    const title = String(form.get('title') ?? '');
    const effort = Number(form.get('effort') ?? 1);
    const modelIds = [
      ...form.getAll('model_ids'),
      ...form.getAll('model_ids[]'),
    ].map(String);
    const categories = form.getAll('categories').map(String);

    const result = await createComparison({
      authorId: user.id,
      ...(uploaded ?? (turns ? { turns } : { authorOutput })),
      ...(authorModelId ? { authorModelId } : {}),
      prompt,
      modelIds,
      title,
      categories,
      effort,
    });

    return json(result, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
