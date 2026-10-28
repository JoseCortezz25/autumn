import { AppError } from '../../shared/app-error';
import { MAX_GROUP_NAME_CHARS } from '../../shared/contract';
import {
  countCharacters,
  hasControlCharacters,
  isWellFormedText,
  parseUuid,
  trimWhiteSpace
} from '../../shared/text-rules';

/** Canonical lowercase hyphenated UUID of a group. */
export type GroupId = string & { readonly brand: 'GroupId' };

/** Trimmed, bounded group name. */
export type GroupName = string & { readonly brand: 'GroupName' };

export interface Group {
  id: GroupId;
  name: string;
  position: number;
  createdAt: number;
  updatedAt: number;
}

export function parseGroupId(raw: string): GroupId {
  const id = parseUuid(raw);
  if (id === null) {
    throw AppError.validation('The group id is not valid.');
  }
  return id as GroupId;
}

export function parseGroupName(raw: string): GroupName {
  if (!isWellFormedText(raw)) {
    throw AppError.validation('The group name is not valid text.');
  }
  const trimmed = trimWhiteSpace(raw);
  const length = countCharacters(trimmed);
  if (length === 0) {
    throw AppError.validation('The group name cannot be empty.');
  }
  if (length > MAX_GROUP_NAME_CHARS) {
    throw AppError.validation(
      `The group name cannot exceed ${MAX_GROUP_NAME_CHARS} characters.`
    );
  }
  if (hasControlCharacters(trimmed)) {
    throw AppError.validation(
      'The group name cannot contain control characters.'
    );
  }
  return trimmed as GroupName;
}

/** Case-insensitive uniqueness key (Unicode lowercase, like Rust `to_lowercase`). */
export function groupNameUniquenessKey(name: string): string {
  return name.toLowerCase();
}
