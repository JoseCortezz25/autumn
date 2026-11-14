/** Zoom steps of the image viewer, as a fraction of the fitted size. */
export const IMAGE_ZOOM_STEPS = [0.5, 0.75, 1, 1.5, 2, 3, 4] as const;

/** The zoom the viewer opens at: the image fitted to the window. */
export const IMAGE_ZOOM_FIT = 1;

const MIN_ZOOM = IMAGE_ZOOM_STEPS[0];
const MAX_ZOOM = IMAGE_ZOOM_STEPS[IMAGE_ZOOM_STEPS.length - 1];

/** The next zoom step above `zoom`, or the maximum. */
export function zoomIn(zoom: number): number {
  return IMAGE_ZOOM_STEPS.find(step => step > zoom) ?? MAX_ZOOM;
}

/** The next zoom step below `zoom`, or the minimum. */
export function zoomOut(zoom: number): number {
  return [...IMAGE_ZOOM_STEPS].reverse().find(step => step < zoom) ?? MIN_ZOOM;
}

export function canZoomIn(zoom: number): boolean {
  return zoom < MAX_ZOOM;
}

export function canZoomOut(zoom: number): boolean {
  return zoom > MIN_ZOOM;
}

/** Zoom as a whole percentage, for display. */
export function zoomPercent(zoom: number): number {
  return Math.round(zoom * 100);
}

export interface ImageSize {
  width: number;
  height: number;
}

/**
 * Size an image is drawn at: the image scaled to fit `available` (never
 * enlarged past its natural size), then multiplied by `zoom`.
 */
export function zoomedImageSize(
  natural: ImageSize,
  available: ImageSize,
  zoom: number
): ImageSize {
  if (natural.width <= 0 || natural.height <= 0) {
    return { width: 0, height: 0 };
  }
  const fit = Math.min(
    1,
    Math.max(0, available.width) / natural.width,
    Math.max(0, available.height) / natural.height
  );
  return {
    width: Math.round(natural.width * fit * zoom),
    height: Math.round(natural.height * fit * zoom)
  };
}
