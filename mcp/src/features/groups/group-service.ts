import { AppError } from '../../shared/app-error';
import { nowMillis } from '../../shared/clock';
import { MAX_GROUPS } from '../../shared/contract';
import type { Group } from './group-domain';
import { parseGroupId, parseGroupName } from './group-domain';
import type { GroupRepository } from './group-repository';

function nameTakenError(): AppError {
  return AppError.validation('A group with that name already exists.');
}

function groupNotFound(): AppError {
  return AppError.notFound('The group does not exist.');
}

export function listGroups(repository: GroupRepository): Group[] {
  return repository.list();
}

export function createGroup(repository: GroupRepository, name: string): Group {
  const outcome = repository.create(parseGroupName(name), nowMillis());
  switch (outcome.kind) {
    case 'created':
      return outcome.group;
    case 'name_taken':
      throw nameTakenError();
    case 'limit_reached':
      throw AppError.validation(
        `No more than ${MAX_GROUPS} groups can be created.`
      );
  }
}

export function renameGroup(
  repository: GroupRepository,
  groupId: string,
  name: string
): Group {
  const id = parseGroupId(groupId);
  const outcome = repository.rename(id, parseGroupName(name), nowMillis());
  switch (outcome.kind) {
    case 'renamed':
      return outcome.group;
    case 'not_found':
      throw groupNotFound();
    case 'name_taken':
      throw nameTakenError();
  }
}

export function deleteGroup(
  repository: GroupRepository,
  groupId: string
): void {
  if (!repository.delete(parseGroupId(groupId))) {
    throw groupNotFound();
  }
}
