import { ipcInvoke } from '@/shared/ipc/client';
import type { GroupDto } from './group.contracts';

export function listGroups(): Promise<GroupDto[]> {
  return ipcInvoke<GroupDto[]>('list_groups');
}

export function createGroup(name: string): Promise<GroupDto> {
  return ipcInvoke<GroupDto>('create_group', { request: { name } });
}

export function renameGroup(groupId: string, name: string): Promise<GroupDto> {
  return ipcInvoke<GroupDto>('rename_group', { request: { groupId, name } });
}

export function deleteGroup(groupId: string): Promise<void> {
  return ipcInvoke<void>('delete_group', { request: { groupId } });
}

export function reorderGroups(groupIds: string[]): Promise<GroupDto[]> {
  return ipcInvoke<GroupDto[]>('reorder_groups', { request: { groupIds } });
}
