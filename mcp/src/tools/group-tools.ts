import { z } from 'zod';
import type { Group } from '../features/groups/group-domain';
import type { GroupRepository } from '../features/groups/group-repository';
import {
  createGroup,
  deleteGroup,
  listGroups,
  renameGroup
} from '../features/groups/group-service';
import { MAX_GROUP_NAME_CHARS, MAX_GROUPS } from '../shared/contract';
import {
  ADDITIVE_WRITE,
  DESTRUCTIVE_DELETE,
  IDEMPOTENT_WRITE,
  READ_ONLY
} from './tool-annotations';
import { defineTool } from './tool-definition';
import type { ToolDefinition } from './tool-definition';

const NAME_RULES = `Names are trimmed, 1-${MAX_GROUP_NAME_CHARS} characters, no line breaks, and unique ignoring case.`;

const groupIdField = z.string().describe('Group id (UUID) from list_groups.');

function groupToDto(group: Group): Record<string, unknown> {
  return {
    id: group.id,
    name: group.name,
    position: group.position,
    createdAt: group.createdAt,
    updatedAt: group.updatedAt
  };
}

/** Every group tool, in the order the server registers them. */
export const GROUP_TOOLS: ReadonlyArray<ToolDefinition<GroupRepository>> = [
  defineTool({
    name: 'list_groups',
    title: 'List groups',
    description:
      'List all note groups in sidebar order (by `position`). Groups are flat (no nesting); ' +
      'a note belongs to at most one group or is Ungrouped. Timestamps are Unix epoch milliseconds.',
    inputSchema: {},
    annotations: READ_ONLY,
    run: (repository: GroupRepository) => ({
      groups: listGroups(repository).map(groupToDto)
    })
  }),

  defineTool({
    name: 'create_group',
    title: 'Create group',
    description: `Create a group at the end of the sidebar. ${NAME_RULES} At most ${MAX_GROUPS} groups.`,
    inputSchema: { name: z.string().describe('Group name.') },
    annotations: ADDITIVE_WRITE,
    run: (repository: GroupRepository, { name }) => ({
      group: groupToDto(createGroup(repository, name))
    })
  }),

  defineTool({
    name: 'rename_group',
    title: 'Rename group',
    description: `Rename a group. ${NAME_RULES}`,
    inputSchema: {
      id: groupIdField,
      name: z.string().describe('New group name.')
    },
    annotations: IDEMPOTENT_WRITE,
    run: (repository: GroupRepository, { id, name }) => ({
      group: groupToDto(renameGroup(repository, id, name))
    })
  }),

  defineTool({
    name: 'delete_group',
    title: 'Delete group',
    description:
      'Permanently delete a group. Its notes are NOT deleted: they become Ungrouped. ' +
      'This cannot be undone; confirm with the user unless they explicitly asked for it.',
    inputSchema: { id: groupIdField },
    annotations: DESTRUCTIVE_DELETE,
    run: (repository: GroupRepository, { id }) => {
      deleteGroup(repository, id);
      return { deleted: true, id };
    }
  })
];
