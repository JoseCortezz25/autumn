//! Database domain: identities, column schema, and row property rules.

use crate::features::notes::domain::NoteId;
use crate::features::text_rules;
use crate::ipc::error::AppError;
use serde_json::{Map, Value};
use std::collections::{BTreeMap, HashSet};

pub const MAX_DATABASE_NAME_CHARS: usize = 80;
pub const MAX_COLUMN_NAME_CHARS: usize = 80;
pub const MAX_COLUMNS: usize = 50;
pub const MAX_SELECT_OPTIONS: usize = 50;
pub const MAX_SELECT_OPTION_CHARS: usize = 80;
pub const MAX_TEXT_PROPERTY_CHARS: usize = 1000;
pub const MAX_DATABASES_PER_HOST: usize = 20;
/// Rows a database created from a Markdown table can start with.
pub const MAX_TABLE_IMPORT_ROWS: usize = 1000;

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

/// Column types. Caller input is parsed against the closed set; a stored type
/// written by a newer build reads as `Unsupported` (read-only here) and its name
/// is written back unchanged, so an older build never fails on it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ColumnType {
    Text,
    Number,
    Select,
    Checkbox,
    Date,
    Url,
    Email,
    Phone,
    /// Computed from the row note's `created_at`; never stored.
    CreatedTime,
    /// Computed from the row note's `updated_at`; never stored.
    LastEditedTime,
    Unsupported(String),
}

/// Every type a caller may create, in display order (contract §10.2).
pub const COLUMN_TYPE_NAMES: [&str; 10] = [
    "text",
    "number",
    "select",
    "checkbox",
    "date",
    "url",
    "email",
    "phone",
    "created_time",
    "last_edited_time",
];

/// Types whose value is computed from the row note instead of stored (mirrored
/// by `notes-contract.json`; `ColumnType::is_computed` is the runtime rule).
#[cfg(test)]
pub const COMPUTED_COLUMN_TYPE_NAMES: [&str; 2] = ["created_time", "last_edited_time"];

impl ColumnType {
    fn known(raw: &str) -> Option<Self> {
        Some(match raw {
            "text" => Self::Text,
            "number" => Self::Number,
            "select" => Self::Select,
            "checkbox" => Self::Checkbox,
            "date" => Self::Date,
            "url" => Self::Url,
            "email" => Self::Email,
            "phone" => Self::Phone,
            "created_time" => Self::CreatedTime,
            "last_edited_time" => Self::LastEditedTime,
            _ => return None,
        })
    }

    /// Parses a caller-provided type: only the closed set is accepted.
    pub fn parse(raw: &str) -> Result<Self, AppError> {
        Self::known(raw).ok_or_else(|| {
            AppError::validation(format!(
                "The column type is not supported. Use one of: {}.",
                COLUMN_TYPE_NAMES.join(", ")
            ))
        })
    }

    /// Reads a stored type; an unknown name is kept as `Unsupported`.
    pub fn from_stored(raw: String) -> Self {
        Self::known(&raw).unwrap_or(Self::Unsupported(raw))
    }

    pub fn as_str(&self) -> &str {
        match self {
            Self::Text => "text",
            Self::Number => "number",
            Self::Select => "select",
            Self::Checkbox => "checkbox",
            Self::Date => "date",
            Self::Url => "url",
            Self::Email => "email",
            Self::Phone => "phone",
            Self::CreatedTime => "created_time",
            Self::LastEditedTime => "last_edited_time",
            Self::Unsupported(raw) => raw,
        }
    }

    /// True for types computed from the row note (no stored value).
    pub fn is_computed(&self) -> bool {
        matches!(self, Self::CreatedTime | Self::LastEditedTime)
    }

    /// True when row values of this type can be written and validated.
    pub fn is_writable(&self) -> bool {
        !self.is_computed() && !matches!(self, Self::Unsupported(_))
    }
}

/// Colors of select options, in display order (contract §10.2). `default` is the
/// neutral pill; the others share their names with the highlight palette.
pub const SELECT_OPTION_COLOR_NAMES: [&str; 10] = [
    "default", "gray", "orange", "yellow", "green", "teal", "blue", "purple", "pink", "red",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum OptionColor {
    #[default]
    Default,
    Gray,
    Orange,
    Yellow,
    Green,
    Teal,
    Blue,
    Purple,
    Pink,
    Red,
}

impl OptionColor {
    fn known(raw: &str) -> Option<Self> {
        Some(match raw {
            "default" => Self::Default,
            "gray" => Self::Gray,
            "orange" => Self::Orange,
            "yellow" => Self::Yellow,
            "green" => Self::Green,
            "teal" => Self::Teal,
            "blue" => Self::Blue,
            "purple" => Self::Purple,
            "pink" => Self::Pink,
            "red" => Self::Red,
            _ => return None,
        })
    }

    /// Parses a caller-provided color: only the closed set is accepted.
    pub fn parse(raw: &str) -> Result<Self, AppError> {
        Self::known(raw).ok_or_else(|| {
            AppError::validation(format!(
                "The option color is not supported. Use one of: {}.",
                SELECT_OPTION_COLOR_NAMES.join(", ")
            ))
        })
    }

    /// Reads a stored color; a name this build does not know reads as `default`.
    pub fn from_stored(raw: &str) -> Self {
        Self::known(raw).unwrap_or_default()
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Default => "default",
            Self::Gray => "gray",
            Self::Orange => "orange",
            Self::Yellow => "yellow",
            Self::Green => "green",
            Self::Teal => "teal",
            Self::Blue => "blue",
            Self::Purple => "purple",
            Self::Pink => "pink",
            Self::Red => "red",
        }
    }
}

