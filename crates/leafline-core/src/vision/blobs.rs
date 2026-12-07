//! Connected blobs of pixels, for finding UI elements by shape.

/// One connected blob's bounding box and how many pixels it holds.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Blob {
    pub x: u32,
    pub y: u32,
    pub w: u32,
    pub h: u32,
    pub area: u32,
}

/// A yes-or-no picture.
#[derive(Debug, Clone)]
pub struct Bitmap {
    width: u32,
    height: u32,
    bits: Vec<bool>,
}

impl Bitmap {
    pub fn from_fn(width: u32, height: u32, on: impl Fn(u32, u32) -> bool) -> Self {
        let bits = (0..height).flat_map(|y| (0..width).map(move |x| (x, y))).map(|(x, y)| on(x, y)).collect();
        Self { width, height, bits }
    }

    pub fn get(&self, x: u32, y: u32) -> bool {
        x < self.width && y < self.height && self.bits[(y * self.width + x) as usize]
    }

    /// Fills gaps a pixel or two wide, such as those letters leave in a button: grown by a pixel in
    /// every direction, then shrunk by one, the picture's edge counting as off. Each step is done
    /// along rows, then along columns (a 3x3 square is both), which is the same picture much faster.
    pub fn closed(&self) -> Self {
        let (w, h) = (self.width as usize, self.height as usize);
        // Each pixel with its left and right neighbours: any (grow) or all (shrink); off outside.
        let along_rows = |from: &[bool], all: bool| -> Vec<bool> {
            let mut out = vec![false; from.len()];
            for y in 0..h {
                let row = &from[y * w..(y + 1) * w];
                let into = &mut out[y * w..(y + 1) * w];
                for x in 0..w {
                    let left = x > 0 && row[x - 1];
                    let right = x + 1 < w && row[x + 1];
                    into[x] = if all {
                        left && row[x] && right
                    } else {
                        left || row[x] || right
                    };
                }
            }
            out
        };
        let along_columns = |from: &[bool], all: bool| -> Vec<bool> {
            let mut out = vec![false; from.len()];
            for y in 0..h {
                for x in 0..w {
                    let i = y * w + x;
                    let up = y > 0 && from[i - w];
                    let down = y + 1 < h && from[i + w];
                    out[i] = if all {
                        up && from[i] && down
                    } else {
                        up || from[i] || down
                    };
                }
            }
            out
        };
        let grown = along_columns(&along_rows(&self.bits, false), false);
        let bits = along_columns(&along_rows(&grown, true), true);
        Self { width: self.width, height: self.height, bits }
    }

    /// The connected blobs, joined by edges and corners.
    pub fn blobs(&self) -> Vec<Blob> {
        struct Run {
            left: u32,
            right: u32,
            y: u32,
        }
        fn find(parents: &mut [usize], mut i: usize) -> usize {
            while parents[i] != i {
                parents[i] = parents[parents[i]];
                i = parents[i];
            }
            i
        }

        let mut runs: Vec<Run> = Vec::new();
        let mut parents: Vec<usize> = Vec::new();
        let mut previous = 0..0;
        for y in 0..self.height {
            let start = runs.len();
            let mut x = 0;
            while x < self.width {
                if !self.get(x, y) {
                    x += 1;
                    continue;
                }
                let left = x;
                while x < self.width && self.get(x, y) {
                    x += 1;
                }
                let id = runs.len();
                runs.push(Run { left, right: x, y });
                parents.push(id);
                for above in previous.clone() {
                    if runs[above].left <= x && left <= runs[above].right {
                        let (a, b) = (find(&mut parents, above), find(&mut parents, id));
                        parents[a] = b;
                    }
                }
            }
            previous = start..runs.len();
        }

        let mut blobs: std::collections::HashMap<usize, (u32, u32, u32, u32, u32)> = std::collections::HashMap::new();
        for (i, run) in runs.iter().enumerate() {
            let root = find(&mut parents, i);
            let blob = blobs.entry(root).or_insert((run.left, run.y, run.right, run.y + 1, 0));
            blob.0 = blob.0.min(run.left);
            blob.1 = blob.1.min(run.y);
            blob.2 = blob.2.max(run.right);
            blob.3 = blob.3.max(run.y + 1);
            blob.4 += run.right - run.left;
        }
        blobs.into_values().map(|(x0, y0, x1, y1, area)| Blob { x: x0, y: y0, w: x1 - x0, h: y1 - y0, area }).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn bitmap(rows: &[&str]) -> Bitmap {
        Bitmap::from_fn(rows[0].len() as u32, rows.len() as u32, |x, y| rows[y as usize].as_bytes()[x as usize] == b'#')
    }

    #[test]
    fn closing_by_rows_and_columns_matches_looking_at_all_nine_neighbours() {
        let (w, h) = (23u32, 17u32);
        let noisy = Bitmap::from_fn(w, h, |x, y| {
            let seed = (y * w + x).wrapping_add(7).wrapping_mul(2654435761);
            (seed >> 24) % 5 != 0
        });
        let any_around = |x: u32, y: u32, test: &dyn Fn(i64, i64) -> bool| {
            (-1..=1).any(|dy| (-1..=1).any(|dx| test(i64::from(x) + dx, i64::from(y) + dy)))
        };
        let on = |map: &Bitmap, x: i64, y: i64| {
            x >= 0 && y >= 0 && x < i64::from(map.width) && y < i64::from(map.height) && map.get(x as u32, y as u32)
        };
        let grown = Bitmap::from_fn(w, h, |x, y| any_around(x, y, &|nx, ny| on(&noisy, nx, ny)));
        let slow = Bitmap::from_fn(w, h, |x, y| !any_around(x, y, &|nx, ny| !on(&grown, nx, ny)));
        assert_eq!(noisy.closed().bits, slow.bits);
    }

    #[test]
    fn finds_blobs_joined_at_corners() {
        let mut blobs = bitmap(&["##...#", ".#...#", "..#...", "......", "###..."]).blobs();
        blobs.sort_by_key(|b| (b.y, b.x));
        assert_eq!(
            blobs,
            vec![
                Blob { x: 0, y: 0, w: 3, h: 3, area: 4 },
                Blob { x: 5, y: 0, w: 1, h: 2, area: 2 },
                Blob { x: 0, y: 4, w: 3, h: 1, area: 3 },
            ]
        );
    }

    #[test]
    fn a_u_shape_is_one_blob() {
        assert_eq!(bitmap(&["#.#", "#.#", "###"]).blobs().len(), 1);
    }

    #[test]
    fn closing_fills_a_small_gap() {
        let closed = bitmap(&[".......", ".##.##.", ".##.##.", "......."]).closed();
        assert!(closed.get(3, 1));
        assert_eq!(closed.blobs().len(), 1);
        assert!(!closed.get(0, 0));
    }
}
