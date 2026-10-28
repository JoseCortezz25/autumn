export const exportMessages = {
  completed: (notes: number, folder: string) =>
    notes === 1
      ? `Exported 1 note to “${folder}”.`
      : `Exported ${notes} notes to “${folder}”.`,
  images: (images: number) =>
    images === 1 ? '1 image saved.' : `${images} images saved.`,
  missingImages: (missing: number) =>
    missing === 1
      ? '1 image could not be found and kept its original link.'
      : `${missing} images could not be found and kept their original links.`,
  failed: (reason: string) => `Export failed. ${reason}`
} as const;
