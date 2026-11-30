import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MAX_MODELS,
  describeSchedule,
  matchModelFromFrontMatter,
  matchVendorModels,
  modelDisabled,
  resolveMaxModels,
  toggleModel,
} from '../src/domain/new-comparison';
import { MODEL_REGISTRY } from '../src/model-registry';

const models = [
  { id: 'm-llama', slug: 'llama-3-3-70b', displayName: 'Llama 3.3 70B', etaSeconds: 8 },
  { id: 'm-qwen', slug: 'qwen-2-5-72b', displayName: 'Qwen2.5 72B', etaSeconds: 6 },
  { id: 'm-deepseek', slug: 'deepseek-v3', displayName: 'DeepSeek V3', etaSeconds: 9 },
  { id: 'm-mistral', slug: 'mistral-large', displayName: 'Mistral Large', etaSeconds: 5 },
  { id: 'm-gemma', slug: 'gemma-2-27b', displayName: 'Gemma 2 27B', etaSeconds: 7 },
  { id: 'm-phi', slug: 'phi-4', displayName: 'Phi-4', etaSeconds: 4 },
];
const picked = ['m-llama', 'm-qwen', 'm-deepseek', 'm-mistral'];
const valid = {
  hasFile: true,
  authorModelId: 'm-llama',
  modelIds: ['m-llama', 'm-qwen'],
  prompt: 'Write a rate limiter.',
  models,
};

describe('matchModelFromFrontMatter', () => {
  it('matches a registry slug case-insensitively', () => {
    expect(matchModelFromFrontMatter('DeepSeek-V3', models)?.id).toBe('m-deepseek');
  });

  it('matches a display name with surrounding whitespace', () => {
    expect(matchModelFromFrontMatter('  llama 3.3 70b ', models)?.id).toBe('m-llama');
  });

  it('returns null for an unknown value so the form can ask the author to choose', () => {
    expect(matchModelFromFrontMatter('gpt-5', models)).toBeNull();
  });

  it('matches the curated DeepSeek V4.1 Flash entry by slug and display name', () => {
    const registry = MODEL_REGISTRY.map((entry) => ({ ...entry, id: entry.slug }));
    for (const value of ['deepseek-v4-1-flash', 'DeepSeek V4.1 Flash 1017']) {
      expect(matchModelFromFrontMatter(value, registry)?.apiModelId, value).toBe(
        'deepseek/deepseek-v4.1-flash-1017',
      );
    }
  });

  it('returns null when the file has no model key', () => {
    expect(matchModelFromFrontMatter(null, models)).toBeNull();
    expect(matchModelFromFrontMatter('   ', models)).toBeNull();
  });
});

describe('matchVendorModels', () => {
  it('finds every registry Model whose name starts with the export vendor', () => {
    expect(matchVendorModels('deepseek', models).map((model) => model.id)).toEqual([
      'm-deepseek',
    ]);
    expect(matchVendorModels('  Llama ', models).map((model) => model.id)).toEqual([
      'm-llama',
    ]);
  });

  it('finds more than one match rather than guessing a version', () => {
    const registry = [
      ...models,
      {
        id: 'm-deepseek-flash',
        slug: 'deepseek-v4-1-flash',
        displayName: 'DeepSeek V4.1 Flash',
        etaSeconds: 6,
      },
    ];
    expect(matchVendorModels('deepseek', registry).map((model) => model.id)).toEqual([
      'm-deepseek',
      'm-deepseek-flash',
    ]);
  });

  it('returns no matches for an unknown vendor so the form can ask', () => {
    expect(matchVendorModels('claude', models)).toEqual([]);
    expect(matchVendorModels(null, models)).toEqual([]);
  });
});

