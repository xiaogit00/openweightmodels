'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AnnotationKind, AnnotationView } from '@owm/core/client';
import { isPendingResponse } from '@owm/core/client';
import { signInPath } from '@/lib/next-path';
import {
  assignSide,
  otherSide,
  reconcileSides,
  resolveSides,
  swapSides,
  type ComparisonSide,
  type SidePair,
} from '@/lib/comparison-sides';
import { modelsWithReplayInProgress, toResponseViewModel } from '@/lib/comparison-responses';
import {
  isResponseStatus,
  responseErrorMessage,
  type JobStreamEvent,
} from '@/lib/run-events';
import { SiteHeader } from './site-header';
import { ComparisonHead } from './comparison/comparison-head';
import {
  ANNOTATION_POPOVER_GUTTER,
  ANNOTATION_POPOVER_WIDTH,
  AnnotateSelectionButton,
  AnnotationPopover,
  type AnnotationPopoverState,
  type AnnotationSelection,
  type MessageEditState,
} from './comparison/annotations';
import {
  ComparisonResponses,
  copyResponseText,
} from './comparison/comparison-responses';
import { Discussion } from './comparison/discussion';
import { TurnRail } from './comparison/turn-rail';
import type {
  AddableModel,
  ComparisonPageData,
  ComparisonResponseView,
  RunAction,
} from './comparison/types';

export type { ComparisonPageData, ComparisonResponseView } from './comparison/types';

/** Site header (53) + sticky response headers (46) + 8px breathing room. */
const TURN_SCROLL_OFFSET = 53 + 46 + 8;
/** The last Turn whose top is above this point owns the rail's label. */
const TURN_SPY_THRESHOLD = 200;

