//! Hot areas: where on a map the player spent their time, found as separate clumps of heat cells,
//! each with its own rates. Everything here comes from the player's own minimap and stays on
//! their PC.

use std::collections::HashMap;

use serde::Serialize;

use crate::session::{HEAT_SQUARE, HeatCell};

/// Under this share of the map's busiest cell, a cell is only passed through, and joins no area.
const PASSING_SHARE: f64 = 0.04;
/// Nor does a cell with less counted time than this, in seconds.
const PASSING_SECONDS: f64 = 5.0;
/// An area with less time than this shows no rates: the same 10 minutes every rate in Leafline
/// waits for.
pub const ENOUGH_SECONDS: f64 = 600.0;

/// One clump of heat on a map.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HotArea {
    /// The clump's box on the map, in game pixels.
    pub left: f32,
    pub top: f32,
    pub right: f32,
    pub bottom: f32,
    /// Its middle, weighted by time.
    pub x: f32,
    pub y: f32,
    pub seconds: f64,
    pub exp: i64,
    pub kills: u64,
    pub mesos: i64,
    pub percent: f64,
    /// Enough time here for its rates to mean something.
    pub enough: bool,
    /// Its cells, for drawing the heat.
    pub cells: Vec<HeatSpot>,
}

/// One square as drawn: where it is (as [`HeatCell`] places it, in squares of [`HEAT_SQUARE`]
/// game pixels) and how hot, from 0 to 1 of the map's busiest square.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HeatSpot {
    pub x: i16,
    pub y: i16,
    pub heat: f32,
}

/// A map's hot areas, busiest first. `cells` are one map's, already added up across sessions.
/// Cells that touch, corners included, are one area; an empty or passed-through cell between two
/// clumps keeps them apart.
pub fn hot_areas(cells: &[HeatCell]) -> Vec<HotArea> {
    let busiest = cells.iter().map(|c| c.seconds).fold(0.0, f64::max);
    if busiest <= 0.0 {
        return Vec::new();
    }
    let mut grid: HashMap<(i16, i16), usize> = HashMap::new();
    let mut order = Vec::new();
    for (i, cell) in cells.iter().enumerate() {
        if cell.seconds >= PASSING_SECONDS && cell.seconds >= busiest * PASSING_SHARE {
            grid.insert((cell.x, cell.y), i);
            order.push((cell.x, cell.y));
        }
    }
    let mut seen = std::collections::HashSet::new();
    let mut areas = Vec::new();
    for start in order {
        if !seen.insert(start) {
            continue;
        }
        let mut members = Vec::new();
        let mut stack = vec![start];
        while let Some(at) = stack.pop() {
            members.push(grid[&at]);
            let (x, y) = at;
            for (dx, dy) in [
                (-1, -1),
                (0, -1),
                (1, -1),
                (-1, 0),
                (1, 0),
                (-1, 1),
                (0, 1),
                (1, 1),
            ] {
                let next = (x.saturating_add(dx), y.saturating_add(dy));
                if grid.contains_key(&next) && seen.insert(next) {
                    stack.push(next);
                }
            }
        }
        areas.push(area(cells, &members, busiest));
    }
    areas.sort_by(|a, b| b.seconds.total_cmp(&a.seconds));
    areas
}

/// The whole map as one area: every cell, the ones only passed through as well, for drawing all
/// the heat and for comparing a clump with the map as a whole. `None` when there's no time.
pub fn whole_map(cells: &[HeatCell]) -> Option<HotArea> {
    let busiest = cells.iter().map(|c| c.seconds).fold(0.0, f64::max);
    let members: Vec<usize> = (0..cells.len()).filter(|&i| cells[i].seconds > 0.0).collect();
    (busiest > 0.0).then(|| area(cells, &members, busiest))
}

