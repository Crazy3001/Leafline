//! Hot areas: where on a map the player spent their time, found as separate clumps of heat cells,
//! each with its own rates. Everything here comes from the player's own minimap and stays on
//! their PC.

use serde::Serialize;

use crate::session::{HEAT_GRID, HeatCell};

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
    /// The clump's box on the minimap picture, as fractions of its width and height.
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

/// One cell as drawn: where it is and how hot, from 0 to 1 of the map's busiest cell.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HeatSpot {
    pub x: u8,
    pub y: u8,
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
    let side = usize::from(HEAT_GRID);
    let mut grid: Vec<Option<usize>> = vec![None; side * side];
    for (i, cell) in cells.iter().enumerate() {
        if cell.seconds >= PASSING_SECONDS && cell.seconds >= busiest * PASSING_SHARE {
            grid[usize::from(cell.y) * side + usize::from(cell.x)] = Some(i);
        }
    }
    let mut seen = vec![false; side * side];
    let mut areas = Vec::new();
    for start in 0..grid.len() {
        if seen[start] || grid[start].is_none() {
            continue;
        }
        let mut members = Vec::new();
        let mut stack = vec![start];
        seen[start] = true;
        while let Some(at) = stack.pop() {
            members.push(grid[at].expect("only filled cells are pushed"));
            let (x, y) = ((at % side) as i32, (at / side) as i32);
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
                let (nx, ny) = (x + dx, y + dy);
                if nx < 0 || ny < 0 || nx >= side as i32 || ny >= side as i32 {
                    continue;
                }
                let next = ny as usize * side + nx as usize;
                if !seen[next] && grid[next].is_some() {
                    seen[next] = true;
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
    let grid = f32::from(HEAT_GRID);
    let of = |i: usize| &cells[i];
    let seconds: f64 = members.iter().map(|&i| of(i).seconds).sum();
    let weighted = |at: fn(&HeatCell) -> u8| {
        (members
            .iter()
            .map(|&i| (f64::from(at(of(i))) + 0.5) * of(i).seconds)
            .sum::<f64>()
            / seconds) as f32
            / grid
    };
    let min = |at: fn(&HeatCell) -> u8| {
        f32::from(members.iter().map(|&i| at(of(i))).min().unwrap_or(0)) / grid
    };
    let max = |at: fn(&HeatCell) -> u8| {
        f32::from(members.iter().map(|&i| at(of(i))).max().unwrap_or(0) + 1) / grid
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

    fn cell(x: u8, y: u8, seconds: f64, exp: i64) -> HeatCell {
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
    fn the_box_and_middle_are_fractions_of_the_picture() {
        let areas = hot_areas(&[cell(0, 0, 100.0, 0), cell(1, 0, 100.0, 0)]);
        let a = &areas[0];
        assert_eq!(
            (a.left, a.top, a.right, a.bottom),
            (0.0, 0.0, 2.0 / 64.0, 1.0 / 64.0)
        );
        assert!((a.x - 1.0 / 64.0).abs() < 1e-6);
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
