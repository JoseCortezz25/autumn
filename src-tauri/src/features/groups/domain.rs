//! Group domain: identity, name rules, and entity.

use crate::features::text_rules;
use crate::ipc::error::AppError;

pub const MAX_GROUP_NAME_CHARS: usize = 80;
pub const MAX_GROUPS: usize = 500;

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct GroupId(String);

impl GroupId {
    pub fn parse(raw: &str) -> Result<Self, AppError> {
        text_rules::parse_uuid(raw)
            .map(Self)
            .ok_or_else(|| AppError::validation("The group id is not valid."))
    }

    pub fn generate() -> Self {
        Self(uuid::Uuid::new_v4().to_string())
    }

    /// Rebuilds an id read from storage (already validated on write).
    pub fn from_stored(raw: String) -> Self {
        Self(raw)
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GroupName(String);

impl GroupName {
    pub fn parse(raw: &str) -> Result<Self, AppError> {
        let trimmed = raw.trim();
        let length = trimmed.chars().count();
        if length == 0 {
            return Err(AppError::validation("The group name cannot be empty."));
        }
        if length > MAX_GROUP_NAME_CHARS {
            return Err(AppError::validation(format!(
                "The group name cannot exceed {MAX_GROUP_NAME_CHARS} characters."
            )));
        }
        if text_rules::has_control_chars(trimmed) {
            return Err(AppError::validation(
                "The group name cannot contain control characters.",
            ));
        }
        Ok(Self(trimmed.to_owned()))
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }

    /// Case-insensitive uniqueness key (Unicode-aware, unlike SQLite NOCASE).
    pub fn uniqueness_key(&self) -> String {
        self.0.to_lowercase()
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Group {
    pub id: GroupId,
    pub name: String,
    pub position: i64,
    pub created_at: i64,
    pub updated_at: i64,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn group_name_is_trimmed_and_bounded() {
        assert_eq!(GroupName::parse("  Work ").expect("valid").as_str(), "Work");
        assert!(GroupName::parse("   ").is_err());
        assert!(GroupName::parse(&"x".repeat(81)).is_err());
        assert!(GroupName::parse(&"é".repeat(80)).is_ok());
        assert!(GroupName::parse("a\nb").is_err());
    }

    #[test]
    fn group_id_requires_uuid() {
        assert!(GroupId::parse("not-a-uuid").is_err());
        let id = GroupId::generate();
        assert_eq!(GroupId::parse(id.as_str()).expect("valid"), id);
    }

    #[test]
    fn uniqueness_key_is_unicode_case_insensitive() {
        let a = GroupName::parse("ÉCOLE").expect("valid");
        let b = GroupName::parse("école").expect("valid");
        assert_eq!(a.uniqueness_key(), b.uniqueness_key());
    }
}