fn area(cells: &[HeatCell], members: &[usize], busiest: f64) -> HotArea {
    let side = f64::from(HEAT_SQUARE);
    let of = |i: usize| &cells[i];
    let seconds: f64 = members.iter().map(|&i| of(i).seconds).sum();
    let weighted = |at: fn(&HeatCell) -> i16| {
        (members
            .iter()
            .map(|&i| (f64::from(at(of(i))) + 0.5) * of(i).seconds)
            .sum::<f64>()
            / seconds
            * side) as f32
    };
    let min = |at: fn(&HeatCell) -> i16| {
        f32::from(members.iter().map(|&i| at(of(i))).min().unwrap_or(0)) * HEAT_SQUARE
    };
    let max = |at: fn(&HeatCell) -> i16| {
        (f32::from(members.iter().map(|&i| at(of(i))).max().unwrap_or(0)) + 1.0) * HEAT_SQUARE
    };
    HotArea {
        left: min(|c| c.x),
        top: min(|c| c.y),
        right: max(|c| c.x),
        bottom: max(|c| c.y),
        x: weighted(|c| c.x),
        y: weighted(|c| c.y),
        seconds,
        exp: members.iter().map(|&i| of(i).exp).sum(),
        kills: members.iter().map(|&i| of(i).kills).sum(),
        mesos: members.iter().map(|&i| of(i).mesos).sum(),
        percent: members.iter().map(|&i| of(i).percent).sum(),
        enough: seconds >= ENOUGH_SECONDS,
        cells: members
            .iter()
            .map(|&i| HeatSpot {
                x: of(i).x,
                y: of(i).y,
                heat: (of(i).seconds / busiest) as f32,
            })
            .collect(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cell(x: i16, y: i16, seconds: f64, exp: i64) -> HeatCell {
        HeatCell {
            map: "Test Road : Field".into(),
            x,
            y,
            seconds,
            exp,
            kills: 1,
            ..HeatCell::default()
        }
    }

    #[test]
    fn touching_cells_are_one_area_and_a_gap_splits_them() {
        let cells = [
            cell(2, 5, 400.0, 4000),
            cell(3, 5, 300.0, 3000),
            cell(4, 6, 100.0, 1000), // corner to corner with (3, 5)
            cell(6, 6, 200.0, 2500), // one empty column away
        ];
        let areas = hot_areas(&cells);
        assert_eq!(areas.len(), 2);
        assert_eq!(areas[0].seconds, 800.0);
        assert_eq!(areas[0].exp, 8000);
        assert!(areas[0].enough);
        assert_eq!(areas[1].seconds, 200.0);
        assert!(!areas[1].enough);
        assert!(areas[0].left < areas[1].left);
    }

    #[test]
    fn passing_through_does_not_join_two_areas() {
        let cells = [
            cell(2, 5, 900.0, 9000),
            cell(3, 5, 2.0, 0),
            cell(4, 5, 700.0, 7000),
        ];
        let areas = hot_areas(&cells);
        assert_eq!(areas.len(), 2);
        assert_eq!(areas.iter().map(|a| a.cells.len()).sum::<usize>(), 2);
    }

    #[test]
    fn the_box_and_middle_are_in_game_pixels() {
        let areas = hot_areas(&[cell(-1, 0, 100.0, 0), cell(0, 0, 100.0, 0)]);
        let a = &areas[0];
        assert_eq!((a.left, a.top, a.right, a.bottom), (-32.0, 0.0, 32.0, 32.0));
        assert!(a.x.abs() < 1e-6);
        assert_eq!(a.cells[0].heat, 1.0);
    }

    #[test]
    fn the_whole_map_holds_every_cell_passed_through_or_not() {
        let cells = [
            cell(2, 5, 900.0, 9000),
            cell(3, 5, 2.0, 10),
            cell(4, 5, 700.0, 7000),
        ];
        let whole = whole_map(&cells).unwrap();
        assert_eq!(whole.cells.len(), 3);
        assert_eq!(whole.seconds, 1602.0);
        assert_eq!(whole.exp, 16010);
        assert!(whole_map(&[]).is_none());
    }

    #[test]
    fn no_time_no_areas() {
        assert!(hot_areas(&[]).is_empty());
        assert!(hot_areas(&[cell(1, 1, 0.0, 0)]).is_empty());
    }
}
