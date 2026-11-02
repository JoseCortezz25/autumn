//! Pure placement rules for the meeting popup, in physical pixels. The window
//! may be saved on a monitor that is no longer attached, so every position is
//! clamped into the visible work area before it is applied.

/// Gap from the work-area edge used by the default placement, in logical pixels.
pub const DEFAULT_EDGE_MARGIN_LOGICAL: f64 = 24.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Point {
    pub x: i32,
    pub y: i32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Size {
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Area {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

/// Top-right corner of `area`, inset by `margin` pixels.
pub fn default_position(size: Size, area: Area, margin: u32) -> Point {
    let x = i64::from(area.x) + i64::from(area.width) - i64::from(size.width) - i64::from(margin);
    let y = i64::from(area.y) + i64::from(margin);
    Point {
        x: clamp_axis(x, size.width, area.x, area.width),
        y: clamp_axis(y, size.height, area.y, area.height),
    }
}

/// Keeps the whole window inside `area`. A window larger than the area is
/// pinned to the area's top-left edge.
pub fn clamp_to_area(point: Point, size: Size, area: Area) -> Point {
    Point {
        x: clamp_axis(i64::from(point.x), size.width, area.x, area.width),
        y: clamp_axis(i64::from(point.y), size.height, area.y, area.height),
    }
}

/// Saved position when there is one, otherwise the default corner.
pub fn place(saved: Option<Point>, size: Size, area: Area, margin: u32) -> Point {
    match saved {
        Some(point) => clamp_to_area(point, size, area),
        None => default_position(size, area, margin),
    }
}

fn clamp_axis(value: i64, length: u32, start: i32, span: u32) -> i32 {
    let low = i64::from(start);
    let high = low + i64::from(span) - i64::from(length);
    let clamped = if high < low {
        low
    } else {
        value.clamp(low, high)
    };
    // `clamped` lies between `start` and `start + span`, both `i32` values.
    i32::try_from(clamped).unwrap_or(start)
}

/// Stored form: `"x,y"` in physical pixels (negative values allowed for monitors
/// placed left of or above the primary one).
pub fn encode(point: Point) -> String {
    format!("{},{}", point.x, point.y)
}

pub fn decode(raw: &str) -> Option<Point> {
    let (x, y) = raw.split_once(',')?;
    Some(Point {
        x: x.trim().parse().ok()?,
        y: y.trim().parse().ok()?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const AREA: Area = Area {
        x: 0,
        y: 25,
        width: 1440,
        height: 875,
    };
    const SIZE: Size = Size {
        width: 520,
        height: 112,
    };

    #[test]
    fn saved_position_inside_the_area_is_kept() {
        let point = Point { x: 300, y: 400 };
        assert_eq!(clamp_to_area(point, SIZE, AREA), point);
    }

    #[test]
    fn position_past_the_right_and_bottom_edges_is_pulled_back_inside() {
        let point = clamp_to_area(Point { x: 5000, y: 5000 }, SIZE, AREA);
        assert_eq!(
            point,
            Point {
                x: 1440 - 520,
                y: 25 + 875 - 112
            }
        );
    }

    #[test]
    fn position_off_the_left_and_top_edges_is_pinned_to_the_area() {
        let point = clamp_to_area(Point { x: -900, y: -10 }, SIZE, AREA);
        assert_eq!(point, Point { x: 0, y: 25 });
    }

    #[test]
    fn negative_origin_monitors_are_clamped_into_their_own_area() {
        let left_monitor = Area {
            x: -1920,
            y: 0,
            width: 1920,
            height: 1080,
        };
        let point = clamp_to_area(Point { x: -2500, y: 200 }, SIZE, left_monitor);
        assert_eq!(point, Point { x: -1920, y: 200 });
    }

    #[test]
    fn a_window_larger_than_its_area_is_pinned_to_the_top_left() {
        let tiny = Area {
            x: 10,
            y: 20,
            width: 100,
            height: 50,
        };
        assert_eq!(
            clamp_to_area(Point { x: 500, y: 500 }, SIZE, tiny),
            Point { x: 10, y: 20 }
        );
    }

    #[test]
    fn default_position_sits_in_the_top_right_corner_with_margin() {
        assert_eq!(
            default_position(SIZE, AREA, 48),
            Point {
                x: 1440 - 520 - 48,
                y: 25 + 48
            }
        );
    }

    #[test]
    fn place_uses_the_saved_point_or_the_default_corner() {
        assert_eq!(
            place(Some(Point { x: 10, y: 30 }), SIZE, AREA, 48),
            Point { x: 10, y: 30 }
        );
        assert_eq!(
            place(None, SIZE, AREA, 48),
            default_position(SIZE, AREA, 48)
        );
    }

    #[test]
    fn stored_position_round_trips_including_negative_coordinates() {
        for point in [
            Point { x: 0, y: 0 },
            Point { x: 1234, y: 567 },
            Point { x: -1920, y: -40 },
        ] {
            assert_eq!(decode(&encode(point)), Some(point));
        }
    }

    #[test]
    fn malformed_stored_positions_are_ignored() {
        for raw in ["", "12", "a,b", "1,2,3", "1;2", "1.5,2"] {
            assert_eq!(decode(raw), None, "{raw:?} must not decode");
        }
    }
}
