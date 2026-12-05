import { useEffect, useRef, useState } from 'react';
import { Icon } from '@/shared/ui/atoms/icon';
import { IconButton } from '@/shared/ui/atoms/icon-button';
import { ConfirmDialog } from '@/shared/ui/molecules/confirm-dialog';
import { MenuPopover } from '@/shared/ui/molecules/menu-popover';
import type { MenuEntry } from '@/shared/ui/molecules/menu-popover';
import { useCopyFeedback } from '@/shared/hooks/use-copy-feedback';
import { hasErrorCode } from '@/shared/ipc/app-error';
import { ERROR_CODES } from '@/shared/ipc/contracts';
import {
  ACTION_BUTTON_SIZES,
  ACTION_BUTTON_VARIANTS,
  MeetingActionButton
} from '../atoms/meeting-action-button';
import { MeetingStatusDot } from '../atoms/meeting-status-dot';
import { MeetingKindPicker } from '../molecules/meeting-kind-picker';
import type { MeetingKindPickerOption } from '../molecules/meeting-kind-picker';
import { MeetingLiveControls } from '../molecules/meeting-live-controls';
import { MeetingTitleField } from '../molecules/meeting-title-field';
import { MeetingClock } from './meeting-clock';
import { useMeetingRecording } from '../../hooks/use-meeting-recording';
import { useMeetingLevel } from '../../hooks/use-meeting-level';
import { useMeetingTitle } from '../../hooks/use-meeting-title';
import { useMeetingDeletion } from '../../hooks/use-meeting-deletion';
import type {
  MeetingDetailDto,
  MeetingDto,
  MeetingKind
} from '../../api/meeting.contracts';
import {
  MAX_MEETING_TITLE_CHARS,
  MEETING_KINDS,
  MEETING_STATUSES
} from '../../api/meeting.contracts';
import { MEETING_BLOCK_PHASES } from '../../model/meeting-block-view';
import type {
  MeetingBlockAttention,
  MeetingBlockPhase
} from '../../model/meeting-block-view';
import {
  formatMeetingDate,
  formatMeetingDuration
} from '../../model/meeting-summary';
import { userFacingRecordingError } from '../../model/meeting-error';
import {
  TRACK_STATES,
  toTrackRows,
  trackNoticeOf,
  tracksFor,
  withSystemAudioSilence
} from '../../model/meeting-tracks';
import {
  toTranscriptLines,
  transcriptToText
} from '../../model/transcript-view';
import { meetingMessages, meetingTrackRowLabels } from '../../messages';

const KIND_OPTIONS: ReadonlyArray<MeetingKindPickerOption<MeetingKind>> = [
  {
    value: MEETING_KINDS.inPerson,
    label: meetingMessages.kinds.inPerson.label,
    hint: meetingMessages.kinds.inPerson.hint,
    icon: 'people'
  },
  {
    value: MEETING_KINDS.virtual,
    label: meetingMessages.kinds.virtual.label,
    hint: meetingMessages.kinds.virtual.hint,
    icon: 'videoCall'
  }
];

const TRACK_NOTICES = {
  [TRACK_STATES.unavailable]: meetingMessages.tracks.unavailableHint,
  [TRACK_STATES.silent]: meetingMessages.tracks.silentHint
} as const;

const COPY_ID = 'transcript';

/**
 * The control that takes the focus when a command the user ran from the
 * row changes the phase (its controls are replaced): Stop once recording,
 * the transcription's action once ended (else the collapse toggle), Start
 * on a draft.
 */
function phaseFocusTargetOf(
  row: HTMLElement,
  phase: MeetingBlockPhase
): HTMLElement | null {
  switch (phase) {
    case MEETING_BLOCK_PHASES.draft:
      return row.querySelector('.meeting-action-button--start');
    case MEETING_BLOCK_PHASES.live:
      return row.querySelector('.meeting-action-button--stop');
    case MEETING_BLOCK_PHASES.ended:
      return (
        row
          .closest('.meeting-block')
          ?.querySelector<HTMLElement>(
            '.meeting-block__body:not([hidden]) .meeting-transcription-line button'
          ) ?? row.querySelector('.meeting-block__toggle')
      );
  }
}

export interface MeetingBlockHeaderProps {
  detail: MeetingDetailDto;
  phase: MeetingBlockPhase;
  /** The picked kind before the start, else the stored one. */
  kind: MeetingKind;
  isCollapsed: boolean;
  /** What the hidden body needs from the user, marked on the row; `null`: nothing. */
  attention: MeetingBlockAttention | null;
  /** Id of the body the collapse toggle shows and hides. */
  bodyId: string;
  onKindChange: (kind: MeetingKind) => void;
  onToggleCollapsed: () => void;
  onMeetingChange: (meeting: MeetingDto) => void;
  onRefresh: () => void;
}

