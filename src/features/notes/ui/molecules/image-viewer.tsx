import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { IconButton } from '@/shared/ui/atoms/icon-button';
import {
  IMAGE_ZOOM_FIT,
  canZoomIn,
  canZoomOut,
  zoomIn,
  zoomOut,
  zoomPercent,
  zoomedImageSize
} from '../../model/image-zoom';
import type { ImageSize } from '../../model/image-zoom';
import './image-viewer.css';

export interface ImageViewerImage {
  /** Loadable URL, already approved by the editor's image resolver. */
  src: string;
  alt: string;
}

export interface ImageViewerLabels {
  title: string;
  viewport: string;
  zoomIn: string;
  zoomOut: string;
  resetZoom: string;
  zoomLevel: (percent: number) => string;
  close: string;
}

export interface ImageViewerProps {
  /** The image shown; `null` keeps the viewer closed. */
  image: ImageViewerImage | null;
  labels: ImageViewerLabels;
  onClose: () => void;
}

/**
 * Full-window preview of a note image on the native `<dialog>` (focus trap,
 * Escape, top layer). Opens fitted to the window; zoom with the buttons or
 * `+`, `-` and `0`. A click on the backdrop closes it.
 */
export function ImageViewer({ image, labels, onClose }: ImageViewerProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(IMAGE_ZOOM_FIT);
  const [shownSrc, setShownSrc] = useState(image?.src ?? null);
  const [naturalSize, setNaturalSize] = useState<ImageSize | null>(null);
  const [availableSize, setAvailableSize] = useState<ImageSize | null>(null);

  // A different image always opens fitted.
  if ((image?.src ?? null) !== shownSrc) {
    setShownSrc(image?.src ?? null);
    setZoom(IMAGE_ZOOM_FIT);
    setNaturalSize(null);
  }

  const isOpen = image !== null;

  // Tracks the area the fitted image may fill (the viewport's content box).
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!isOpen || !viewport) {
      return;
    }
    const measure = () => {
      const style = getComputedStyle(viewport);
      setAvailableSize({
        width:
          viewport.clientWidth -
          parseFloat(style.paddingLeft) -
          parseFloat(style.paddingRight),
        height:
          viewport.clientHeight -
          parseFloat(style.paddingTop) -
          parseFloat(style.paddingBottom)
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [isOpen]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }
    if (isOpen && !dialog.open) {
      dialog.showModal();
    } else if (!isOpen && dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  function handleKeyDown(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.metaKey || event.ctrlKey || event.altKey) {
      return;
    }
    if (event.key === '+' || event.key === '=') {
      event.preventDefault();
      setZoom(zoomIn);
    } else if (event.key === '-') {
      event.preventDefault();
      setZoom(zoomOut);
    } else if (event.key === '0') {
      event.preventDefault();
      setZoom(IMAGE_ZOOM_FIT);
    }
  }

  const isFitted = zoom <= IMAGE_ZOOM_FIT;
  const drawnSize =
    naturalSize && availableSize
      ? zoomedImageSize(naturalSize, availableSize, zoom)
      : null;

  return (
    <dialog
      ref={dialogRef}
      className="image-viewer"
      aria-label={image?.alt ? image.alt : labels.title}
      onCancel={event => {
        event.preventDefault();
        onClose();
      }}
      onClick={event => {
        // The backdrop and the empty area around the image close it.
        if (
          event.target === dialogRef.current ||
          event.target === viewportRef.current
        ) {
          onClose();
        }
      }}
      onKeyDown={handleKeyDown}
    >
      {image ? (
        <div className="image-viewer__panel">
          <div className="image-viewer__toolbar">
            <IconButton
              icon="minus"
              size="sm"
              label={labels.zoomOut}
              disabled={!canZoomOut(zoom)}
              onClick={() => setZoom(zoomOut)}
            />
            <button
              type="button"
              className="image-viewer__zoom-level"
              title={labels.resetZoom}
              aria-label={`${labels.resetZoom} (${labels.zoomLevel(zoomPercent(zoom))})`}
              onClick={() => setZoom(IMAGE_ZOOM_FIT)}
            >
              {labels.zoomLevel(zoomPercent(zoom))}
            </button>
            <IconButton
              icon="plus"
              size="sm"
              label={labels.zoomIn}
              disabled={!canZoomIn(zoom)}
              onClick={() => setZoom(zoomIn)}
            />
            <span className="image-viewer__divider" aria-hidden="true" />
            <IconButton
              icon="close"
              size="sm"
              label={labels.close}
              onClick={onClose}
            />
          </div>
          <div
            ref={viewportRef}
            className={
              isFitted
                ? 'image-viewer__viewport'
                : 'image-viewer__viewport image-viewer__viewport--zoomed'
            }
            role="region"
            aria-label={labels.viewport}
            tabIndex={0}
          >
            <img
              className="image-viewer__image"
              src={image.src}
              alt={image.alt}
              draggable={false}
              style={
                drawnSize
                  ? { width: drawnSize.width, height: drawnSize.height }
                  : { visibility: 'hidden' }
              }
              onLoad={event =>
                setNaturalSize({
                  width: event.currentTarget.naturalWidth,
                  height: event.currentTarget.naturalHeight
                })
              }
            />
          </div>
        </div>
      ) : null}
    </dialog>
  );
}