describe('peer model selection', () => {
  it('keeps the author-supplied Model in the peer set', () => {
    expect(modelDisabled('m-llama', 'm-llama', picked)).toBe(true);
    expect(toggleModel('m-llama', 'm-llama', picked)).toEqual(picked);
  });

  it('disables every unselected tile at the configured maximum', () => {
    expect(modelDisabled('m-phi', 'm-llama', picked)).toBe(true);
    expect(modelDisabled('m-gemma', 'm-llama', picked.slice(0, 3), 4)).toBe(false);
  });

  it('keeps selected tiles clickable at the maximum so the author can deselect', () => {
    expect(modelDisabled('m-qwen', 'm-llama', picked)).toBe(false);
  });

  it('toggles a Model on and off without mutating the input', () => {
    const current = ['m-llama', 'm-qwen'];
    expect(toggleModel('m-deepseek', 'm-llama', current)).toEqual([
      'm-llama',
      'm-qwen',
      'm-deepseek',
    ]);
    expect(toggleModel('m-qwen', 'm-llama', current)).toEqual(['m-llama']);
    expect(current).toEqual(['m-llama', 'm-qwen']);
  });

  it('refuses a Model above the configured maximum', () => {
    expect(toggleModel('m-phi', 'm-llama', picked)).toEqual(picked);
    expect(toggleModel('m-phi', 'm-llama', picked.slice(0, 3), 3)).toEqual(
      picked.slice(0, 3),
    );
  });

  it('honours an operator-configured maximum', () => {
    expect(DEFAULT_MAX_MODELS).toBe(4);
    expect(resolveMaxModels('3')).toBe(3);
    expect(resolveMaxModels(undefined)).toBe(DEFAULT_MAX_MODELS);
    expect(resolveMaxModels('nonsense')).toBe(DEFAULT_MAX_MODELS);
    expect(resolveMaxModels('0')).toBe(DEFAULT_MAX_MODELS);
  });
});

describe('describeSchedule', () => {
  it('explains that a file is missing', () => {
    expect(
      describeSchedule({ ...valid, hasFile: false, authorModelId: null, modelIds: [] }),
    ).toMatchObject({ ready: false, hint: 'Upload a conversation to continue' });
  });

  it('asks for the author-supplied model once a file is loaded', () => {
    expect(
      describeSchedule({ ...valid, authorModelId: null, modelIds: [] }),
    ).toMatchObject({ ready: false, hint: 'Pick the model that wrote it' });
  });

  it('asks for at least two Models once the author model is chosen', () => {
    expect(describeSchedule({ ...valid, modelIds: ['m-llama'] })).toMatchObject({
      ready: false,
      hint: 'Choose at least two models to compare',
    });
  });

  it('refuses an empty prompt instead of letting the server substitute the front-matter one', () => {
    expect(describeSchedule({ ...valid, prompt: '   ' })).toMatchObject({
      ready: false,
      hint: 'Add a prompt to schedule',
    });
  });

  it('refuses a prompt over the upload limit', () => {
    expect(describeSchedule({ ...valid, prompt: 'x'.repeat(10_001) })).toMatchObject({
      ready: false,
      hint: 'Prompts are limited to 10,000 characters',
    });
  });

  it('estimates the number of generated calls and the slowest ETA', () => {
    expect(
      describeSchedule({
        ...valid,
        modelIds: ['m-llama', 'm-qwen', 'm-deepseek'],
      }),
    ).toEqual({ ready: true, hint: '2 hosted API calls · ~9s' });
  });

  it('multiplies the call estimate by the Conversation Turn count', () => {
    expect(
      describeSchedule({
        ...valid,
        modelIds: ['m-llama', 'm-qwen', 'm-deepseek'],
        turnCount: 3,
      }),
    ).toEqual({ ready: true, hint: '6 hosted API calls · ~9s' });
  });

  it('asks for a pasted reply on the write tab instead of a file', () => {
    expect(
      describeSchedule({
        ...valid,
        authorSource: 'write',
        hasFile: false,
        hasAuthorOutput: false,
      }),
    ).toMatchObject({ ready: false, hint: 'Paste the reply to continue' });
  });

  it('schedules a written prompt once the reply, author model and peer are present', () => {
    expect(
      describeSchedule({
        ...valid,
        authorSource: 'write',
        hasFile: false,
        hasAuthorOutput: true,
      }),
    ).toEqual({ ready: true, hint: '1 hosted API call · ~8s' });
  });

  it('still requires a prompt on the write tab', () => {
    expect(
      describeSchedule({
        ...valid,
        authorSource: 'write',
        hasFile: false,
        hasAuthorOutput: true,
        prompt: '  ',
      }),
    ).toMatchObject({ ready: false, hint: 'Add a prompt to schedule' });
  });
});
