import { describe, expect, it } from 'vitest';
import type { McpToolDto } from '../api/mcp.contracts';
import { groupToolsByKind, toolKind } from './tool-groups';

function tool(
  name: string,
  isReadOnly: boolean,
  isDestructive: boolean
): McpToolDto {
  return {
    name,
    title: name,
    description: '',
    isReadOnly,
    isDestructive,
    isIdempotent: false,
    inputs: []
  };
}

describe('groupToolsByKind', () => {
  it('orders Read, Write, Destructive and keeps manifest order inside', () => {
    const groups = groupToolsByKind([
      tool('delete_note', false, true),
      tool('list_notes', true, false),
      tool('create_note', false, false),
      tool('get_note', true, false)
    ]);
    expect(groups.map(group => group.kind)).toEqual([
      'read',
      'write',
      'destructive'
    ]);
    expect(groups[0].tools.map(item => item.name)).toEqual([
      'list_notes',
      'get_note'
    ]);
  });

  it('drops empty groups and never labels a destructive tool read-only', () => {
    expect(groupToolsByKind([tool('a', true, false)])).toHaveLength(1);
    expect(toolKind(tool('odd', true, true))).toBe('destructive');
  });
});
