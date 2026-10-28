//! IPC contracts for groups (camelCase JSON).

use super::domain::Group;
use serde::{Deserialize, Serialize};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreateGroupRequest {
    pub name: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RenameGroupRequest {
    pub group_id: String,
    pub name: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DeleteGroupRequest {
    pub group_id: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ReorderGroupsRequest {
    pub group_ids: Vec<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GroupDto {
    pub id: String,
    pub name: String,
    pub position: i64,
    pub created_at: i64,
    pub updated_at: i64,
}

impl From<Group> for GroupDto {
    fn from(group: Group) -> Self {
        Self {
            id: group.id.as_str().to_owned(),
            name: group.name,
            position: group.position,
            created_at: group.created_at,
            updated_at: group.updated_at,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::features::groups::domain::GroupId;
    use serde_json::json;

    #[test]
    fn group_dto_uses_camel_case() {
        let dto = GroupDto::from(Group {
            id: GroupId::generate(),
            name: "Work".into(),
            position: 2,
            created_at: 1,
            updated_at: 3,
        });
        let value = serde_json::to_value(&dto).expect("serialize");
        assert_eq!(value["createdAt"], 1);
        assert_eq!(value["updatedAt"], 3);
        assert!(value.get("created_at").is_none());
    }

    #[test]
    fn requests_reject_unknown_and_snake_case_fields() {
        let ok: ReorderGroupsRequest =
            serde_json::from_value(json!({ "groupIds": ["a"] })).expect("parse");
        assert_eq!(ok.group_ids, vec!["a"]);
        assert!(
            serde_json::from_value::<RenameGroupRequest>(json!({ "group_id": "a", "name": "b" }))
                .is_err()
        );
    }
}