/// One option of a select column. Row values refer to it by `name`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SelectOption {
    pub name: String,
    pub color: OptionColor,
}

/// A validated option as sent by a caller. `color: None` keeps the color the
/// option with the same name already has (`default` for a new option), so a
/// caller that only sends names never loses colors.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SelectOptionSpec {
    pub name: String,
    pub color: Option<OptionColor>,
}

/// One option name: trimmed, non-empty, bounded, control-free.
pub fn parse_select_option_name(raw: &str) -> Result<String, AppError> {
    let trimmed = raw.trim();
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
    Ok(trimmed.to_owned())
}

/// Select options: unique, non-empty, bounded. `colors` (optional) maps option
/// names to colors; every key must name one of the options.
pub fn parse_select_options(
    raw: &[String],
    colors: Option<&BTreeMap<String, String>>,
) -> Result<Vec<SelectOptionSpec>, AppError> {
    if raw.len() > MAX_SELECT_OPTIONS {
        return Err(AppError::validation(format!(
            "A select column cannot have more than {MAX_SELECT_OPTIONS} options."
        )));
    }
    let mut options: Vec<SelectOptionSpec> = Vec::with_capacity(raw.len());
    for option in raw {
        let name = parse_select_option_name(option)?;
        if options.iter().any(|existing| existing.name == name) {
            return Err(AppError::validation("Select options must be unique."));
        }
        options.push(SelectOptionSpec { name, color: None });
    }
    for (raw_name, raw_color) in colors.into_iter().flatten() {
        let color = OptionColor::parse(raw_color)?;
        let name = raw_name.trim();
        let option = options
            .iter_mut()
            .find(|option| option.name == name)
            .ok_or_else(|| {
                AppError::validation("An option color names an option that is not in the list.")
            })?;
        option.color = Some(color);
    }
    Ok(options)
}

/// Gives every spec its color: the one sent, else the color of the option with
/// the same name in `previous`, else `default`.
pub fn resolve_select_options(
    specs: Vec<SelectOptionSpec>,
    previous: &[SelectOption],
) -> Vec<SelectOption> {
    specs
        .into_iter()
        .map(|spec| {
            let color = spec.color.unwrap_or_else(|| {
                previous
                    .iter()
                    .find(|option| option.name == spec.name)
                    .map_or(OptionColor::Default, |option| option.color)
            });
            SelectOption {
                name: spec.name,
                color,
            }
        })
        .collect()
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Column {
    pub id: ColumnId,
    pub name: BoundedName,
    pub column_type: ColumnType,
    /// Only `select` columns carry options; empty for every other type.
    pub options: Vec<SelectOption>,
}

impl Column {
    pub fn has_option(&self, name: &str) -> bool {
        self.options.iter().any(|option| option.name == name)
    }
}

/// Validated column definition for a new database (id assigned on creation).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NewColumn {
    pub name: BoundedName,
    pub column_type: ColumnType,
    pub options: Vec<SelectOption>,
}

/// Parses a column type and its options. Only `select` carries options; any other
/// type with a non-empty option list is rejected, and non-select types get none.
pub fn parse_type_and_options(
    column_type: &str,
    options: Option<&[String]>,
    colors: Option<&BTreeMap<String, String>>,
) -> Result<(ColumnType, Vec<SelectOptionSpec>), AppError> {
    let column_type = ColumnType::parse(column_type)?;
    let has_colors = colors.is_some_and(|colors| !colors.is_empty());
    if has_colors && (column_type != ColumnType::Select || options.is_none()) {
        return Err(AppError::validation(
            "Option colors need the options of a select column.",
        ));
    }
    let options = match options {
        Some(raw) if column_type == ColumnType::Select => parse_select_options(raw, colors)?,
        Some(raw) if !raw.is_empty() => {
            return Err(AppError::validation(
                "Only select columns can have options.",
            ));
        }
        _ => Vec::new(),
    };
    Ok((column_type, options))
}

