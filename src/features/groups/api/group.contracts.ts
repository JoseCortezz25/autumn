/** Wire contracts mirroring `src-tauri/src/features/groups/dto.rs`. */

export interface GroupDto {
  id: string;
  name: string;
  position: number;
  createdAt: number;
  updatedAt: number;
}

export const MAX_GROUP_NAME_CHARS = 80;
