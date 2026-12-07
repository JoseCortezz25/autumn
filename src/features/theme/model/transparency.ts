export const TRANSPARENCY_INTENSITIES = {
  subtle: 'subtle',
  balanced: 'balanced',
  strong: 'strong'
} as const;

export type TransparencyIntensity =
  (typeof TRANSPARENCY_INTENSITIES)[keyof typeof TRANSPARENCY_INTENSITIES];

export interface TransparencySetting {
  enabled: boolean;
  intensity: TransparencyIntensity;
}

export const DEFAULT_TRANSPARENCY_SETTING: TransparencySetting = {
  enabled: true,
  intensity: TRANSPARENCY_INTENSITIES.subtle
};

export function isTransparencyIntensity(
  value: unknown
): value is TransparencyIntensity {
  return (
    typeof value === 'string' &&
    (Object.values(TRANSPARENCY_INTENSITIES) as string[]).includes(value)
  );
}

export function parseTransparencyIntensity(
  value: unknown
): TransparencyIntensity {
  return isTransparencyIntensity(value)
    ? value
    : DEFAULT_TRANSPARENCY_SETTING.intensity;
}

/** Attributes read by the CSS tokens; both live on `<html>`. */
export const TRANSPARENCY_ATTRIBUTE = 'data-transparency';
export const TRANSPARENCY_INTENSITY_ATTRIBUTE = 'data-transparency-intensity';

/** Order the settings control and the CSS levels share: softest → strongest. */
export const TRANSPARENCY_INTENSITY_ORDER: ReadonlyArray<TransparencyIntensity> =
  [
    TRANSPARENCY_INTENSITIES.subtle,
    TRANSPARENCY_INTENSITIES.balanced,
    TRANSPARENCY_INTENSITIES.strong
  ];