export function ComparisonView(props: ComparisonPageData) {
  const {
    comparison,
    author,
    authorModel,
    responses,
    annotations: initialAnnotations,
    comments: initialComments,
    models,
    maxModels,
    currentUserId,
    viewerSignedIn,
    viewerSuspended,
    initialSides,
    initialAnnOn,
    handle,
  } = props;

  const isAuthor = currentUserId !== null && currentUserId === comparison.authorId;
  const canWrite = currentUserId !== null && !viewerSuspended;
  const signInHref = signInPath(`/comparisons/${comparison.id}`);
  const requireSignIn = () => {
    if (canWrite) return false;
    window.location.assign(signInHref);
    return true;
  };

  const [responseList, setResponseList] = useState(responses);
  const [activeTurnPosition, setActiveTurnPosition] = useState<number | null>(null);
  const [openMenu, setOpenMenu] = useState<ComparisonSide | null>(null);
  const [addError, setAddError] = useState<string | null>(null);
  const [addingModelId, setAddingModelId] = useState<string | null>(null);
  const [runBusy, setRunBusy] = useState<{ id: string; action: RunAction } | null>(null);
  const [runError, setRunError] = useState<{ id: string; message: string } | null>(null);

  const turns = useMemo(() => {
    const byPosition = new Map<number, { position: number; prompt: string }>();
    for (const response of responseList) {
      if (!byPosition.has(response.turn.position)) {
        byPosition.set(response.turn.position, {
          position: response.turn.position,
          prompt: response.turn.prompt,
        });
      }
    }
    return [...byPosition.values()].sort((left, right) => left.position - right.position);
  }, [responseList]);
  const multiTurn = turns.length > 1;
  const visibleModels = useMemo(() => {
    const bySlug = new Map<string, ComparisonResponseView>();
    // A generated Model becomes public once it has a finished Turn. From then on
    // its whole Replay is visible, so pending and failed Turns can drive the
    // picker's state. An author-supplied Model is always visible.
    const publicSlugs = new Set(
      responseList
        .filter((item) => item.source !== 'author' && item.status === 'done')
        .map((item) => item.model.slug),
    );
    const rank = (status: ComparisonResponseView['status']) =>
      status === 'failed' ? 4 : isPendingResponse(status) ? 3 : status === 'done' ? 2 : 1;
    for (const response of [...responseList].sort(
      (left, right) => left.modelPosition - right.modelPosition,
    )) {
      if (response.source !== 'author' && !isAuthor && !publicSlugs.has(response.model.slug)) {
        continue;
      }
      const existing = bySlug.get(response.model.slug);
      if (!existing || rank(response.status) > rank(existing.status)) {
        bySlug.set(response.model.slug, response);
      }
    }
    return [...bySlug.values()].sort(
      (left, right) => left.modelPosition - right.modelPosition,
    );
  }, [responseList, isAuthor]);
  const visibleSlugs = useMemo(
    () => visibleModels.map((response) => response.model.slug),
    [visibleModels],
  );
  // A Model with no finished Turn and every Turn skipped is no longer holding a
  // slot; the author-supplied Model always does.
  const usedModelCount = new Set(
    responseList
      .filter((response) => response.status !== 'skipped')
      .map((response) => response.model.slug),
  ).size;
  // A newly added Replay streams into the published Comparison: its model is
  // marked while later Turns are still queued, calling or streaming.
  const replayInProgress = useMemo(
    () =>
      modelsWithReplayInProgress(responseList, {
        includeModelsWithoutDoneTurn: isAuthor,
      }),
    [responseList, isAuthor],
  );
  const atCap = usedModelCount >= maxModels;
  // The Add affordance belongs to published Comparisons; a ready draft still
  // goes through the Job page to publish.
  const canAdd = isAuthor && comparison.status === 'published';

  // The visible pair is derived from one `[left, right]` state. The URL seeds
  // it on first load; `reconcileSides` repairs it when a Replay settles and the
  // visible Model set changes.
  const [pairState, setPairState] = useState<SidePair>(() =>
    resolveSides(
      { l: initialSides.left, r: initialSides.right, model: initialSides.legacy },
      visibleSlugs,
    ),
  );
  const sides = useMemo(
    () => reconcileSides(pairState, visibleSlugs),
    [pairState, visibleSlugs],
  );
  const [annOn, setAnnOn] = useState(initialAnnOn);
  const [kind, setKind] = useState<'All' | AnnotationKind>('All');
  const [annotations, setAnnotations] = useState(initialAnnotations);
  const [popover, setPopover] = useState<AnnotationPopoverState | null>(null);
  const [selection, setSelection] = useState<AnnotationSelection | null>(null);
  const [newKind, setNewKind] = useState<AnnotationKind>('bug');
  const [newBody, setNewBody] = useState('');
  const [newError, setNewError] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copiedResponseId, setCopiedResponseId] = useState<string | null>(null);
  const [messageEdit, setMessageEdit] = useState<MessageEditState | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const transcriptRef = useRef<HTMLDivElement>(null);
  const navLockRef = useRef(0);
  const popoverRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  const closePopover = useCallback((restoreFocus = true) => {
    const opener = openerRef.current;
    setPopover(null);
    // The span or button that opened the popover gets focus back. It may have
    // been deleted in the meantime (deleting an Annotation removes its span).
    if (restoreFocus && opener?.isConnected) {
      requestAnimationFrame(() => opener.focus());
    }
  }, []);

  const leftModel = visibleModels.find((response) => response.model.slug === sides.left) ?? null;
  const rightModel = visibleModels.find((response) => response.model.slug === sides.right) ?? null;
  const stoppedAtBySlug = useMemo(() => {
    const stopped = new Map<string, number>();
    for (const response of responseList) {
      if (response.source !== 'platform' || response.status !== 'skipped') continue;
      const position = response.turn.position + 1;
      const current = stopped.get(response.model.slug);
      if (current === undefined || position < current) {
        stopped.set(response.model.slug, position);
      }
    }
    return stopped;
  }, [responseList]);
  const authorModelSlug =
    authorModel?.slug ??
    responseList.find((response) => response.source === 'author')?.model.slug ??
    null;
  // The provenance noun is not stored separately: a multi-Turn author-supplied
  // Response is an uploaded conversation, a single one is a pasted reply.
  const provenance = turns.length > 1 ? 'IMPORTED' : 'PASTED';
  const currentTurnIndex = Math.max(
    0,
    turns.findIndex((turn) => turn.position === activeTurnPosition),
  );
  const atFirstTurn = currentTurnIndex <= 0;
  const atLastTurn = currentTurnIndex >= turns.length - 1;

  const goToTurn = useCallback((position: number) => {
    setActiveTurnPosition(position);
    const section = transcriptRef.current?.querySelector<HTMLElement>(
      `[data-turn-section="${position}"]`,
    );
    if (!section) return;
    // Clear the site header (53px) and the sticky response headers (46px) plus
    // an 8px breath, rather than hiding the Turn heading under them.
    const top =
      section.getBoundingClientRect().top +
      window.scrollY -
      (TURN_SCROLL_OFFSET);
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    // The scroll below fires the observer; do not let it argue with the Turn
    // the reader just asked for while the page is still moving.
    navLockRef.current = Date.now() + 1500;
    window.scrollTo({ top: Math.max(0, top), behavior: reduce ? 'auto' : 'smooth' });
  }, []);

  // Keep the rail's "Turn n of m" honest while the reader scrolls the
  // transcript themselves. The last Turn whose top is above 200px wins.
  const turnKey = turns.map((turn) => turn.position).join(',');
  useEffect(() => {
    if (!multiTurn) return;
    const pickCurrentTurn = () => {
      const root = transcriptRef.current;
      if (!root || turns.length === 0) return;
      let next = turns[0]!.position;
      for (const turn of turns) {
        const section = root.querySelector<HTMLElement>(
          `[data-turn-section="${turn.position}"]`,
        );
        if (section && section.getBoundingClientRect().top < TURN_SPY_THRESHOLD) {
          next = turn.position;
        }
      }
      setActiveTurnPosition((current) => (current === next ? current : next));
    };

    let frame = 0;
    const onScroll = () => {
      if (Date.now() < navLockRef.current) return;
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        pickCurrentTurn();
      });
    };
    // A finished programmatic scroll releases the observer at once instead of
    // waiting out the fallback lock.
    const onScrollEnd = () => {
      navLockRef.current = 0;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('scrollend', onScrollEnd);
    window.addEventListener('resize', onScroll);
    pickCurrentTurn();
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('scrollend', onScrollEnd);
      window.removeEventListener('resize', onScroll);
    };
  }, [multiTurn, turnKey]);

  const turnForResponse = useCallback(
    (responseId: string) => {
      const response = responseList.find((item) => item.id === responseId);
      if (!response) return null;
      const index = turns.findIndex((turn) => turn.position === response.turn.position);
      return index < 0 ? null : { number: index + 1, total: turns.length };
    },
    [responseList, turns],
  );
  const activeAnnotation = popover?.mode === 'thread'
    ? annotations.find((annotation) => annotation.id === popover.id) ?? null
    : null;
  const activeAnnotationTurn = activeAnnotation
    ? turnForResponse(activeAnnotation.responseId)
    : null;
  const newAnnotationTurn = popover?.mode === 'new'
    ? turnForResponse(popover.responseId)
    : null;
  const annotationPeople = activeAnnotation
    ? new Set([
        // The author is a participant even before anyone replies, so a fresh
        // Annotation reads "1 person" rather than "0 people".
        activeAnnotation.author.id,
        ...activeAnnotation.thread
          .filter((message) => !message.deletedAt)
          .map((message) => message.author.id),
      ]).size
    : 0;

  const visibleAnnotations = useMemo(
    () => annotations.filter((annotation) => kind === 'All' || annotation.kind === kind),
    [annotations, kind],
  );

  const usedModelSlugs = useMemo(
    () => new Set(responseList.map((response) => response.model.slug)),
    [responseList],
  );
  const availableModels = useMemo(
    () => models.filter((model) => !usedModelSlugs.has(model.slug)),
    [models, usedModelSlugs],
  );
  const pendingJobKey = useMemo(
    () =>
      [
        ...new Set(
          responseList
            .filter(
              (response) =>
                response.source === 'platform' &&
                isPendingResponse(response.status) &&
                response.jobId,
            )
            .map((response) => response.jobId as string),
        ),
      ].join(','),
    [responseList],
  );

  useEffect(() => {
    if (!popover) return;
    const onDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      if (target.closest('[data-popover]') || target.closest('[data-annotation-span]')) return;
      closePopover(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      const target = event.target as HTMLElement;
      // A nested Radix menu or the report form closes itself first.
      if (target.closest('[data-popover]') && !target.closest('[data-annotation-popover]')) {
        return;
      }
      // Escape in a text field with a draft keeps the popover open and only
      // leaves the field, so a reply is never discarded by a stray keypress.
      const field = target.closest('input, textarea, [contenteditable="true"]') as
        | HTMLInputElement
        | HTMLTextAreaElement
        | HTMLElement
        | null;
      if (field && 'value' in field && field.value.trim()) {
        // Keep focus inside the dialog so a screen reader stays in context;
        // the draft and the dialog both survive.
        popoverRef.current?.focus({ preventScroll: true });
        return;
      }
      closePopover();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [popover, closePopover]);

  // Move focus into the popover when it opens. The thread focuses its dialog
  // container so a screen reader announces it; a new Annotation starts in the
  // textarea, where the author is about to type.
  useEffect(() => {
    if (!popover) return;
    const node = popoverRef.current;
    if (!node) return;
    const target =
      popover.mode === 'new' ? node.querySelector<HTMLElement>('textarea') : node;
    target?.focus({ preventScroll: true });
  }, [popover]);

  const resyncResponses = useCallback(async () => {
    try {
      const response = await fetch(`/api/comparisons/${comparison.id}/responses`, {
        cache: 'no-store',
      });
      if (!response.ok) return;
      const payload = (await response.json()) as {
        responses?: ComparisonResponseView[];
      };
      if (Array.isArray(payload.responses)) setResponseList(payload.responses);
    } catch {
      // The next settled event or a reload repairs the view.
    }
  }, [comparison.id]);

  // An added Model reuses the Job event stream: one connection per Job
  // that still has a pending Run. Last-Event-ID replay covers reloads.
  useEffect(() => {
    if (!isAuthor || !pendingJobKey) return;
    const sources = pendingJobKey.split(',').map((jobId) => {
      const source = new EventSource(`/api/stream/jobs/${jobId}`);
      let opened = false;
      source.onopen = () => {
        if (opened) void resyncResponses();
        opened = true;
      };
      source.onmessage = (message) => {
        let event: JobStreamEvent;
        try {
          event = JSON.parse(message.data) as JobStreamEvent;
        } catch {
          return;
        }

        if (event.type === 'job.ready') {
          void resyncResponses();
          return;
        }
        if (event.type !== 'response.status') return;

        const payload = event.data?.payload ?? {};
        const responseId = typeof payload.responseId === 'string' ? payload.responseId : null;
        if (!responseId || !isResponseStatus(payload.status)) return;
        const status = payload.status;
        const tokens = typeof payload.tokens === 'number' ? payload.tokens : 0;

        setResponseList((current) =>
          current.map((item) =>
            item.id === responseId
              ? {
                  ...item,
                  status,
                  tokens: status === 'queued' ? 0 : tokens,
                  latencyMs:
                    typeof payload.latencyMs === 'number'
                      ? payload.latencyMs
                      : item.latencyMs,
                  error: status === 'failed' ? String(payload.error ?? 'API timeout') : null,
                }
              : item,
          ),
        );

        if (status === 'done' || status === 'failed' || status === 'skipped') {
          void resyncResponses();
        }
      };
      return source;
    });
    return () => sources.forEach((source) => source.close());
  }, [isAuthor, pendingJobKey, resyncResponses]);

  const rel = (rect: DOMRect) => {
    const grid = gridRef.current?.getBoundingClientRect();
    if (!grid) return { x: 0, y: 0 };
    return {
      // Clamp a 320px popover inside the grid with a 4px edge.
      x: Math.max(
        0,
        Math.min(
          rect.left - grid.left,
          grid.width - (ANNOTATION_POPOVER_WIDTH + ANNOTATION_POPOVER_GUTTER),
        ),
      ),
      y: Math.max(0, rect.bottom - grid.top + 6),
    };
  };

  const openThread = (annotationId: string, trigger: HTMLElement) => {
    openerRef.current = trigger;
    const position = rel(trigger.getBoundingClientRect());
    setSelection(null);
    setPopover({ mode: 'thread', id: annotationId, ...position });
  };

  const captureSelection = () => {
    if (!annOn || !canWrite) return;
    setTimeout(() => {
      const browserSelection = window.getSelection();
      if (!browserSelection || browserSelection.isCollapsed || !browserSelection.rangeCount) {
        setSelection(null);
        return;
      }
      const range = browserSelection.getRangeAt(0);
      const container = range.commonAncestorContainer;
      const element = (
        container.nodeType === Node.ELEMENT_NODE
          ? (container as Element)
          : container.parentElement
      )?.closest('[data-run]') as HTMLElement | null;
      if (!element || element.getAttribute('data-annotatable') !== '1') {
        setSelection(null);
        return;
      }
      const responseId = element.getAttribute('data-response');
      const runStart = Number(element.getAttribute('data-start'));
      if (!responseId || !Number.isFinite(runStart)) return;

      // Syntax highlighting splits a run into many text nodes. Measure the
      // selection from the start of the whole run so the saved offsets still
      // describe the original Response text.
      const offsetWithin = (node: Node, offset: number) => {
        const inner = document.createRange();
        inner.selectNodeContents(element);
        inner.setEnd(node, offset);
        return inner.toString().length;
      };
      const from = offsetWithin(range.startContainer, range.startOffset);
      const to = offsetWithin(range.endContainer, range.endOffset);
      const startOffset = runStart + Math.min(from, to);
      const endOffset = runStart + Math.max(from, to);
      const quote = browserSelection.toString();
      if (!quote.trim()) return;

      const overlaps = annotations.some(
        (annotation) =>
          annotation.responseId === responseId &&
          annotation.startOffset < endOffset &&
          annotation.endOffset > startOffset,
      );
      if (overlaps) {
        setSelection(null);
        return;
      }

      const rect = browserSelection.getRangeAt(0).getBoundingClientRect();
      const grid = gridRef.current?.getBoundingClientRect();
      if (!grid) return;
      setSelection({
        responseId,
        startOffset,
        endOffset,
        quote,
        x: Math.max(
          0,
          Math.min(
            rect.left - grid.left,
            grid.width - (ANNOTATION_POPOVER_WIDTH + ANNOTATION_POPOVER_GUTTER),
          ),
        ),
        y: Math.max(0, rect.top - grid.top - 38),
        bottom: Math.max(0, rect.bottom - grid.top),
      });
    }, 0);
  };

  const openNew = (trigger: HTMLElement) => {
    if (!selection) return;
    openerRef.current = trigger;
    setNewBody('');
    setNewError(null);
    setPopover({
      mode: 'new',
      responseId: selection.responseId,
      startOffset: selection.startOffset,
      endOffset: selection.endOffset,
      quote: selection.quote,
      x: selection.x,
      y: selection.bottom + 6,
    });
    window.getSelection()?.removeAllRanges();
  };

  const saveAnnotation = async () => {
    if (!popover || popover.mode !== 'new') return;
    if (!newBody.trim()) {
      setNewError('Write something first.');
      return;
    }
    setSaving(true);
    setNewError(null);
    try {
      const response = await fetch('/api/annotations', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          responseId: popover.responseId,
          kind: newKind,
          startOffset: popover.startOffset,
          endOffset: popover.endOffset,
          body: newBody,
        }),
      });
      const payload = (await response.json()) as {
        annotation?: AnnotationView;
        error?: { message?: string };
      };
      if (!response.ok || !payload.annotation) {
        setNewError(payload.error?.message ?? 'Could not save that annotation.');
        return;
      }
      setAnnotations((current) => [...current, payload.annotation!]);
      setPopover({ mode: 'thread', id: payload.annotation.id, x: popover.x, y: popover.y });
      setNewBody('');
    } finally {
      setSaving(false);
    }
  };

  const sendReply = async () => {
    if (!activeAnnotation || !replyDraft.trim() || saving) return;
    setSaving(true);
    try {
      const response = await fetch(
        `/api/annotations/${activeAnnotation.id}/messages`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ body: replyDraft }),
        },
      );
      const payload = (await response.json()) as {
        message?: AnnotationView['thread'][number];
        error?: { message?: string };
      };
      if (response.ok && payload.message) {
        setAnnotations((current) =>
          current.map((annotation) =>
            annotation.id === activeAnnotation.id
              ? { ...annotation, thread: [...annotation.thread, payload.message!] }
              : annotation,
          ),
        );
        setReplyDraft('');
      }
    } finally {
      setSaving(false);
    }
  };

  const voteAnnotation = async (annotation: AnnotationView) => {
    if (!canWrite || requireSignIn()) return;
    if (annotation.author.id === currentUserId) return;
    const response = await fetch('/api/votes', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ targetType: 'annotation', targetId: annotation.id }),
    });
    if (!response.ok) return;
    const payload = (await response.json()) as { voted: boolean; count: number };
    setAnnotations((current) =>
      current.map((item) =>
        item.id === annotation.id
          ? { ...item, voted: payload.voted, votes: payload.count }
          : item,
      ),
    );
  };

  const updateThreadMessage = (
    annotationId: string,
    messageId: string,
    update: (message: AnnotationView['thread'][number]) => AnnotationView['thread'][number],
  ) => {
    setAnnotations((current) =>
      current.map((annotation) =>
        annotation.id === annotationId
          ? {
              ...annotation,
              thread: annotation.thread.map((message) =>
                message.id === messageId ? update(message) : message,
              ),
            }
          : annotation,
      ),
    );
  };

  const startMessageEdit = (
    annotation: AnnotationView,
    message: AnnotationView['thread'][number],
  ) => {
    setMessageEdit({
      annotationId: annotation.id,
      id: message.id,
      body: message.body,
      busy: false,
      error: null,
    });
  };

  const saveMessageEdit = async (
    annotation: AnnotationView,
    message: AnnotationView['thread'][number],
  ) => {
    if (
      !messageEdit ||
      messageEdit.annotationId !== annotation.id ||
      messageEdit.id !== message.id ||
      messageEdit.busy
    ) {
      return;
    }
    const body = messageEdit.body.trim();
    if (!body) {
      setMessageEdit((current) =>
        current ? { ...current, error: 'Write something first.' } : current,
      );
      return;
    }
    setMessageEdit((current) =>
      current ? { ...current, busy: true, error: null } : current,
    );
    try {
      const response = await fetch(
        `/api/annotations/${annotation.id}/messages/${message.id}`,
        {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ body }),
        },
      );
      if (!response.ok) {
        const error = await responseErrorMessage(
          response,
          'Could not save that message.',
        );
        setMessageEdit((current) =>
          current ? { ...current, busy: false, error } : current,
        );
        return;
      }
      updateThreadMessage(annotation.id, message.id, (item) => ({ ...item, body }));
      setMessageEdit(null);
    } catch {
      setMessageEdit((current) =>
        current ? { ...current, busy: false, error: 'Could not save that message.' } : current,
      );
    }
  };

  const deleteMessageAction = async (
    annotation: AnnotationView,
    message: AnnotationView['thread'][number],
  ) => {
    try {
      const response = await fetch(
        `/api/annotations/${annotation.id}/messages/${message.id}`,
        { method: 'DELETE' },
      );
      if (!response.ok) {
        return responseErrorMessage(response, 'Could not delete that message.');
      }
      updateThreadMessage(annotation.id, message.id, (item) => ({
        ...item,
        body: '',
        deletedAt: new Date().toISOString(),
      }));
      setMessageEdit((current) => (current?.id === message.id ? null : current));
      return null;
    } catch {
      return 'Could not delete that message.';
    }
  };

  const changeAnnotationKind = async (
    annotation: AnnotationView,
    kind: AnnotationKind,
  ) => {
    try {
      const response = await fetch(`/api/annotations/${annotation.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ kind }),
      });
      if (!response.ok) {
        return responseErrorMessage(response, 'Could not change that annotation.');
      }
      setAnnotations((current) =>
        current.map((item) => (item.id === annotation.id ? { ...item, kind } : item)),
      );
      return null;
    } catch {
      return 'Could not change that annotation.';
    }
  };

  const deleteAnnotationAction = async (annotation: AnnotationView) => {
    try {
      const response = await fetch(`/api/annotations/${annotation.id}`, {
        method: 'DELETE',
      });
      if (!response.ok) {
        return responseErrorMessage(response, 'Could not delete that annotation.');
      }
      setAnnotations((current) => current.filter((item) => item.id !== annotation.id));
      closePopover();
      return null;
    } catch {
      return 'Could not delete that annotation.';
    }
  };

  const addModelToView = async (model: AddableModel, side: ComparisonSide) => {
    if (addingModelId || atCap) return;
    setAddingModelId(model.id);
    setAddError(null);
    try {
      const response = await fetch(`/api/comparisons/${comparison.id}/responses`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ modelId: model.id }),
      });
      const payload = (await response.json()) as {
        jobId?: string;
        responseId?: string;
        turnCount?: number;
        responses?: Array<{ id: string; turnId: string; position: number }>;
        error?: { message?: string };
      };
      if (
        !response.ok ||
        !payload.jobId ||
        !payload.responseId ||
        !payload.responses?.length
      ) {
        setAddError(payload.error?.message ?? 'Could not add that model.');
        return;
      }

      // Show the whole Replay at once: one queued pane per stored Turn. The
      // server returns the Response ids so the Job's status events update these
      // exact rows as the Replay advances.
      const turnByPosition = new Map(
        responseList.map((item) => [item.turn.position, item.turn]),
      );
      const nextPosition =
        Math.max(-1, ...responseList.map((item) => item.modelPosition)) + 1;
      const queuedViews: ComparisonResponseView[] = payload.responses.map((entry) => ({
        id: entry.id,
        jobId: payload.jobId!,
        source: 'platform',
        modelPosition: nextPosition,
        contentMd: '',
        tokens: 0,
        latencyMs: null,
        status: 'queued',
        error: null,
        model: toResponseViewModel(model),
        turn: turnByPosition.get(entry.position) ?? {
          id: entry.turnId,
          position: entry.position,
          prompt: comparison.prompt,
        },
        blocks: [],
      }));
      setResponseList((current) => [...current, ...queuedViews]);
      // The new Model opens on the side whose menu was used, and the Replay
      // starts from the POST above.
      applySides(assignSide(sides, side, model.slug));
      closeMenusAndPopovers();
    } catch {
      setAddError('Could not add that model. Try again.');
    } finally {
      setAddingModelId(null);
    }
  };

  const actOnRun = async (
    responseView: ComparisonResponseView,
    action: RunAction,
  ) => {
    if (runBusy) return;
    setRunBusy({ id: responseView.id, action });
    setRunError(null);
    try {
      const endpoint = action === 'retry' ? 'retry' : 'skip';
      const response = await fetch(
        `/api/responses/${responseView.id}/${endpoint}`,
        { method: 'POST' },
      );
      if (!response.ok) {
        setRunError({
          id: responseView.id,
          message: await responseErrorMessage(
            response,
            action === 'retry' ? 'Retry failed. Try again.' : 'Could not dismiss it.',
          ),
        });
        return;
      }

      if (action === 'retry') {
        setResponseList((current) =>
          current.map((item) =>
            item.id === responseView.id
              ? { ...item, status: 'queued', error: null, tokens: 0, latencyMs: null }
              : item,
          ),
        );
      } else {
        // Skipping stops the Model here: this Turn and every later Turn of
        // the same model become skipped, matching the server's cascade.
        setResponseList((current) =>
          current.map((item) =>
            item.model.slug === responseView.model.slug &&
            item.turn.position >= responseView.turn.position
              ? { ...item, status: 'skipped', error: null }
              : item,
          ),
        );
        const skipped = responseView.model.slug;
        const skippedSide: ComparisonSide | null =
          sides.left === skipped ? 'left' : sides.right === skipped ? 'right' : null;
        if (skippedSide) {
          const keptEarlierTurn = responseList.some(
            (item) =>
              item.model.slug === skipped &&
              item.status === 'done' &&
              item.turn.position < responseView.turn.position,
          );
          if (!keptEarlierTurn) {
            const otherSlug = sides[otherSide(skippedSide)];
            const fallback = visibleModels.find(
              (item) =>
                item.model.slug !== skipped &&
                item.model.slug !== otherSlug &&
                item.status === 'done',
            );
            if (fallback) {
              applySides(assignSide(sides, skippedSide, fallback.model.slug));
            }
          }
        }
      }
    } catch {
      setRunError({
        id: responseView.id,
        message: action === 'retry' ? 'Retry failed. Try again.' : 'Could not dismiss it.',
      });
    } finally {
      setRunBusy(null);
    }
  };

  /** Point a URL at the pair, dropping the legacy single-Model parameter. */
  const urlWithSides = (next: SidePair) => {
    const url = new URL(window.location.href);
    if (next.left) url.searchParams.set('l', next.left);
    else url.searchParams.delete('l');
    if (next.right) url.searchParams.set('r', next.right);
    else url.searchParams.delete('r');
    // Old links still open, but every link written from now on carries the pair.
    url.searchParams.delete('model');
    return url;
  };

  const writeSidesToUrl = (next: SidePair) => {
    const url = urlWithSides(next);
    window.history.replaceState(null, '', `${url.pathname}${url.search}`);
  };

  const applySides = (next: SidePair) => {
    setPairState(next);
    writeSidesToUrl(next);
  };

  const closeMenusAndPopovers = () => {
    setOpenMenu(null);
    closePopover(false);
    setSelection(null);
  };

  const assign = (side: ComparisonSide, slug: string) => {
    if (sides[side] === slug) {
      setOpenMenu(null);
      return;
    }
    applySides(assignSide(sides, side, slug));
    closeMenusAndPopovers();
  };

  const swap = () => {
    applySides(swapSides(sides));
    closeMenusAndPopovers();
  };

  const copyLink = async () => {
    await navigator.clipboard.writeText(urlWithSides(sides).toString());
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const copyResponse = async (response: ComparisonResponseView) => {
    try {
      await navigator.clipboard.writeText(copyResponseText(response));
      setCopiedResponseId(response.id);
      setTimeout(() => {
        setCopiedResponseId((current) => (current === response.id ? null : current));
      }, 1500);
    } catch {
      // Clipboard access can be refused; the button simply stays unchanged.
    }
  };

  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader
        handle={handle}
        signedIn={viewerSignedIn}
        variant="page"
        signInHref={signInHref}
      />

      <main className="mx-auto flex w-full max-w-[1280px] flex-col gap-5 px-8 pb-[72px] pt-9">
        <ComparisonHead
          comparison={comparison}
          author={author}
          annotations={annotations}
          annOn={annOn}
          kind={kind}
          canWrite={canWrite}
          viewerSignedIn={viewerSignedIn}
          viewerSuspended={viewerSuspended}
          isAuthor={isAuthor}
          signInHref={signInHref}
          copied={copied}
          hasSelection={Boolean(selection)}
          onToggleAnnotations={() => {
            setAnnOn((value) => !value);
            setPopover(null);
            setSelection(null);
          }}
          onKindChange={(value) => {
            setKind(value);
            setPopover(null);
          }}
          onCopyLink={() => void copyLink()}
          onAnnotateSelection={(trigger) => openNew(trigger)}
        />

        {multiTurn && (
          <TurnRail
            turns={turns}
            currentIndex={currentTurnIndex}
            atFirst={atFirstTurn}
            atLast={atLastTurn}
            onPrevious={() => {
              const previous = turns[currentTurnIndex - 1];
              if (previous) goToTurn(previous.position);
            }}
            onNext={() => {
              const next = turns[currentTurnIndex + 1];
              if (next) goToTurn(next.position);
            }}
            onGoToTurn={goToTurn}
          />
        )}

        <div
          ref={gridRef}
          onMouseUp={captureSelection}
          onKeyUp={(event) => {
            // Caret browsing (F7) lets a keyboard user select text; releasing
            // Shift or an arrow key surfaces the same Annotate affordance.
            const target = event.target as HTMLElement;
            if (target.closest('input, textarea, [contenteditable="true"]')) return;
            if (event.key === 'Shift' || event.shiftKey) captureSelection();
          }}
          className="relative"
        >
          <div ref={transcriptRef} data-conversation-transcript>
            <ComparisonResponses
              turns={turns}
              multiTurn={multiTurn}
              responseList={responseList}
              sides={{
                left: leftModel,
                right: rightModel,
              }}
              annOn={annOn}
              kind={kind}
              annotations={visibleAnnotations}
              openAnnotationId={popover?.mode === 'thread' ? popover.id : null}
              onOpenAnnotation={openThread}
              stoppedAtBySlug={stoppedAtBySlug}
              isAuthor={isAuthor}
              runBusy={runBusy}
              runError={runError}
              onRun={(response, action) => void actOnRun(response, action)}
              copiedResponseId={copiedResponseId}
              onCopyResponse={(response) => void copyResponse(response)}
              picker={{
                responses: visibleModels,
                replayInProgress,
                authorModelSlug,
                provenance,
                canAdd,
                atCap,
                models: availableModels,
                addingModelId,
                addError,
                turnCount: turns.length,
                openMenu,
                onOpenChange: (side, open) => {
                  setOpenMenu(open ? side : null);
                  if (open) setAddError(null);
                },
                onAssign: assign,
                onSwap: swap,
                onAdd: (side, model) => void addModelToView(model, side),
              }}
            />
          </div>

          {selection && !popover && canWrite && (
            <AnnotateSelectionButton selection={selection} onOpen={openNew} />
          )}

          {popover && (
            <AnnotationPopover
              popover={popover}
              panelRef={popoverRef}
              multiTurn={multiTurn}
              canWrite={canWrite}
              currentUserId={currentUserId}
              signInHref={signInHref}
              activeAnnotation={activeAnnotation}
              activeAnnotationTurn={activeAnnotationTurn}
              newAnnotationTurn={newAnnotationTurn}
              annotationPeople={annotationPeople}
              saving={saving}
              newKind={newKind}
              newBody={newBody}
              newError={newError}
              onNewKind={setNewKind}
              onNewBody={setNewBody}
              onSave={() => void saveAnnotation()}
              replyDraft={replyDraft}
              onReplyDraft={setReplyDraft}
              onSendReply={() => void sendReply()}
              onVote={(annotation) => void voteAnnotation(annotation)}
              onChangeKind={changeAnnotationKind}
              onDeleteAnnotation={deleteAnnotationAction}
              messageEdit={messageEdit}
              onStartMessageEdit={startMessageEdit}
              onMessageBody={(body) =>
                setMessageEdit((current) => (current ? { ...current, body } : current))
              }
              onSaveMessage={(annotation, message) =>
                void saveMessageEdit(annotation, message)
              }
              onCancelMessageEdit={() => setMessageEdit(null)}
              onDeleteMessage={deleteMessageAction}
              onClose={closePopover}
            />
          )}
        </div>

        <Discussion
          comparisonId={comparison.id}
          initialComments={initialComments}
          visibleModels={visibleModels}
          models={models}
          authorModelSlug={authorModelSlug}
          provenance={provenance}
          currentUserId={currentUserId}
          canWrite={canWrite}
          viewerSignedIn={viewerSignedIn}
          viewerSuspended={viewerSuspended}
          signInHref={signInHref}
          requireSignIn={requireSignIn}
        />
      </main>
    </div>
  );
}
