import { useEffect, useRef, useState } from 'react';
import {
  createGroup,
  deleteGroup,
  listGroups,
  renameGroup,
  reorderGroups
} from '../api/group-client';
import type { GroupDto } from '../api/group.contracts';

export interface GroupList {
  groups: GroupDto[];
  refresh: () => Promise<void>;
  create: (name: string) => Promise<GroupDto>;
  rename: (groupId: string, name: string) => Promise<GroupDto>;
  remove: (groupId: string) => Promise<void>;
  reorder: (groupIds: string[]) => Promise<void>;
}

/** Groups ordered by `position`, refreshed after each mutation. */
export function useGroupList(): GroupList {
  const [groups, setGroups] = useState<GroupDto[]>([]);
  const requestTokenRef = useRef(0);

  async function refresh(): Promise<void> {
    const token = ++requestTokenRef.current;
    const result = await listGroups();
    if (token === requestTokenRef.current) {
      setGroups(result);
    }
  }

  useEffect(() => {
    void refresh().catch(() => undefined);
  }, []);

  async function create(name: string): Promise<GroupDto> {
    const group = await createGroup(name);
    await refresh();
    return group;
  }

  async function rename(groupId: string, name: string): Promise<GroupDto> {
    const group = await renameGroup(groupId, name);
    await refresh();
    return group;
  }

  async function remove(groupId: string): Promise<void> {
    await deleteGroup(groupId);
    await refresh();
  }

  async function reorder(groupIds: string[]): Promise<void> {
    setGroups(await reorderGroups(groupIds));
  }

  return { groups, refresh, create, rename, remove, reorder };
}
