import { syntaxTree } from '@codemirror/language';
import { Facet, StateEffect, StateField } from '@codemirror/state';
import type { EditorState, Extension, Range } from '@codemirror/state';
import { Decoration, EditorView } from '@codemirror/view';
import type { DecorationSet } from '@codemirror/view';
import {
  IMAGE_PLACEMENTS,
  planLivePreview,
  planRawHighlights
} from './live-preview-plan';
import type {
  ImagePlacement,
  ImageRowPlacement,
  LivePreviewItem,
  SelectionSpan
} from './live-preview-plan';
import {
  BulletWidget,
  CalloutHeaderWidget,
  CodeCopyWidget,
  DatabaseWidget,
  MeetingWidget,
  IMAGE_LAYOUTS,
  ImageRowWidget,
  ImageWidget,
  RuleWidget,
  TableOfContentsWidget,
  TableWidget,
  TaskCheckboxWidget,
  WikilinkWidget
} from './live-preview-widgets';
import { linkIndexField, setLinkIndex } from './wikilink-extension';
import type {
  ImageLayout,
  ImageRowLayout,
  LivePreviewRuntime
} from './live-preview-widgets';

const setFocused = StateEffect.define<boolean>();

/** Whether the editor has focus; nothing is revealed while it does not. */
const focusField = StateField.define<boolean>({
  create: () => false,
  update: (value, transaction) => {
    for (const effect of transaction.effects) {
      if (effect.is(setFocused)) {
        return effect.value;
      }
    }
    return value;
  }
});

/** Whether the editor content has focus (as last reported to the state). */
export function isEditorFocused(state: EditorState): boolean {
  return state.field(focusField, false) ?? false;
}

function sameSpans(
  a: ReadonlyArray<SelectionSpan>,
  b: ReadonlyArray<SelectionSpan>
): boolean {
  return (
    a.length === b.length &&
    a.every(
      (span, index) => span.from === b[index].from && span.to === b[index].to
    )
  );
}

/**
 * Ranges other extensions ask the live preview to show as source, focused or
 * not (find-in-note provides its active match, so it is never hidden while the
 * find field has focus). Unlike the selection, they also open a table as
 * source. Equal inputs keep the same value, so a rebuild happens only when the
 * ranges actually change.
 */
export const livePreviewReveal = Facet.define<
  ReadonlyArray<SelectionSpan>,
  ReadonlyArray<SelectionSpan>
>({
  combine: values => (values.length === 1 ? values[0] : values.flat()),
  compareInput: sameSpans,
  compare: sameSpans
});

/** Lives outside the mode compartment so focus survives mode switches. */
export const focusTracking: Extension = [
  focusField,
  EditorView.focusChangeEffect.of((_state, isFocusing) =>
    setFocused.of(isFocusing)
  )
];

const bulletWidget = new BulletWidget();

function imageLayoutOf(placement: ImagePlacement): ImageLayout {
  switch (placement) {
    case IMAGE_PLACEMENTS.inline:
      return IMAGE_LAYOUTS.inline;
    case IMAGE_PLACEMENTS.listItem:
      return IMAGE_LAYOUTS.listItem;
    case IMAGE_PLACEMENTS.replaceLine:
    case IMAGE_PLACEMENTS.afterLine:
      return IMAGE_LAYOUTS.block;
  }
}

function imageRowLayoutOf(placement: ImageRowPlacement): ImageRowLayout {
  return placement === IMAGE_PLACEMENTS.listItem
    ? IMAGE_LAYOUTS.listItem
    : IMAGE_LAYOUTS.block;
}

const ruleWidget = new RuleWidget();

