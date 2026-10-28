import { syntaxTree } from '@codemirror/language';
import { StateEffect, StateField } from '@codemirror/state';
import type { EditorState, Extension, Range } from '@codemirror/state';
import { Decoration, EditorView } from '@codemirror/view';
import type { DecorationSet } from '@codemirror/view';
import { IMAGE_PLACEMENTS, planLivePreview } from './live-preview-plan';
import type { LivePreviewItem } from './live-preview-plan';
import {
  BulletWidget,
  ImageWidget,
  RuleWidget,
  TableWidget,
  TaskCheckboxWidget,
  WikilinkWidget
} from './live-preview-widgets';
import { linkIndexField, setLinkIndex } from './wikilink-extension';
import type { LivePreviewRuntime } from './live-preview-widgets';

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

/** Lives outside the mode compartment so focus survives mode switches. */
export const focusTracking: Extension = [
  focusField,
  EditorView.focusChangeEffect.of((_state, isFocusing) =>
    setFocused.of(isFocusing)
  )
];

const bulletWidget = new BulletWidget();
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
      const isBlock = item.placement !== IMAGE_PLACEMENTS.inline;
      const widget = new ImageWidget(item.src, item.alt, isBlock, runtime);
      if (item.placement === IMAGE_PLACEMENTS.afterLine) {
        return Decoration.widget({ widget, block: true, side: 1 }).range(
          item.to
        );
      }
      // Inline replacement (styled as a block) keeps the line in the
      // document flow, so arrow keys stop on it and reveal the source.
      return Decoration.replace({ widget }).range(item.from, item.to);
    }
    case 'table':
      return Decoration.replace({
        widget: new TableWidget(item.table),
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
  const ranges = planLivePreview(state, selection, linkIndex?.resolve).map(
    item => toDecoration(item, runtime)
  );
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
      if (
        transaction.docChanged ||
        transaction.selection ||
        hasFocusChange ||
        hasTreeChange
      ) {
        return buildDecorations(transaction.state, runtime);
      }
      return value;
    },
    provide: field => EditorView.decorations.from(field)
  });
  return decorations;
}