/**
 * The block's one row and what it needs to say right under it. Left: a
 * glyph (the live dot while recording) and the title, edited in place.
 * Middle, by phase: the kind and Start recording (draft); timer, meters,
 * mutes, Pause and Stop (live); date and duration (ended). Right: the
 * collapse toggle and an overflow menu (copy transcript, delete).
 */
export function MeetingBlockHeader({
  detail,
  phase,
  kind,
  isCollapsed,
  attention,
  bodyId,
  onKindChange,
  onToggleCollapsed,
  onMeetingChange,
  onRefresh
}: MeetingBlockHeaderProps) {
  const stored = detail.meeting;
  const recording = useMeetingRecording(stored.id);
  const title = useMeetingTitle(stored, onMeetingChange, onRefresh);
  const deletion = useMeetingDeletion(stored.id);
  const levels = useMeetingLevel(
    stored.id,
    stored.status === MEETING_STATUSES.recording
  );
  const copyFeedback = useCopyFeedback();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  // The user ran a phase-changing command with the focus in the row.
  const shouldFocusNextPhaseRef = useRef(false);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  // When the block mounted: the ended row leaves the year out for this one.
  const [now] = useState(Date.now);
  const isLive = phase === MEETING_BLOCK_PHASES.live;
  const isPaused = stored.status === MEETING_STATUSES.paused;
  const hasTranscript = detail.segments.length > 0;

  async function runCommand(command: () => Promise<MeetingDto>) {
    try {
      onMeetingChange(await command());
      setErrorMessage(null);
    } catch (error: unknown) {
      shouldFocusNextPhaseRef.current = false;
      setErrorMessage(userFacingRecordingError(error));
      onRefresh();
    }
  }

  /** Start and Stop replace the row's controls: the focus follows. */
  function runPhaseCommand(command: () => Promise<MeetingDto>) {
    shouldFocusNextPhaseRef.current =
      rowRef.current?.contains(document.activeElement) ?? false;
    void runCommand(command);
  }

  useEffect(() => {
    if (!shouldFocusNextPhaseRef.current || rowRef.current === null) {
      return;
    }
    shouldFocusNextPhaseRef.current = false;
    phaseFocusTargetOf(rowRef.current, phase)?.focus();
  }, [phase]);

  function handleDelete() {
    setIsDeleteOpen(false);
    deletion
      .remove()
      .then(onRefresh)
      .catch((error: unknown) => {
        setErrorMessage(
          hasErrorCode(error, ERROR_CODES.validationFailed)
            ? meetingMessages.block.deleteWhileLive
            : meetingMessages.block.deleteFailed
        );
      });
  }

  function handleCopyTranscript() {
    const lines = toTranscriptLines(
      detail.segments,
      stored.systemRecordingFile === null
        ? null
        : meetingMessages.transcript.sources
    );
    copyFeedback.copy(COPY_ID, transcriptToText(lines));
  }

  const tracks = withSystemAudioSilence(
    tracksFor(stored, kind),
    levels.isSystemAudioSilent
  );
  const trackNotice = isLive ? trackNoticeOf(tracks) : null;
  const menuEntries: MenuEntry[] = [
    ...(hasTranscript
      ? [
          {
            kind: 'item' as const,
            id: 'copy-transcript',
            label: meetingMessages.block.copyTranscript,
            icon: 'copy' as const,
            onSelect: handleCopyTranscript
          },
          { kind: 'separator' as const, id: 'copy-separator' }
        ]
      : []),
    {
      kind: 'item',
      id: 'delete',
      label: meetingMessages.block.delete,
      icon: 'trash',
      isDanger: true,
      isDisabled: isLive || recording.isPending || deletion.isDeleting,
      disabledReason: isLive
        ? meetingMessages.block.deleteWhileLive
        : undefined,
      onSelect: () => setIsDeleteOpen(true)
    }
  ];
  const copyStatus =
    copyFeedback.lastOutcome === null
      ? ''
      : copyFeedback.lastOutcome.outcome === 'copied'
        ? meetingMessages.block.transcriptCopied
        : meetingMessages.transcript.copyFailed;

  function renderControls() {
    switch (phase) {
      case MEETING_BLOCK_PHASES.draft:
        return (
          <>
            <MeetingKindPicker<MeetingKind>
              legend={meetingMessages.panel.kindLegend}
              options={KIND_OPTIONS}
              value={kind}
              disabled={recording.isPending}
              onChange={onKindChange}
            />
            <MeetingActionButton
              icon="record"
              variant={ACTION_BUTTON_VARIANTS.start}
              size={ACTION_BUTTON_SIZES.compact}
              label={
                recording.isPending
                  ? meetingMessages.panel.starting
                  : meetingMessages.controls.record
              }
              disabled={recording.isPending}
              // Rust shows the floating controls once the main window loses focus.
              onClick={() => runPhaseCommand(() => recording.start(kind))}
            />
          </>
        );
      case MEETING_BLOCK_PHASES.live:
        return (
          <MeetingLiveControls
            isPaused={isPaused}
            timer={
              <MeetingClock
                meeting={stored}
                label={meetingMessages.elapsedLabel}
              />
            }
            tracks={toTrackRows(tracks, meetingTrackRowLabels)}
            meterRefs={levels.meters}
            labels={{
              pause: meetingMessages.controls.pause,
              resume: meetingMessages.controls.resume,
              stop: meetingMessages.controls.stopShort,
              stopTitle: meetingMessages.controls.stop,
              tracks: meetingMessages.panel.tracksLabel
            }}
            isPending={recording.isPending}
            onTogglePause={() =>
              void runCommand(isPaused ? recording.resume : recording.pause)
            }
            onStop={() => runPhaseCommand(recording.stop)}
            onToggleMute={source =>
              void runCommand(() => recording.toggleMute(source))
            }
          />
        );
      case MEETING_BLOCK_PHASES.ended: {
        // An ended meeting has no running segment: its time is stored.
        const duration = formatMeetingDuration(stored.activeMs);
        const startedAt = stored.startedAt ?? stored.endedAt;
        const date =
          startedAt === null ? null : formatMeetingDate(startedAt, now);
        return (
          <p className="meeting-block__meta">
            {date === null ? null : (
              <span title={meetingMessages.block.recordedAt(date)}>{date}</span>
            )}
            <span title={meetingMessages.block.durationLabel(duration)}>
              {duration}
            </span>
          </p>
        );
      }
    }
  }

  return (
    <>
      <div ref={rowRef} className="meeting-block__row">
        <div className="meeting-block__head">
          <span className="meeting-block__glyph" aria-hidden="true">
            {isLive ? (
              <MeetingStatusDot tone={isPaused ? 'paused' : 'recording'} />
            ) : (
              <Icon name="mic" size={16} />
            )}
          </span>
          <MeetingTitleField
            value={title.value}
            label={meetingMessages.block.title}
            maxLength={MAX_MEETING_TITLE_CHARS}
            onChange={title.onChange}
            onCommit={title.commit}
            onCancel={title.cancel}
          />
        </div>
        {/* Keyed by phase: a new phase mounts fresh and fades in. */}
        <div
          key={phase}
          className={`meeting-block__controls meeting-block__controls--${phase}`}
        >
          {renderControls()}
        </div>
        {/* One region for the whole life of the block, so each change of
            status is announced (a region mounted with its text is not). */}
        <span className="meeting-block__sr-status" aria-live="polite">
          {recording.isPending && phase === MEETING_BLOCK_PHASES.draft
            ? meetingMessages.panel.starting
            : meetingMessages.statusLabels[stored.status]}
        </span>
        <div className="meeting-block__tail">
          <span className="meeting-block__copy-status" role="status">
            {copyStatus}
          </span>
          {attention === null ? null : (
            <span
              className="meeting-block__attention"
              role="img"
              aria-label={meetingMessages.block.attention[attention]}
              title={meetingMessages.block.attention[attention]}
            >
              <Icon name="alert" size={15} />
            </span>
          )}
          <IconButton
            icon="chevronDown"
            label={
              isCollapsed
                ? meetingMessages.block.expand
                : meetingMessages.block.collapse
            }
            className="meeting-block__toggle"
            aria-expanded={!isCollapsed}
            aria-controls={bodyId}
            onClick={onToggleCollapsed}
          />
          <MenuPopover
            triggerLabel={meetingMessages.block.actions}
            triggerSize="md"
            triggerClassName="meeting-block__menu-trigger"
            entries={menuEntries}
          />
        </div>
      </div>
      {title.hasFailed ? (
        <p className="meeting-block__notice" role="alert">
          {meetingMessages.block.renameFailed}
        </p>
      ) : null}
      {errorMessage ? (
        <p className="meeting-block__notice" role="alert">
          {errorMessage}
        </p>
      ) : null}
      {trackNotice === null ? null : (
        <p
          className="meeting-block__notice meeting-block__notice--track"
          role={trackNotice === TRACK_STATES.silent ? 'status' : undefined}
        >
          {TRACK_NOTICES[trackNotice]}
        </p>
      )}
      <ConfirmDialog
        isOpen={isDeleteOpen}
        title={meetingMessages.block.deleteTitle}
        description={meetingMessages.block.deleteDescription}
        confirmLabel={meetingMessages.block.delete}
        isDanger
        onConfirm={handleDelete}
        onCancel={() => setIsDeleteOpen(false)}
      />
    </>
  );
}