function toDecoration(
  item: LivePreviewItem,
  runtime: LivePreviewRuntime
): Range<Decoration> {
  switch (item.kind) {
    case 'hide':
      return Decoration.replace({}).range(item.from, item.to);
    case 'mark':
      return Decoration.mark({
        class: item.className,
        attributes: item.href ? { 'data-href': item.href } : undefined
      }).range(item.from, item.to);
    case 'line':
      return Decoration.line({ class: item.className }).range(item.from);
    case 'bullet':
      return Decoration.replace({ widget: bulletWidget }).range(
        item.from,
        item.to
      );
    case 'task':
      return Decoration.replace({
        widget: new TaskCheckboxWidget(
          item.isChecked,
          runtime.taskCheckboxLabel
        )
      }).range(item.from, item.to);
    case 'rule':
      return Decoration.replace({ widget: ruleWidget }).range(
        item.from,
        item.to
      );
    case 'image': {
      const widget = new ImageWidget(
        item.src,
        item.alt,
        item.width,
        imageLayoutOf(item.placement),
        item.indent,
        runtime
      );
      if (item.placement === IMAGE_PLACEMENTS.afterLine) {
        return Decoration.widget({ widget, block: true, side: 1 }).range(
          item.to
        );
      }
      // Inline replacement (styled as a block) keeps the line in the
      // document flow, so arrow keys stop on it and reveal the source.
      return Decoration.replace({ widget }).range(item.from, item.to);
    }
    case 'image-row': {
      const widget = new ImageRowWidget(
        item.images,
        item.from,
        imageRowLayoutOf(item.placement),
        item.indent,
        runtime
      );
      if (item.placement === IMAGE_PLACEMENTS.afterLine) {
        return Decoration.widget({ widget, block: true, side: 1 }).range(
          item.to
        );
      }
      // Like a single image: an inline replacement styled as a block.
      return Decoration.replace({ widget }).range(item.from, item.to);
    }
    case 'table':
      return Decoration.replace({
        widget: new TableWidget(item.table, item.source),
        block: true
      }).range(item.from, item.to);
    case 'database':
      return Decoration.replace({
        widget: new DatabaseWidget(
          item.databaseId,
          item.siblingDatabaseIds,
          runtime
        ),
        block: true
      }).range(item.from, item.to);
    case 'meeting':
      return Decoration.replace({
        widget: new MeetingWidget(item.meetingId, runtime),
        block: true
      }).range(item.from, item.to);
    case 'callout-header':
      // Inline replacement of the marker line; the body lines stay live text.
      return Decoration.replace({
        widget: new CalloutHeaderWidget(item.marker, item.source, runtime)
      }).range(item.from, item.to);
    case 'code-copy':
      return Decoration.widget({
        widget: new CodeCopyWidget(item.code, item.language, runtime),
        side: 1
      }).range(item.from);
    case 'toc':
      return Decoration.replace({
        widget: new TableOfContentsWidget(
          item.entries,
          runtime.tocTitle,
          runtime.tocEmptyLabel
        ),
        block: true
      }).range(item.from, item.to);
    case 'wikilink':
      return Decoration.replace({
        widget: new WikilinkWidget(
          item.label,
          item.target,
          item.resolution,
          runtime
        )
      }).range(item.from, item.to);
  }
}

function buildDecorations(
  state: EditorState,
  runtime: LivePreviewRuntime
): DecorationSet {
  const isFocused = state.field(focusField, false) ?? false;
  const selection = isFocused
    ? state.selection.ranges.map(range => ({
        from: range.from,
        to: range.to
      }))
    : [];
  const linkIndex = state.field(linkIndexField, false);
  const ranges = planLivePreview(
    state,
    selection,
    linkIndex?.resolve,
    state.facet(livePreviewReveal)
  ).map(item => toDecoration(item, runtime));
  return Decoration.set(ranges, true);
}

/**
 * Obsidian-style live preview: decorations computed from the Markdown syntax
 * tree. A state field (not a view plugin) because block widgets and
 * line-spanning replacements must come from state.
 */
export function livePreview(runtime: LivePreviewRuntime): Extension {
  const decorations = StateField.define<DecorationSet>({
    create: state => buildDecorations(state, runtime),
    update: (value, transaction) => {
      const hasFocusChange = transaction.effects.some(
        effect => effect.is(setFocused) || effect.is(setLinkIndex)
      );
      const hasTreeChange =
        syntaxTree(transaction.state) !== syntaxTree(transaction.startState);
      const hasRevealChange =
        transaction.state.facet(livePreviewReveal) !==
        transaction.startState.facet(livePreviewReveal);
      if (
        transaction.docChanged ||
        transaction.selection ||
        hasFocusChange ||
        hasTreeChange ||
        hasRevealChange
      ) {
        return buildDecorations(transaction.state, runtime);
      }
      return value;
    },
    provide: field => EditorView.decorations.from(field)
  });
  return decorations;
}

function buildRawHighlights(state: EditorState): DecorationSet {
  return Decoration.set(
    planRawHighlights(state).flatMap(item =>
      item.kind === 'mark'
        ? [Decoration.mark({ class: item.className }).range(item.from, item.to)]
        : []
    ),
    true
  );
}

/** Raw mode: highlighted text keeps its marker-pen background. */
export const rawTextHighlight: Extension = StateField.define<DecorationSet>({
  create: buildRawHighlights,
  update: (value, transaction) =>
    transaction.docChanged ||
    syntaxTree(transaction.state) !== syntaxTree(transaction.startState)
      ? buildRawHighlights(transaction.state)
      : value,
  provide: field => EditorView.decorations.from(field)
});
