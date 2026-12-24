import { z } from 'zod';
import type { ImageSummary } from '../features/images/image-domain';
import type { ImageRepository } from '../features/images/image-repository';
import { getImage, listImages } from '../features/images/image-service';
import { MAX_SEARCH_RESULTS } from '../shared/contract';
import { READ_ONLY } from './tool-annotations';
import { defineTool } from './tool-definition';
import type { ToolDefinition } from './tool-definition';

function imageSummaryToDto(image: ImageSummary): Record<string, unknown> {
  return {
    id: image.id,
    noteId: image.noteId,
    mime: image.mime,
    size: image.size,
    createdAt: image.createdAt
  };
}

/** Read-only image tools: images are uploaded in the app only. */
export const IMAGE_TOOLS: ReadonlyArray<ToolDefinition<ImageRepository>> = [
  defineTool({
    name: 'list_images',
    title: 'List images',
    description:
      'List metadata of images stored in the app (`id`, `noteId`, `mime`, `size`, `createdAt`), ' +
      'newest first. Optionally filter by `noteId` and paginate with `limit` / `offset`. ' +
      'Returns `{ images, total, hasMore }`. Call get_image to inspect an image referenced as ' +
      '`![alt](autumn-image://<id>)`. Timestamps are Unix epoch milliseconds.',
    inputSchema: {
      noteId: z
        .string()
        .optional()
        .describe('Only images attached to this note (UUID).'),
      limit: z
        .number()
        .int()
        .optional()
        .describe(`Maximum number of images to return (1-${MAX_SEARCH_RESULTS}).`),
      offset: z
        .number()
        .int()
        .optional()
        .describe('Number of matching images to skip (default 0).')
    },
    annotations: READ_ONLY,
    run: (repository: ImageRepository, { noteId, limit, offset }) => {
      const page = listImages(repository, { noteId, limit, offset });
      return {
        images: page.images.map(imageSummaryToDto),
        total: page.total,
        hasMore: page.hasMore
      };
    }
  }),

  defineTool({
    name: 'get_image',
    title: 'Get image',
    description:
      'Read one app-managed image by its id (from an `autumn-image://<id>` link or list_images). ' +
      'Returns metadata (`id`, `noteId`, `mime`, `size`, `createdAt`) and an MCP image content ' +
      'block so vision-capable agents can inspect screenshots and diagrams stored in notes.',
    inputSchema: {
      id: z
        .string()
        .describe('Image id (UUID) from `autumn-image://<id>` or list_images.')
    },
    annotations: READ_ONLY,
    run: (repository: ImageRepository, { id }) => {
      const asset = getImage(repository, id);
      const base64 = Buffer.from(asset.bytes).toString('base64');
      return {
        structured: { image: imageSummaryToDto(asset) },
        content: [{ type: 'image', data: base64, mimeType: asset.mime }]
      };
    }
  })
];
