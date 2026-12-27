import { useCallback, useEffect, useRef, useState } from 'react';
import { AppError } from '@/shared/ipc/app-error';
import {
  checkForUpdate,
  getUpdaterInfo,
  installUpdate,
  onMenuCheckForUpdates,
  onUpdateDownloadProgress
} from '../api/updates-client';
import type {
  AvailableUpdate,
  UpdateDownloadProgress,
  UpdateStatus
} from '../model/update-state';
import { UPDATE_STATUSES } from '../model/update-state';
import { updateMessages } from '../messages';

export interface UseAppUpdaterResult {
  currentVersion: string | null;
  isConfigured: boolean;
  status: UpdateStatus;
  availableUpdate: AvailableUpdate | null;
  progress: UpdateDownloadProgress | null;
  errorMessage: string | null;
  showUpdateToast: boolean;
  checkNow: () => Promise<void>;
  installNow: () => Promise<void>;
  dismissToast: () => void;
}

export function useAppUpdater(onMenuTrigger?: () => void): UseAppUpdaterResult {
  const [currentVersion, setCurrentVersion] = useState<string | null>(null);
  const [isConfigured, setIsConfigured] = useState(false);
  const [status, setStatus] = useState<UpdateStatus>(UPDATE_STATUSES.idle);
  const [availableUpdate, setAvailableUpdate] =
    useState<AvailableUpdate | null>(null);
  const [progress, setProgress] = useState<UpdateDownloadProgress | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isToastDismissed, setIsToastDismissed] = useState(false);

  const isBusyRef = useRef(false);
  const isMountedRef = useRef(true);
  const onMenuTriggerRef = useRef(onMenuTrigger);
  onMenuTriggerRef.current = onMenuTrigger;

  const runCheck = useCallback(async (silent: boolean) => {
    if (isBusyRef.current) {
      return;
    }
    isBusyRef.current = true;
    if (!silent) {
      setStatus(UPDATE_STATUSES.checking);
      setErrorMessage(null);
    }

    try {
      const result = await checkForUpdate();
      if (!isMountedRef.current) {
        return;
      }
      setCurrentVersion(result.currentVersion);
      if (result.status === 'not_configured') {
        setIsConfigured(false);
        setAvailableUpdate(null);
        setStatus(UPDATE_STATUSES.notConfigured);
      } else if (result.status === 'available') {
        setIsConfigured(true);
        setAvailableUpdate({
          version: result.version,
          publishedAt: result.publishedAt,
          notes: result.notes
        });
        setIsToastDismissed(false);
        setStatus(UPDATE_STATUSES.available);
      } else {
        setIsConfigured(true);
        setAvailableUpdate(null);
        setStatus(UPDATE_STATUSES.upToDate);
      }
    } catch (error: unknown) {
      if (!isMountedRef.current || silent) {
        return;
      }
      setStatus(UPDATE_STATUSES.error);
      setErrorMessage(
        error instanceof AppError ? error.message : updateMessages.checkFailed
      );
    } finally {
      isBusyRef.current = false;
    }
  }, []);

  const checkNow = useCallback(() => runCheck(false), [runCheck]);

  const installNow = useCallback(async () => {
    if (isBusyRef.current) {
      return;
    }
    isBusyRef.current = true;
    setStatus(UPDATE_STATUSES.downloading);
    setProgress(null);
    setErrorMessage(null);

    try {
      await installUpdate();
    } catch (error: unknown) {
      if (!isMountedRef.current) {
        return;
      }
      setStatus(UPDATE_STATUSES.error);
      setErrorMessage(
        error instanceof AppError ? error.message : updateMessages.installFailed
      );
    } finally {
      isBusyRef.current = false;
    }
  }, []);

  const dismissToast = useCallback(() => {
    setIsToastDismissed(true);
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    let cancelled = false;

    void getUpdaterInfo()
      .then(info => {
        if (cancelled) {
          return;
        }
        setCurrentVersion(info.currentVersion);
        setIsConfigured(info.isConfigured);
        if (!info.isConfigured) {
          setStatus(UPDATE_STATUSES.notConfigured);
          return;
        }
        void runCheck(true);
      })
      .catch(() => {
        // Non-Tauri environments (e.g. browser E2E) do not expose updater IPC.
      });

    return () => {
      cancelled = true;
      isMountedRef.current = false;
    };
  }, [runCheck]);

  useEffect(() => {
    let cancelled = false;
    let unlistenProgress: (() => void) | null = null;
    let unlistenMenu: (() => void) | null = null;

    void onUpdateDownloadProgress(payload => {
      if (!cancelled) {
        setProgress(payload);
      }
    })
      .then(unlisten => {
        if (cancelled) {
          unlisten();
        } else {
          unlistenProgress = unlisten;
        }
      })
      .catch(() => {});

    void onMenuCheckForUpdates(() => {
      if (!cancelled) {
        onMenuTriggerRef.current?.();
        void runCheck(false);
      }
    })
      .then(unlisten => {
        if (cancelled) {
          unlisten();
        } else {
          unlistenMenu = unlisten;
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      unlistenProgress?.();
      unlistenMenu?.();
    };
  }, [runCheck]);

  const showUpdateToast =
    status === UPDATE_STATUSES.available &&
    availableUpdate !== null &&
    !isToastDismissed;

  return {
    currentVersion,
    isConfigured,
    status,
    availableUpdate,
    progress,
    errorMessage,
    showUpdateToast,
    checkNow,
    installNow,
    dismissToast
  };
}
