//! Database domain: identities, column schema, and row property rules.

use crate::features::notes::domain::NoteId;
use crate::features::text_rules;
use crate::ipc::error::AppError;
use serde_json::{Map, Value};
use std::collections::HashSet;

pub const MAX_DATABASE_NAME_CHARS: usize = 80;
pub const MAX_COLUMN_NAME_CHARS: usize = 80;
pub const MAX_COLUMNS: usize = 50;
pub const MAX_SELECT_OPTIONS: usize = 50;
pub const MAX_SELECT_OPTION_CHARS: usize = 80;
pub const MAX_TEXT_PROPERTY_CHARS: usize = 1000;
pub const MAX_DATABASES_PER_HOST: usize = 20;

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct DatabaseId(String);

impl DatabaseId {
    pub fn parse(raw: &str) -> Result<Self, AppError> {
        text_rules::parse_uuid(raw)
            .map(Self)
            .ok_or_else(|| AppError::validation("The database id is not valid."))
    }

    pub fn generate() -> Self {
        Self(uuid::Uuid::new_v4().to_string())
    }

    pub fn from_stored(raw: String) -> Self {
        Self(raw)
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

/// Column identifier; key of the column's values in `notes.properties`.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct ColumnId(String);

impl ColumnId {
    pub fn generate() -> Self {
        Self(uuid::Uuid::new_v4().to_string())
    }

    pub fn parse(raw: &str) -> Result<Self, AppError> {
        text_rules::parse_uuid(raw)
            .map(Self)
            .ok_or_else(|| AppError::validation("The column id is not valid."))
    }

    pub fn from_stored(raw: String) -> Self {
        Self(raw)
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

/// Trimmed, bounded, control-free display name (database or column).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BoundedName(String);

impl BoundedName {
    pub fn parse(raw: &str, max_chars: usize, label: &str) -> Result<Self, AppError> {
        let trimmed = raw.trim();
        let length = trimmed.chars().count();
        if length == 0 {
            return Err(AppError::validation(format!(
                "The {label} cannot be empty."
            )));
        }
        if length > max_chars {
            return Err(AppError::validation(format!(
                "The {label} cannot exceed {max_chars} characters."
            )));
        }
        if text_rules::has_control_chars(trimmed) {
            return Err(AppError::validation(format!(
                "The {label} cannot contain control characters."
            )));
        }
        Ok(Self(trimmed.to_owned()))
    }

    pub fn from_stored(raw: String) -> Self {
        Self(raw)
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

pub fn parse_database_name(raw: &str) -> Result<BoundedName, AppError> {
    BoundedName::parse(raw, MAX_DATABASE_NAME_CHARS, "database name")
}

pub fn parse_column_name(raw: &str) -> Result<BoundedName, AppError> {
    BoundedName::parse(raw, MAX_COLUMN_NAME_CHARS, "column name")
}

/// Closed set of column types.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ColumnType {
    Text,
    Number,
    Select,
    Checkbox,
    Date,
}

impl ColumnType {
    pub fn parse(raw: &str) -> Result<Self, AppError> {
        match raw {
            "text" => Ok(Self::Text),
            "number" => Ok(Self::Number),
            "select" => Ok(Self::Select),
            "checkbox" => Ok(Self::Checkbox),
            "date" => Ok(Self::Date),
            _ => Err(AppError::validation("The column type is not supported.")),
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Text => "text",
            Self::Number => "number",
            Self::Select => "select",
            Self::Checkbox => "checkbox",
            Self::Date => "date",
        }
    }
}

/// Select options: unique, non-empty, bounded.
pub fn parse_select_options(raw: &[String]) -> Result<Vec<String>, AppError> {
    if raw.len() > MAX_SELECT_OPTIONS {
        return Err(AppError::validation(format!(
            "A select column cannot have more than {MAX_SELECT_OPTIONS} options."
        )));
    }
    let mut options: Vec<String> = Vec::with_capacity(raw.len());
    for option in raw {
        let trimmed = option.trim();
        if trimmed.is_empty() {
            return Err(AppError::validation("A select option cannot be empty."));
        }
        if trimmed.chars().count() > MAX_SELECT_OPTION_CHARS {
            return Err(AppError::validation(format!(
                "A select option cannot exceed {MAX_SELECT_OPTION_CHARS} characters."
            )));
        }
        if text_rules::has_control_chars(trimmed) {
            return Err(AppError::validation(
                "A select option cannot contain control characters.",
            ));
        }
        if options.iter().any(|existing| existing == trimmed) {
            return Err(AppError::validation("Select options must be unique."));
        }
        options.push(trimmed.to_owned());
    }
    Ok(options)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Column {
    pub id: ColumnId,
    pub name: BoundedName,
    pub column_type: ColumnType,
    /// Only `select` columns carry options; empty for every other type.
    pub options: Vec<String>,
}

/// Validated column definition for a new database (id assigned on creation).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NewColumn {
    pub name: BoundedName,
    pub column_type: ColumnType,
    pub options: Vec<String>,
}

/// Parses a column type and its options. Only `select` carries options; any other
/// type with a non-empty option list is rejected, and non-select types get none.
pub fn parse_type_and_options(
    column_type: &str,
    options: Option<&[String]>,
) -> Result<(ColumnType, Vec<String>), AppError> {
    let column_type = ColumnType::parse(column_type)?;
    let options = match (column_type, options) {
        (ColumnType::Select, Some(raw)) => parse_select_options(raw)?,
        (ColumnType::Select, None) => Vec::new(),
        (_, Some(raw)) if !raw.is_empty() => {
            return Err(AppError::validation(
                "Only select columns can have options.",
            ));
        }
        (_, _) => Vec::new(),
    };
    Ok((column_type, options))
}

impl NewColumn {
    pub fn parse(
        name: &str,
        column_type: &str,
        options: Option<&[String]>,
    ) -> Result<Self, AppError> {
        let name = parse_column_name(name)?;
        let (column_type, options) = parse_type_and_options(column_type, options)?;
        Ok(Self {
            name,
            column_type,
            options,
        })
    }
}

/// Validates the column list of a new database (count bound only; per-column rules above).
pub fn validate_column_count(count: usize) -> Result<(), AppError> {
    if count > MAX_COLUMNS {
        return Err(AppError::validation(format!(
            "A database cannot have more than {MAX_COLUMNS} columns."
        )));
    }
    Ok(())
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Database {
    pub id: DatabaseId,
    pub host_note_id: NoteId,
    pub name: BoundedName,
    pub columns: Vec<Column>,
    /// Bumped by every schema change; clients pass it back as an optimistic guard.
    pub schema_version: i64,
    pub created_at: i64,
    pub updated_at: i64,
}

impl Database {
    pub fn column(&self, id: &str) -> Option<&Column> {
        self.columns.iter().find(|column| column.id.as_str() == id)
    }
}

/// One schema mutation. Column identity is the stable id, and no change ever
/// rewrites or deletes stored row values (`notes.properties`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SchemaChange {
    RenameDatabase(BoundedName),
    AddColumn {
        id: ColumnId,
        column: NewColumn,
    },
    RenameColumn {
        column_id: ColumnId,
        name: BoundedName,
    },
    /// Any type to any type. Never refused because of existing values.
    ChangeColumnType {
        column_id: ColumnId,
        column_type: ColumnType,
        options: Vec<String>,
    },
    /// Replaces the option list of a select column.
    ReplaceSelectOptions {
        column_id: ColumnId,
        options: Vec<String>,
    },
    /// Removes the column from the schema only.
    DeleteColumn {
        column_id: ColumnId,
    },
    /// `column_ids` must be a permutation of the current column ids.
    ReorderColumns {
        column_ids: Vec<ColumnId>,
    },
}

/// Applies `change` to the in-memory database and bumps `schema_version`.
/// Errors leave `database` partially untouched, so callers must discard it on error.
pub fn apply_schema_change(database: &mut Database, change: SchemaChange) -> Result<(), AppError> {
    match change {
        SchemaChange::RenameDatabase(name) => database.name = name,
        SchemaChange::AddColumn { id, column } => {
            validate_column_count(database.columns.len() + 1)?;
            database.columns.push(Column {
                id,
                name: column.name,
                column_type: column.column_type,
                options: column.options,
            });
        }
        SchemaChange::RenameColumn { column_id, name } => {
            column_mut(database, &column_id)?.name = name;
        }
        SchemaChange::ChangeColumnType {
            column_id,
            column_type,
            options,
        } => {
            let column = column_mut(database, &column_id)?;
            column.column_type = column_type;
            column.options = options;
        }
        SchemaChange::ReplaceSelectOptions { column_id, options } => {
            let column = column_mut(database, &column_id)?;
            if column.column_type != ColumnType::Select {
                return Err(AppError::validation(
                    "Only select columns can have options.",
                ));
            }
            column.options = options;
        }
        SchemaChange::DeleteColumn { column_id } => {
            let index = column_index(database, &column_id)?;
            database.columns.remove(index);
        }
        SchemaChange::ReorderColumns { column_ids } => {
            database.columns = reorder_columns(&database.columns, &column_ids)?;
        }
    }
    database.schema_version += 1;
    Ok(())
}

fn column_index(database: &Database, column_id: &ColumnId) -> Result<usize, AppError> {
    database
        .columns
        .iter()
        .position(|column| column.id == *column_id)
        .ok_or_else(|| AppError::not_found("The column does not exist."))
}

fn column_mut<'a>(
    database: &'a mut Database,
    column_id: &ColumnId,
) -> Result<&'a mut Column, AppError> {
    let index = column_index(database, column_id)?;
    Ok(&mut database.columns[index])
}

fn reorder_columns(columns: &[Column], column_ids: &[ColumnId]) -> Result<Vec<Column>, AppError> {
    let not_a_permutation =
        || AppError::validation("The column order must list every column exactly once.");
    if column_ids.len() != columns.len() {
        return Err(not_a_permutation());
    }
    let mut seen: HashSet<&str> = HashSet::with_capacity(column_ids.len());
    let mut ordered = Vec::with_capacity(columns.len());
    for id in column_ids {
        if !seen.insert(id.as_str()) {
            return Err(not_a_permutation());
        }
        let column = columns
            .iter()
            .find(|column| column.id == *id)
            .ok_or_else(not_a_permutation)?;
        ordered.push(column.clone());
    }
    Ok(ordered)
}

/// True when a stored value fits the column's current type and options.
/// A value that does not fit is kept in storage but reported as "not matching".
pub fn value_matches_column(column: &Column, value: &Value) -> bool {
    validate_property_value(column, value).is_ok()
}

/// Ids of the columns whose stored value in `properties` does not match the schema.
/// Keys that are not columns of the database are ignored.
pub fn invalid_column_ids(database: &Database, properties: &Map<String, Value>) -> Vec<String> {
    database
        .columns
        .iter()
        .filter(|column| {
            properties
                .get(column.id.as_str())
                .is_some_and(|value| !value_matches_column(column, value))
        })
        .map(|column| column.id.as_str().to_owned())
        .collect()
}

/// Validates one property value against its column (contract §10.3).
/// Returns the value to store; `Value::Null` means "clear" and is handled by the caller.
pub fn validate_property_value(column: &Column, value: &Value) -> Result<Value, AppError> {
    let invalid = || {
        AppError::validation(format!(
            "The value does not match the column type {}.",
            column.column_type.as_str()
        ))
    };
    match column.column_type {
        ColumnType::Text => {
            let text = value.as_str().ok_or_else(invalid)?;
            if text.chars().count() > MAX_TEXT_PROPERTY_CHARS {
                return Err(AppError::validation(format!(
                    "A text value cannot exceed {MAX_TEXT_PROPERTY_CHARS} characters."
                )));
            }
            Ok(value.clone())
        }
        ColumnType::Number => {
            if !value.as_f64().is_some_and(f64::is_finite) {
                return Err(invalid());
            }
            Ok(value.clone())
        }
        ColumnType::Checkbox => {
            if value.as_bool().is_none() {
                return Err(invalid());
            }
            Ok(value.clone())
        }
        ColumnType::Select => {
            let option = value.as_str().ok_or_else(invalid)?;
            if column.options.iter().any(|known| known == option) {
                Ok(value.clone())
            } else {
                Err(AppError::validation(
                    "The value is not one of the column options.",
                ))
            }
        }
        ColumnType::Date => {
            let date = value.as_str().ok_or_else(invalid)?;
            if is_iso_date(date) {
                Ok(value.clone())
            } else {
                Err(AppError::validation("A date value must be YYYY-MM-DD."))
            }
        }
    }
}

/// `YYYY-MM-DD` with a real calendar date (leap years included).
pub fn is_iso_date(raw: &str) -> bool {
    let bytes = raw.as_bytes();
    if bytes.len() != 10 || bytes[4] != b'-' || bytes[7] != b'-' {
        return false;
    }
    let digits = |range: std::ops::Range<usize>| -> Option<u32> {
        let slice = &bytes[range];
        if slice.iter().all(u8::is_ascii_digit) {
            std::str::from_utf8(slice).ok()?.parse().ok()
        } else {
            None
        }
    };
    let (Some(year), Some(month), Some(day)) = (digits(0..4), digits(5..7), digits(8..10)) else {
        return false;
    };
    if !(1..=12).contains(&month) || day == 0 {
        return false;
    }
    let leap = (year % 4 == 0 && year % 100 != 0) || year % 400 == 0;
    let days_in_month = match month {
        2 if leap => 29,
        2 => 28,
        4 | 6 | 9 | 11 => 30,
        _ => 31,
    };
    day <= days_in_month
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn column(column_type: ColumnType, options: &[&str]) -> Column {
        Column {
            id: ColumnId::generate(),
            name: BoundedName::from_stored("Col".into()),
            column_type,
            options: options.iter().map(|option| (*option).to_owned()).collect(),
        }
    }

    #[test]
    fn database_and_column_names_are_bounded() {
        assert_eq!(
            parse_database_name("  Tasks ").expect("valid").as_str(),
            "Tasks"
        );
        assert!(parse_database_name("   ").is_err());
        assert!(parse_database_name(&"a".repeat(81)).is_err());
        assert!(parse_database_name(&"a".repeat(80)).is_ok());
        assert!(parse_column_name("bad\tname").is_err());
        assert!(parse_column_name(&"c".repeat(81)).is_err());
    }

    #[test]
    fn column_types_are_a_closed_set() {
        for (raw, expected) in [
            ("text", ColumnType::Text),
            ("number", ColumnType::Number),
            ("select", ColumnType::Select),
            ("checkbox", ColumnType::Checkbox),
            ("date", ColumnType::Date),
        ] {
            assert_eq!(ColumnType::parse(raw).expect("known"), expected);
            assert_eq!(expected.as_str(), raw);
        }
        assert!(ColumnType::parse("formula").is_err());
        assert!(ColumnType::parse("Text").is_err());
    }

    #[test]
    fn select_options_are_unique_non_empty_and_bounded() {
        let ok = parse_select_options(&["Todo".into(), " Done ".into()]).expect("valid");
        assert_eq!(ok, vec!["Todo", "Done"]);
        assert!(parse_select_options(&["a".into(), " a ".into()]).is_err());
        assert!(parse_select_options(&["  ".into()]).is_err());
        assert!(parse_select_options(&["x".repeat(81)]).is_err());
        let too_many: Vec<String> = (0..51).map(|index| format!("o{index}")).collect();
        assert!(parse_select_options(&too_many).is_err());
    }

    #[test]
    fn options_are_only_allowed_on_select_columns() {
        let options = vec!["a".to_owned()];
        assert!(NewColumn::parse("Status", "select", Some(&options)).is_ok());
        assert!(NewColumn::parse("Status", "text", Some(&options)).is_err());
        assert!(NewColumn::parse("Status", "text", Some(&[])).is_ok());
        assert!(NewColumn::parse("Status", "text", None).is_ok());
        assert!(NewColumn::parse("", "text", None).is_err());
        assert!(NewColumn::parse("Status", "formula", None).is_err());
    }

    #[test]
    fn column_count_is_capped() {
        assert!(validate_column_count(MAX_COLUMNS).is_ok());
        assert!(validate_column_count(MAX_COLUMNS + 1).is_err());
    }

    #[test]
    fn text_values_are_bounded_strings() {
        let col = column(ColumnType::Text, &[]);
        assert!(validate_property_value(&col, &json!("hi")).is_ok());
        assert!(validate_property_value(&col, &json!(3)).is_err());
        assert!(validate_property_value(&col, &json!("x".repeat(1000))).is_ok());
        assert!(validate_property_value(&col, &json!("x".repeat(1001))).is_err());
    }

    #[test]
    fn number_checkbox_and_date_values_are_typed() {
        let number = column(ColumnType::Number, &[]);
        assert!(validate_property_value(&number, &json!(1.5)).is_ok());
        assert!(validate_property_value(&number, &json!("1")).is_err());
        let checkbox = column(ColumnType::Checkbox, &[]);
        assert!(validate_property_value(&checkbox, &json!(true)).is_ok());
        assert!(validate_property_value(&checkbox, &json!(1)).is_err());
        let date = column(ColumnType::Date, &[]);
        assert!(validate_property_value(&date, &json!("2024-02-29")).is_ok());
        assert!(validate_property_value(&date, &json!("2023-02-29")).is_err());
        assert!(validate_property_value(&date, &json!("2024-13-01")).is_err());
        assert!(validate_property_value(&date, &json!("2024-1-01")).is_err());
        assert!(validate_property_value(&date, &json!("2024-01-00")).is_err());
    }

    #[test]
    fn select_values_must_be_listed_options() {
        let col = column(ColumnType::Select, &["Todo", "Done"]);
        assert!(validate_property_value(&col, &json!("Done")).is_ok());
        assert!(validate_property_value(&col, &json!("Other")).is_err());
        assert!(validate_property_value(&col, &json!(1)).is_err());
    }

    #[test]
    fn leap_years_follow_gregorian_rules() {
        assert!(is_iso_date("2000-02-29"));
        assert!(!is_iso_date("1900-02-29"));
        assert!(is_iso_date("2024-12-31"));
        assert!(!is_iso_date("2024-04-31"));
    }

    #[test]
    fn database_ids_must_be_uuids() {
        assert!(DatabaseId::parse("not-a-uuid").is_err());
        assert!(DatabaseId::parse(DatabaseId::generate().as_str()).is_ok());
    }
}