impl NewColumn {
    pub fn parse(
        name: &str,
        column_type: &str,
        options: Option<&[String]>,
        colors: Option<&BTreeMap<String, String>>,
    ) -> Result<Self, AppError> {
        let name = parse_column_name(name)?;
        let (column_type, options) = parse_type_and_options(column_type, options, colors)?;
        Ok(Self {
            name,
            column_type,
            options: resolve_select_options(options, &[]),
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

/// Rows one bulk row action (duplicate, delete) may name.
pub const MAX_ROWS_PER_ACTION: usize = 500;

/// Parses the row ids of a bulk row action: 1 to `MAX_ROWS_PER_ACTION` distinct
/// note ids, in the caller's order.
pub fn parse_row_ids(raw: &[String]) -> Result<Vec<NoteId>, AppError> {
    if raw.is_empty() {
        return Err(AppError::validation("Name at least one row."));
    }
    if raw.len() > MAX_ROWS_PER_ACTION {
        return Err(AppError::validation(format!(
            "A row action cannot name more than {MAX_ROWS_PER_ACTION} rows."
        )));
    }
    let mut seen = HashSet::with_capacity(raw.len());
    let mut ids = Vec::with_capacity(raw.len());
    for id in raw {
        let id = NoteId::parse(id)?;
        if !seen.insert(id.as_str().to_owned()) {
            return Err(AppError::validation("A row is named more than once."));
        }
        ids.push(id);
    }
    Ok(ids)
}

/// Validates the row count of a database created from a Markdown table.
pub fn validate_table_import_row_count(count: usize) -> Result<(), AppError> {
    if count > MAX_TABLE_IMPORT_ROWS {
        return Err(AppError::validation(format!(
            "A table cannot be turned into a database with more than {MAX_TABLE_IMPORT_ROWS} rows."
        )));
    }
    Ok(())
}

/// What a table view sorts rows by: a column, the row title, or its creation time.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SortKey {
    Title,
    CreatedAt,
    Column(ColumnId),
}

pub const SORT_KEY_TITLE: &str = "title";
pub const SORT_KEY_CREATED_AT: &str = "createdAt";
pub const SORT_DIRECTION_NAMES: [&str; 2] = ["ascending", "descending"];

impl SortKey {
    pub fn parse(raw: &str) -> Result<Self, AppError> {
        match raw {
            SORT_KEY_TITLE => Ok(Self::Title),
            SORT_KEY_CREATED_AT => Ok(Self::CreatedAt),
            other => ColumnId::parse(other)
                .map(Self::Column)
                .map_err(|_| AppError::validation("The sort key is not valid.")),
        }
    }

    pub fn as_str(&self) -> &str {
        match self {
            Self::Title => SORT_KEY_TITLE,
            Self::CreatedAt => SORT_KEY_CREATED_AT,
            Self::Column(id) => id.as_str(),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SortDirection {
    Ascending,
    Descending,
}

impl SortDirection {
    pub fn parse(raw: &str) -> Result<Self, AppError> {
        match raw {
            "ascending" => Ok(Self::Ascending),
            "descending" => Ok(Self::Descending),
            _ => Err(AppError::validation("The sort direction is not valid.")),
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Ascending => SORT_DIRECTION_NAMES[0],
            Self::Descending => SORT_DIRECTION_NAMES[1],
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ViewSort {
    pub key: SortKey,
    pub direction: SortDirection,
}

/// Narrowest a table column can be resized to (CSS pixels).
pub const MIN_COLUMN_WIDTH: i64 = 100;
/// Widest a table column can be resized to (CSS pixels).
pub const MAX_COLUMN_WIDTH: i64 = 1200;
/// At most one width per column, plus the title column.
pub const MAX_COLUMN_WIDTHS: usize = MAX_COLUMNS + 1;
pub const COLUMN_WIDTH_KEY_TITLE: &str = "title";

/// The column a width applies to: the row title or a property column.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ColumnWidthKey {
    Title,
    Column(ColumnId),
}

impl ColumnWidthKey {
    pub fn parse(raw: &str) -> Result<Self, AppError> {
        match raw {
            COLUMN_WIDTH_KEY_TITLE => Ok(Self::Title),
            other => ColumnId::parse(other)
                .map(Self::Column)
                .map_err(|_| AppError::validation("The column width key is not valid.")),
        }
    }

    pub fn as_str(&self) -> &str {
        match self {
            Self::Title => COLUMN_WIDTH_KEY_TITLE,
            Self::Column(id) => id.as_str(),
        }
    }
}

/// A resized column: its width in CSS pixels, within
/// `MIN_COLUMN_WIDTH..=MAX_COLUMN_WIDTH`. Columns without one use the
/// table's default width.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ColumnWidth {
    pub key: ColumnWidthKey,
    pub width: u32,
}

impl ColumnWidth {
    /// A width within bounds, or `None` (lenient readers drop it).
    pub fn bounded(key: ColumnWidthKey, width: i64) -> Option<Self> {
        if !(MIN_COLUMN_WIDTH..=MAX_COLUMN_WIDTH).contains(&width) {
            return None;
        }
        u32::try_from(width).ok().map(|width| Self { key, width })
    }
}

/// Presentation of the table, stored apart from the schema (`databases.view`,
/// guarded by `view_version`). Hiding or resizing a column never touches the
/// column or its values. With no sort, rows are listed in creation order.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct DatabaseView {
    pub hidden_column_ids: Vec<ColumnId>,
    pub sort: Option<ViewSort>,
    /// Columns resized by the user (title and property columns).
    pub column_widths: Vec<ColumnWidth>,
}

impl DatabaseView {
    /// Drops references to columns that are not in `columns` (deleted since).
    pub fn pruned(self, columns: &[Column]) -> Self {
        let exists = |id: &ColumnId| columns.iter().any(|column| column.id == *id);
        let sort = self.sort.filter(|sort| match &sort.key {
            SortKey::Column(id) => exists(id),
            SortKey::Title | SortKey::CreatedAt => true,
        });
        let hidden_column_ids = self.hidden_column_ids.into_iter().filter(exists).collect();
        let column_widths = self
            .column_widths
            .into_iter()
            .filter(|width| match &width.key {
                ColumnWidthKey::Column(id) => exists(id),
                ColumnWidthKey::Title => true,
            })
            .collect();
        Self {
            hidden_column_ids,
            sort,
            column_widths,
        }
    }

    /// The view with these column widths (replacing the previous ones).
    pub fn with_column_widths(self, column_widths: Vec<ColumnWidth>) -> Self {
        Self {
            column_widths,
            ..self
        }
    }

    /// Every column the view names must exist (checked inside the write transaction).
    pub fn validate_against(&self, columns: &[Column]) -> Result<(), AppError> {
        let exists = |id: &ColumnId| columns.iter().any(|column| column.id == *id);
        let sort_column = match self.sort.as_ref().map(|sort| &sort.key) {
            Some(SortKey::Column(id)) => Some(id),
            _ => None,
        };
        let width_columns = self
            .column_widths
            .iter()
            .filter_map(|width| match &width.key {
                ColumnWidthKey::Column(id) => Some(id),
                ColumnWidthKey::Title => None,
            });
        let refers_to_missing = self
            .hidden_column_ids
            .iter()
            .chain(sort_column)
            .chain(width_columns)
            .any(|id| !exists(id));
        if refers_to_missing {
            return Err(AppError::validation(
                "The view refers to a column that does not exist.",
            ));
        }
        Ok(())
    }
}

/// Parses a view sent by a caller: unique hidden column ids (at most one per
/// allowed column) and an optional sort. Existence is checked on write.
pub fn parse_view(
    hidden_column_ids: &[String],
    sort: Option<(&str, &str)>,
) -> Result<DatabaseView, AppError> {
    if hidden_column_ids.len() > MAX_COLUMNS {
        return Err(AppError::validation(format!(
            "A view cannot hide more than {MAX_COLUMNS} columns."
        )));
    }
    let mut hidden: Vec<ColumnId> = Vec::with_capacity(hidden_column_ids.len());
    for raw in hidden_column_ids {
        let id = ColumnId::parse(raw)?;
        if hidden.contains(&id) {
            return Err(AppError::validation(
                "A hidden column can be listed only once.",
            ));
        }
        hidden.push(id);
    }
    let sort = match sort {
        Some((key, direction)) => Some(ViewSort {
            key: SortKey::parse(key)?,
            direction: SortDirection::parse(direction)?,
        }),
        None => None,
    };
    Ok(DatabaseView {
        hidden_column_ids: hidden,
        sort,
        column_widths: Vec::new(),
    })
}

/// Parses the column widths sent by a caller: at most one per column (and
/// the title), each a whole number of pixels within
/// `MIN_COLUMN_WIDTH..=MAX_COLUMN_WIDTH`. Existence is checked on write.
pub fn parse_column_widths(raw: &[(&str, i64)]) -> Result<Vec<ColumnWidth>, AppError> {
    if raw.len() > MAX_COLUMN_WIDTHS {
        return Err(AppError::validation(format!(
            "A view cannot set more than {MAX_COLUMN_WIDTHS} column widths."
        )));
    }
    let mut widths: Vec<ColumnWidth> = Vec::with_capacity(raw.len());
    for (key, width) in raw {
        let key = ColumnWidthKey::parse(key)?;
        if widths.iter().any(|existing| existing.key == key) {
            return Err(AppError::validation(
                "A column width can be listed only once.",
            ));
        }
        let width = ColumnWidth::bounded(key, *width).ok_or_else(|| {
            AppError::validation(format!(
                "A column width must be between {MIN_COLUMN_WIDTH} and {MAX_COLUMN_WIDTH} pixels."
            ))
        })?;
        widths.push(width);
    }
    Ok(widths)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Database {
    pub id: DatabaseId,
    pub host_note_id: NoteId,
    pub name: BoundedName,
    pub columns: Vec<Column>,
    /// Bumped by every schema change; clients pass it back as an optimistic guard.
    pub schema_version: i64,
    /// Table view, already pruned of columns that no longer exist.
    pub view: DatabaseView,
    /// Bumped by every view change; independent of `schema_version`.
    pub view_version: i64,
    pub created_at: i64,
    pub updated_at: i64,
}

impl Database {
    pub fn column(&self, id: &str) -> Option<&Column> {
        self.columns.iter().find(|column| column.id.as_str() == id)
    }
}

/// One schema mutation. Column identity is the stable id, and no change ever
/// deletes stored row values (`notes.properties`). Only `RenameSelectOption`
/// rewrites them: rows holding the old name get the new one, in the same
/// transaction as the schema change.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SchemaChange {
    RenameDatabase(BoundedName),
    /// Inserts at `position` (0 = first), or appends when `None`.
    AddColumn {
        id: ColumnId,
        column: NewColumn,
        position: Option<usize>,
    },
    RenameColumn {
        column_id: ColumnId,
        name: BoundedName,
    },
    /// Any type to any type. Never refused because of existing values.
    ChangeColumnType {
        column_id: ColumnId,
        column_type: ColumnType,
        options: Vec<SelectOptionSpec>,
    },
    /// Replaces the option list of a select column. An option sent without a
    /// color keeps the color of the current option with the same name.
    ReplaceSelectOptions {
        column_id: ColumnId,
        options: Vec<SelectOptionSpec>,
    },
    /// Renames one option of a select column, keeping its color and position.
    RenameSelectOption {
        column_id: ColumnId,
        from: String,
        to: String,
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
        SchemaChange::AddColumn {
            id,
            column,
            position,
        } => {
            validate_column_count(database.columns.len() + 1)?;
            let index = position.unwrap_or(database.columns.len());
            if index > database.columns.len() {
                return Err(AppError::validation("The column position is out of range."));
            }
            database.columns.insert(
                index,
                Column {
                    id,
                    name: column.name,
                    column_type: column.column_type,
                    options: column.options,
                },
            );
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
            column.options = resolve_select_options(options, &column.options);
            column.column_type = column_type;
        }
        SchemaChange::ReplaceSelectOptions { column_id, options } => {
            let column = select_column_mut(database, &column_id)?;
            column.options = resolve_select_options(options, &column.options);
        }
        SchemaChange::RenameSelectOption {
            column_id,
            from,
            to,
        } => {
            let column = select_column_mut(database, &column_id)?;
            if from != to && column.has_option(&to) {
                return Err(AppError::validation("Select options must be unique."));
            }
            let option = column
                .options
                .iter_mut()
                .find(|option| option.name == from)
                .ok_or_else(|| AppError::not_found("The select option does not exist."))?;
            option.name = to;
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

fn select_column_mut<'a>(
    database: &'a mut Database,
    column_id: &ColumnId,
) -> Result<&'a mut Column, AppError> {
    let column = column_mut(database, column_id)?;
    if column.column_type != ColumnType::Select {
        return Err(AppError::validation(
            "Only select columns can have options.",
        ));
    }
    Ok(column)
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
/// Keys that are not columns of the database are ignored, and so are computed and
/// unsupported columns (a value left there by a type change is never shown).
pub fn invalid_column_ids(database: &Database, properties: &Map<String, Value>) -> Vec<String> {
    database
        .columns
        .iter()
        .filter(|column| column.column_type.is_writable())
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
    let bounded_text = || -> Result<&str, AppError> {
        let text = value.as_str().ok_or_else(invalid)?;
        if text.chars().count() > MAX_TEXT_PROPERTY_CHARS {
            return Err(AppError::validation(format!(
                "A {} value cannot exceed {MAX_TEXT_PROPERTY_CHARS} characters.",
                column.column_type.as_str()
            )));
        }
        Ok(text)
    };
    match &column.column_type {
        ColumnType::Text => {
            bounded_text()?;
            Ok(value.clone())
        }
        ColumnType::Url => {
            if is_url_value(bounded_text()?) {
                Ok(value.clone())
            } else {
                Err(AppError::validation(
                    "A URL value must be an absolute http or https URL.",
                ))
            }
        }
        ColumnType::Email => {
            if is_email_value(bounded_text()?) {
                Ok(value.clone())
            } else {
                Err(AppError::validation(
                    "An email value must look like name@example.com.",
                ))
            }
        }
        ColumnType::Phone => {
            if is_phone_value(bounded_text()?) {
                Ok(value.clone())
            } else {
                Err(AppError::validation(
                    "A phone value can only hold digits, spaces and + - ( ) . characters.",
                ))
            }
        }
        ColumnType::CreatedTime | ColumnType::LastEditedTime => Err(AppError::validation(
            "This column is computed from the row and cannot be written.",
        )),
        ColumnType::Unsupported(_) => Err(AppError::validation(
            "This column type is not supported by this version of autumn.",
        )),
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
            if column.has_option(option) {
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

/// White space or control characters (`char::is_whitespace` / `char::is_control`).
fn has_space_or_control(raw: &str) -> bool {
    raw.chars().any(|c| c.is_whitespace() || c.is_control())
}

/// Lenient absolute URL: `http://` or `https://` (any case), a non-empty host
/// part, and no white space or control characters (contract §10.3).
pub fn is_url_value(raw: &str) -> bool {
    if has_space_or_control(raw) {
        return false;
    }
    let Some((scheme, rest)) = raw.split_once("://") else {
        return false;
    };
    let is_web_scheme = scheme.eq_ignore_ascii_case("http") || scheme.eq_ignore_ascii_case("https");
    let authority = rest.split(['/', '?', '#']).next().unwrap_or_default();
    is_web_scheme && !authority.is_empty()
}

/// Lenient `local@domain.tld`: one `@`, a non-empty local part, and a domain of
/// at least two non-empty dot-separated labels; no white space or control characters.
pub fn is_email_value(raw: &str) -> bool {
    if has_space_or_control(raw) {
        return false;
    }
    let Some((local, domain)) = raw.split_once('@') else {
        return false;
    };
    !local.is_empty()
        && !domain.contains('@')
        && domain.contains('.')
        && domain.split('.').all(|label| !label.is_empty())
}

/// Digits plus `+ - ( ) .` and spaces, with at least one digit.
pub fn is_phone_value(raw: &str) -> bool {
    raw.chars().any(|c| c.is_ascii_digit())
        && raw
            .chars()
            .all(|c| c.is_ascii_digit() || matches!(c, '+' | '-' | '(' | ')' | '.' | ' '))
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
            options: options
                .iter()
                .map(|option| SelectOption {
                    name: (*option).to_owned(),
                    color: OptionColor::Default,
                })
                .collect(),
        }
    }

    fn names(options: &[SelectOptionSpec]) -> Vec<&str> {
        options.iter().map(|option| option.name.as_str()).collect()
    }

    fn database_with(columns: Vec<Column>) -> Database {
        Database {
            id: DatabaseId::generate(),
            host_note_id: NoteId::generate(),
            name: BoundedName::from_stored("Db".into()),
            columns,
            schema_version: 1,
            view: DatabaseView::default(),
            view_version: 1,
            created_at: 0,
            updated_at: 0,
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
            ("url", ColumnType::Url),
            ("email", ColumnType::Email),
            ("phone", ColumnType::Phone),
            ("created_time", ColumnType::CreatedTime),
            ("last_edited_time", ColumnType::LastEditedTime),
        ] {
            assert_eq!(ColumnType::parse(raw).expect("known"), expected);
            assert_eq!(expected.as_str(), raw);
            assert!(COLUMN_TYPE_NAMES.contains(&raw));
        }
        assert!(ColumnType::parse("formula").is_err());
        assert!(ColumnType::parse("Text").is_err());
    }

    #[test]
    fn unknown_stored_types_are_kept_as_unsupported_and_read_only() {
        let stored = ColumnType::from_stored("relation".into());
        assert_eq!(stored, ColumnType::Unsupported("relation".into()));
        assert_eq!(stored.as_str(), "relation");
        assert!(!stored.is_writable());
        assert_eq!(
            ColumnType::from_stored("url".into()),
            ColumnType::Url,
            "known names read as their type"
        );
        // A caller can never create an unsupported column.
        assert!(ColumnType::parse("relation").is_err());
        let col = column(ColumnType::Unsupported("relation".into()), &[]);
        assert!(validate_property_value(&col, &json!("x")).is_err());
    }

    #[test]
    fn url_values_are_absolute_http_or_https() {
        for valid in [
            "https://example.com",
            "http://example.com/path?q=1#top",
            "HTTPS://Example.com",
            "https://localhost:8080",
        ] {
            assert!(is_url_value(valid), "{valid}");
        }
        for invalid in [
            "example.com",
            "ftp://example.com",
            "https://",
            "https:///path",
            "https://exa mple.com",
            "mailto:me@example.com",
            "",
        ] {
            assert!(!is_url_value(invalid), "{invalid}");
        }
        let col = column(ColumnType::Url, &[]);
        assert!(validate_property_value(&col, &json!("https://a.io")).is_ok());
        assert!(validate_property_value(&col, &json!("a.io")).is_err());
        assert!(validate_property_value(&col, &json!(1)).is_err());
        let long = format!("https://a.io/{}", "x".repeat(1000));
        assert!(validate_property_value(&col, &json!(long)).is_err());
    }

    #[test]
    fn email_values_are_simple_local_at_domain_tld() {
        for valid in ["a@b.co", "first.last+tag@mail.example.org"] {
            assert!(is_email_value(valid), "{valid}");
        }
        for invalid in [
            "a@b", "@b.co", "a@.co", "a@b.", "a@b..co", "a@@b.co", "a@b@c.co", "a b@c.co", "",
        ] {
            assert!(!is_email_value(invalid), "{invalid}");
        }
        let col = column(ColumnType::Email, &[]);
        assert!(validate_property_value(&col, &json!("me@x.io")).is_ok());
        assert!(validate_property_value(&col, &json!("me")).is_err());
    }

    #[test]
    fn phone_values_are_digits_and_separators_with_a_digit() {
        for valid in ["+1 (555) 010-0000", "555.0100", "7"] {
            assert!(is_phone_value(valid), "{valid}");
        }
        for invalid in ["", "+-()", "555-CALL", "555\t0100"] {
            assert!(!is_phone_value(invalid), "{invalid}");
        }
        let col = column(ColumnType::Phone, &[]);
        assert!(validate_property_value(&col, &json!("+44 20 7946 0000")).is_ok());
        assert!(validate_property_value(&col, &json!("call me")).is_err());
    }

    #[test]
    fn computed_columns_reject_writes_and_ignore_leftover_values() {
        for computed in [ColumnType::CreatedTime, ColumnType::LastEditedTime] {
            assert!(computed.is_computed());
            assert!(!computed.is_writable());
            let col = column(computed, &[]);
            assert!(validate_property_value(&col, &json!("2024-01-01")).is_err());
        }
        let created = column(ColumnType::CreatedTime, &[]);
        let database = Database {
            id: DatabaseId::generate(),
            host_note_id: NoteId::generate(),
            name: BoundedName::from_stored("Db".into()),
            columns: vec![created.clone()],
            schema_version: 1,
            view: DatabaseView::default(),
            view_version: 1,
            created_at: 0,
            updated_at: 0,
        };
        let mut properties = Map::new();
        properties.insert(created.id.as_str().to_owned(), json!("left over"));
        assert!(invalid_column_ids(&database, &properties).is_empty());
    }

    #[test]
    fn add_column_inserts_at_a_position_within_bounds() {
        let mut database = Database {
            id: DatabaseId::generate(),
            host_note_id: NoteId::generate(),
            name: BoundedName::from_stored("Db".into()),
            columns: vec![column(ColumnType::Text, &[]), column(ColumnType::Text, &[])],
            schema_version: 1,
            view: DatabaseView::default(),
            view_version: 1,
            created_at: 0,
            updated_at: 0,
        };
        let new = |position| SchemaChange::AddColumn {
            id: ColumnId::generate(),
            column: NewColumn::parse("New", "url", None, None).expect("column"),
            position,
        };
        apply_schema_change(&mut database, new(Some(0))).expect("first");
        assert_eq!(database.columns[0].column_type, ColumnType::Url);
        apply_schema_change(&mut database, new(Some(3))).expect("last index");
        assert_eq!(database.columns[3].column_type, ColumnType::Url);
        assert!(apply_schema_change(&mut database, new(Some(9))).is_err());
        assert_eq!(database.columns.len(), 4);
    }

    #[test]
    fn views_are_parsed_strictly_and_pruned_against_the_schema() {
        let kept = column(ColumnType::Text, &[]);
        let gone = column(ColumnType::Number, &[]);
        let view = parse_view(
            &[kept.id.as_str().into(), gone.id.as_str().into()],
            Some((gone.id.as_str(), "descending")),
        )
        .expect("valid view");
        assert!(view.validate_against(std::slice::from_ref(&kept)).is_err());
        assert!(view.validate_against(&[kept.clone(), gone.clone()]).is_ok());
        let pruned = view.pruned(std::slice::from_ref(&kept));
        assert_eq!(pruned.hidden_column_ids, vec![kept.id.clone()]);
        assert_eq!(pruned.sort, None, "a sort on a deleted column is dropped");

        let by_title = parse_view(&[], Some(("title", "ascending"))).expect("title");
        assert_eq!(
            by_title.clone().pruned(&[]).sort.map(|sort| sort.key),
            Some(SortKey::Title)
        );
        assert!(parse_view(&[], Some(("createdAt", "descending"))).is_ok());
        assert!(parse_view(&[], Some(("updatedAt", "ascending"))).is_err());
        assert!(parse_view(&[], Some(("title", "up"))).is_err());
        assert!(parse_view(&["nope".into()], None).is_err());
        let id = kept.id.as_str().to_owned();
        assert!(parse_view(&[id.clone(), id], None).is_err());
        let too_many: Vec<String> = (0..=MAX_COLUMNS)
            .map(|_| ColumnId::generate().as_str().to_owned())
            .collect();
        assert!(parse_view(&too_many, None).is_err());
    }

    #[test]
    fn column_widths_are_parsed_strictly_pruned_and_validated() {
        let kept = column(ColumnType::Text, &[]);
        let gone = column(ColumnType::Number, &[]);
        let widths = parse_column_widths(&[
            ("title", 320),
            (kept.id.as_str(), MIN_COLUMN_WIDTH),
            (gone.id.as_str(), MAX_COLUMN_WIDTH),
        ])
        .expect("valid widths");
        assert_eq!(widths[0].key, ColumnWidthKey::Title);
        assert_eq!(widths[0].width, 320);
        let view = DatabaseView::default().with_column_widths(widths);
        assert!(view.validate_against(std::slice::from_ref(&kept)).is_err());
        assert!(view.validate_against(&[kept.clone(), gone.clone()]).is_ok());
        let pruned = view.pruned(std::slice::from_ref(&kept));
        let keys: Vec<&str> = pruned
            .column_widths
            .iter()
            .map(|width| width.key.as_str())
            .collect();
        assert_eq!(keys, vec!["title", kept.id.as_str()]);

        assert!(parse_column_widths(&[]).expect("empty").is_empty());
        assert!(parse_column_widths(&[("title", MIN_COLUMN_WIDTH - 1)]).is_err());
        assert!(parse_column_widths(&[("title", MAX_COLUMN_WIDTH + 1)]).is_err());
        assert!(parse_column_widths(&[("title", -200)]).is_err());
        assert!(parse_column_widths(&[("createdAt", 200)]).is_err());
        assert!(parse_column_widths(&[("nope", 200)]).is_err());
        assert!(parse_column_widths(&[("title", 200), ("title", 300)]).is_err());
        let ids: Vec<String> = (0..MAX_COLUMN_WIDTHS)
            .map(|_| ColumnId::generate().as_str().to_owned())
            .collect();
        let too_many: Vec<(&str, i64)> = std::iter::once(("title", 200))
            .chain(ids.iter().map(|id| (id.as_str(), 200)))
            .collect();
        assert!(parse_column_widths(&too_many).is_err());
        assert!(parse_column_widths(&too_many[1..]).is_ok());
    }

    #[test]
    fn select_options_are_unique_non_empty_and_bounded() {
        let ok = parse_select_options(&["Todo".into(), " Done ".into()], None).expect("valid");
        assert_eq!(names(&ok), vec!["Todo", "Done"]);
        assert!(ok.iter().all(|option| option.color.is_none()));
        assert!(parse_select_options(&["a".into(), " a ".into()], None).is_err());
        assert!(parse_select_options(&["  ".into()], None).is_err());
        assert!(parse_select_options(&["x".repeat(81)], None).is_err());
        let too_many: Vec<String> = (0..51).map(|index| format!("o{index}")).collect();
        assert!(parse_select_options(&too_many, None).is_err());
    }

    #[test]
    fn option_colors_are_a_closed_set_and_unknown_stored_colors_read_as_default() {
        for raw in SELECT_OPTION_COLOR_NAMES {
            assert_eq!(OptionColor::parse(raw).expect("known").as_str(), raw);
        }
        assert!(OptionColor::parse("brown").is_err());
        assert!(OptionColor::parse("Red").is_err());
        assert_eq!(OptionColor::from_stored("magenta"), OptionColor::Default);
        assert_eq!(OptionColor::from_stored("teal"), OptionColor::Teal);
    }

    #[test]
    fn option_colors_must_name_listed_options_and_known_colors() {
        let options = vec!["Todo".to_owned(), "Done".to_owned()];
        let colors = BTreeMap::from([(" Done ".to_owned(), "green".to_owned())]);
        let parsed = parse_select_options(&options, Some(&colors)).expect("valid");
        assert_eq!(parsed[0].color, None);
        assert_eq!(parsed[1].color, Some(OptionColor::Green));
        let stranger = BTreeMap::from([("Later".to_owned(), "red".to_owned())]);
        assert!(parse_select_options(&options, Some(&stranger)).is_err());
        let unknown = BTreeMap::from([("Todo".to_owned(), "brown".to_owned())]);
        assert!(parse_select_options(&options, Some(&unknown)).is_err());
    }

    #[test]
    fn options_without_a_color_keep_the_current_one_or_get_default() {
        let previous = vec![SelectOption {
            name: "Todo".into(),
            color: OptionColor::Red,
        }];
        let specs = vec![
            SelectOptionSpec {
                name: "Todo".into(),
                color: None,
            },
            SelectOptionSpec {
                name: "New".into(),
                color: None,
            },
            SelectOptionSpec {
                name: "Blue".into(),
                color: Some(OptionColor::Blue),
            },
        ];
        let resolved = resolve_select_options(specs, &previous);
        let colors: Vec<OptionColor> = resolved.iter().map(|option| option.color).collect();
        assert_eq!(
            colors,
            vec![OptionColor::Red, OptionColor::Default, OptionColor::Blue]
        );
    }

    #[test]
    fn replacing_options_by_name_keeps_colors_and_renaming_keeps_color_and_position() {
        let mut status = column(ColumnType::Select, &["Todo", "Done"]);
        status.options[1].color = OptionColor::Green;
        let status_id = status.id.clone();
        let mut database = database_with(vec![status, column(ColumnType::Text, &[])]);
        let text_id = database.columns[1].id.clone();
        let legacy = parse_select_options(&["Done".into(), "Todo".into()], None).expect("valid");
        apply_schema_change(
            &mut database,
            SchemaChange::ReplaceSelectOptions {
                column_id: status_id.clone(),
                options: legacy,
            },
        )
        .expect("replace");
        assert_eq!(database.columns[0].options[0].color, OptionColor::Green);
        assert_eq!(database.columns[0].options[1].color, OptionColor::Default);

        apply_schema_change(
            &mut database,
            SchemaChange::RenameSelectOption {
                column_id: status_id.clone(),
                from: "Done".into(),
                to: "Shipped".into(),
            },
        )
        .expect("rename");
        assert_eq!(
            database.columns[0].options[0],
            SelectOption {
                name: "Shipped".into(),
                color: OptionColor::Green,
            }
        );
        assert_eq!(database.schema_version, 3);

        let rename =
            |from: &str, to: &str, column_id: &ColumnId| SchemaChange::RenameSelectOption {
                column_id: column_id.clone(),
                from: from.into(),
                to: to.into(),
            };
        let mut copy = database.clone();
        let duplicate = apply_schema_change(&mut copy, rename("Shipped", "Todo", &status_id));
        assert_eq!(
            duplicate.expect_err("dup").code.as_str(),
            "validation_failed"
        );
        let mut copy = database.clone();
        let missing = apply_schema_change(&mut copy, rename("Nope", "Other", &status_id));
        assert_eq!(missing.expect_err("missing").code.as_str(), "not_found");
        let mut copy = database.clone();
        let not_select = apply_schema_change(&mut copy, rename("Todo", "Other", &text_id));
        assert_eq!(
            not_select.expect_err("not select").code.as_str(),
            "validation_failed"
        );
    }

    #[test]
    fn new_select_columns_take_the_option_colors_sent() {
        let options = vec!["Todo".to_owned(), "Done".to_owned()];
        let colors = BTreeMap::from([
            ("Todo".to_owned(), "gray".to_owned()),
            ("Done".to_owned(), "green".to_owned()),
        ]);
        let column =
            NewColumn::parse("Status", "select", Some(&options), Some(&colors)).expect("column");
        let stored: Vec<OptionColor> = column.options.iter().map(|o| o.color).collect();
        assert_eq!(stored, vec![OptionColor::Gray, OptionColor::Green]);
        let partial = BTreeMap::from([("Done".to_owned(), "red".to_owned())]);
        let column =
            NewColumn::parse("Status", "select", Some(&options), Some(&partial)).expect("column");
        assert_eq!(column.options[0].color, OptionColor::Default);
        assert_eq!(column.options[1].color, OptionColor::Red);
    }

    #[test]
    fn option_colors_are_refused_without_select_options() {
        let options = vec!["Todo".to_owned()];
        let colors = BTreeMap::from([("Todo".to_owned(), "red".to_owned())]);
        assert!(NewColumn::parse("Status", "text", Some(&options), Some(&colors)).is_err());
        assert!(NewColumn::parse("Status", "text", None, Some(&colors)).is_err());
        assert!(NewColumn::parse("Status", "select", None, Some(&colors)).is_err());
        let stranger = BTreeMap::from([("Later".to_owned(), "red".to_owned())]);
        assert!(NewColumn::parse("Status", "select", Some(&options), Some(&stranger)).is_err());
        let unknown = BTreeMap::from([("Todo".to_owned(), "brown".to_owned())]);
        assert!(NewColumn::parse("Status", "select", Some(&options), Some(&unknown)).is_err());
        let empty = BTreeMap::new();
        assert!(NewColumn::parse("Status", "text", None, Some(&empty)).is_ok());
    }

    #[test]
    fn options_are_only_allowed_on_select_columns() {
        let options = vec!["a".to_owned()];
        assert!(NewColumn::parse("Status", "select", Some(&options), None).is_ok());
        assert!(NewColumn::parse("Status", "text", Some(&options), None).is_err());
        assert!(NewColumn::parse("Status", "text", Some(&[]), None).is_ok());
        assert!(NewColumn::parse("Status", "text", None, None).is_ok());
        assert!(NewColumn::parse("", "text", None, None).is_err());
        assert!(NewColumn::parse("Status", "formula", None, None).is_err());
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
