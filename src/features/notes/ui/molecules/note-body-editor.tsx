import { useEffect, useImperativeHandle, useRef, useState } from 'react';
import { canOpenInBlockEditor } from '../../block-editor/block-editor-schema';
import { BlockEditor } from './block-editor';
import { MarkdownEditor } from './markdown-editor';
import type {
  MarkdownEditorHandle,
  MarkdownEditorProps
} from './markdown-editor';

const EDITOR_ENGINES = {
  /** Tiptap block editor (Live). */
  blocks: 'blocks',
  /** CodeMirror: Raw, and Live for notes the block editor cannot keep exact. */
  codeMirror: 'codeMirror'
} as const;

type EditorEngine = (typeof EDITOR_ENGINES)[keyof typeof EDITOR_ENGINES];

/** Live opens in the block editor when the round-trip guard allows it. */
function engineFor(isLivePreview: boolean, value: string): EditorEngine {
  return isLivePreview && canOpenInBlockEditor(value)
    ? EDITOR_ENGINES.blocks
    : EDITOR_ENGINES.codeMirror;
}

/**
 * The note body: Raw is the CodeMirror source editor; Live is the block
 * editor, or the CodeMirror Live editor for a note the block editor cannot
 * write back byte for byte (checked each time the note enters Live, and on
 * every external reload). A note that stays in CodeMirror keeps one editor
 * across Raw ⇄ Live, as before. Switching engines keeps the focus in the
 * body when it was there (`⌘E` while typing).
 */
export function NoteBodyEditor(props: MarkdownEditorProps) {
  const { isLivePreview, value, handleRef } = props;
  const [engine, setEngine] = useState(() => engineFor(isLivePreview, value));
  const [shownMode, setShownMode] = useState(isLivePreview);
  const bodyRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<MarkdownEditorHandle>(null);
  const isFocusPendingRef = useRef(false);

  // Entering or leaving Live picks the engine again (Raw may have changed
  // the note). Adjusted while rendering, so no frame shows the old engine.
  if (shownMode !== isLivePreview) {
    setShownMode(isLivePreview);
    const next = engineFor(isLivePreview, value);
    if (next !== engine) {
      isFocusPendingRef.current = Boolean(
        bodyRef.current?.contains(document.activeElement)
      );
      setEngine(next);
    }
  }

  // The block editor focuses itself on creation (`isAutoFocused`).
  useEffect(() => {
    if (!isFocusPendingRef.current) {
      return;
    }
    isFocusPendingRef.current = false;
    if (engine === EDITOR_ENGINES.codeMirror) {
      editorRef.current?.focus();
    }
  }, [engine]);

  useImperativeHandle(handleRef, () => ({
    focus: () => editorRef.current?.focus(),
    getSelection: () =>
      editorRef.current?.getSelection() ?? { start: 0, end: 0 },
    applyEdit: (nextValue, cursor) =>
      editorRef.current?.applyEdit(nextValue, cursor),
    openFind: () => editorRef.current?.openFind() ?? false
  }));

  function handleUnsupported() {
    isFocusPendingRef.current = Boolean(
      bodyRef.current?.contains(document.activeElement)
    );
    setEngine(EDITOR_ENGINES.codeMirror);
  }

  return (
    <div ref={bodyRef} className="note-body-editor">
      {engine === EDITOR_ENGINES.blocks ? (
        <BlockEditor
          handleRef={editorRef}
          value={value}
          ariaLabel={props.ariaLabel}
          placeholder={props.placeholder}
          labels={props.labels}
          linkIndex={props.linkIndex}
          resolveImageSource={props.resolveImageSource}
          isAutoFocused={isFocusPendingRef.current}
          onChange={props.onChange}
          onBlur={props.onBlur}
          onImageFiles={props.onImageFiles}
          onOpenLink={props.onOpenLink}
          linkPreviews={props.linkPreviews}
          onOpenWikilink={props.onOpenWikilink}
          onOpenImage={props.onOpenImage}
          onCopyImage={props.onCopyImage}
          onOpenNote={props.onOpenNote}
          onCreateDatabase={props.onCreateDatabase}
          onCreateMeeting={props.onCreateMeeting}
          onMeetingNotInserted={props.onMeetingNotInserted}
          onCreateDatabaseFromTable={props.onCreateDatabaseFromTable}
          onCreatePage={props.onCreatePage}
          onPageCreated={props.onPageCreated}
          onPageBlocksRemoved={props.onPageBlocksRemoved}
          onUnsupported={handleUnsupported}
        />
      ) : (
        <MarkdownEditor {...props} handleRef={editorRef} />
      )}
    </div>
  );
}
