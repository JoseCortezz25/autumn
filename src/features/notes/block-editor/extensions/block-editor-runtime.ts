import type { ImageFrameRuntime } from '../../editor/image-frame';
import type { CalloutHeaderHostOptions } from '../../editor/live-preview-widgets';
import type { LinkResolution } from '../../model/link-resolution';

/**
 * What the block editor's rendered nodes (images, wiki-links, callouts, the
 * table of contents, embedded databases) need from the app: copy, URL policy
 * and callbacks. The React molecule passes an object whose getters read its
 * latest props, so the editor never needs to be re-created. Same contract
 * as the CodeMirror Live editor's `LivePreviewRuntime`.
 *
 * Pass a class instance, not a plain object: `Extension.configure` deep
 * merges plain objects (reading each getter once) but keeps instances.
 */
export interface BlockEditorRuntime extends ImageFrameRuntime {
  /** Opens the note a `[[target]]` link points to (creating it when unresolved). */
  onOpenWikilink: (target: string) => void;
  /** Tooltip of a wiki-link chip. */
  wikilinkTitle: (target: string, resolution: LinkResolution) => string;
  /** Title shown at the top of a `[TOC]` block. */
  tocTitle: string;
  /** Shown in a `[TOC]` block when the note has no headings. */
  tocEmptyLabel: string;
  /** Mounts a callout header (icon and color menu) into `host`; returns its unmount function. */
  mountCalloutHeader: (
    host: HTMLElement,
    options: CalloutHeaderHostOptions
  ) => () => void;
  /** Mounts the embedded database table into `host`; returns its unmount function. */
  mountDatabaseBlock: (host: HTMLElement, databaseId: string) => () => void;
}

const noop = () => undefined;

/**
 * The runtime of an editor with no app around it (tests, the schema used to
 * load Markdown): images are blocked, callbacks do nothing.
 */
export const HEADLESS_BLOCK_EDITOR_RUNTIME: BlockEditorRuntime = {
  resolveImageSource: () => null,
  onOpenImage: noop,
  imageOpenLabel: alt => alt,
  imageOptionsLabel: '',
  onCopyImage: () => Promise.resolve(),
  imageCopyLabels: { copy: '', copied: '', failed: '' },
  blockedImageLabel: alt => alt,
  brokenImageLabel: alt => alt,
  imageResizeLabel: '',
  imageWidthLabel: width => String(width),
  imageSizeToolbarLabel: '',
  imageSizeChoiceLabel: choice => choice,
  imageSizeChoiceTitle: choice => choice,
  onOpenWikilink: noop,
  wikilinkTitle: target => target,
  tocTitle: '',
  tocEmptyLabel: '',
  mountCalloutHeader: () => noop,
  mountDatabaseBlock: () => noop
};
