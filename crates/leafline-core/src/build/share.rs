//! Moving a plan between players as a line of text or a link. Only the player moves it, by
//! clipboard or by sending the link themselves; a link carries the code after the `#`, which the
//! browser never sends to a server. It holds only the plan: no character, no stats, nothing read
//! from the game, and no guide link, so a code from a stranger can't put a link in front of the
//! player.
//!
//! Codes are versioned: `LEAFLINE-BUILD-<n>:` and then base64url JSON. Version 2, the one made
//! now, is a compact array; version 1, a plain object, is still read.

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use serde::{Deserialize, Serialize};

use super::plan::{MAX_LEVEL, Plan, SkillLevel, Stat, StatGoal};
use crate::error::{Error, Result};

const MARK: &str = "LEAFLINE-BUILD-";
/// The version codes are made in.
const VERSION: u32 = 2;

/// Longer than any real plan, so a wrong paste fails quickly.
const MAX_CODE: usize = 64 * 1024;
/// The most goals of each kind a pasted plan may bring.
const MAX_GOALS: usize = 300;
const MAX_NAME: usize = 80;
/// Above any skill's top level, so a skill Leafline doesn't know yet isn't cut short.
const MAX_SKILL_LEVEL: u32 = 100;
/// Above any stat a plan aims for.
const MAX_STAT: u32 = 999;
/// What an imported plan is called when its code brings no name.
const UNNAMED: &str = "Shared build";

/// Version 1: the name and the plan as the records keep it.
#[derive(Serialize, Deserialize)]
struct V1 {
    name: String,
    plan: Plan,
}

/// A stat goal in version 2: stat, target, from level, counts worn gear (0 or 1).
type V2Stat = (Stat, Option<u32>, Option<u32>, u8);
/// Version 2: name, job, plan to, skill goals as [skill, level], stat goals, gear goals.
type V2 = (String, u32, u32, Vec<(u32, u32)>, Vec<V2Stat>, Vec<u32>);

pub fn export(name: &str, plan: &Plan) -> Result<String> {
    let shared: V2 = (
        name.to_string(),
        plan.job,
        plan.plan_to,
        plan.skills.iter().map(|s| (s.skill_id, s.level)).collect(),
        plan.stats.iter().map(|s| (s.stat, s.target, s.from_level, u8::from(s.with_gear))).collect(),
        plan.gear.clone(),
    );
    let json = serde_json::to_vec(&shared).map_err(|err| Error::Invalid(err.to_string()))?;
    Ok(format!("{MARK}{VERSION}:{}", URL_SAFE_NO_PAD.encode(json)))
}

/// Reads a code, or a share link with one after its `#`. Skills or items Leafline doesn't know
/// are kept, and the plan reports them. Every number is brought within limits, and the name is
/// plain text on one line.
pub fn import(code: &str) -> Result<(String, Plan)> {
    let wrong = || Error::Invalid("That isn't a Leafline build code.".into());
    let code = code.trim();
    if code.len() > MAX_CODE {
        return Err(wrong());
    }
    // A link: the code is in its fragment, after the mark.
    let code = code.find(MARK).map_or(code, |at| &code[at..]);
    let rest = code.strip_prefix(MARK).ok_or_else(wrong)?;
    let (version, body) = rest.split_once(':').ok_or_else(wrong)?;
    let version: u32 = version.parse().map_err(|_| wrong())?;
    // A link's fragment may run on (`&…`); a code is only base64url.
    let body = body.split(|c: char| !(c.is_ascii_alphanumeric() || c == '-' || c == '_')).next().unwrap_or("");
    let json = |body: &str| URL_SAFE_NO_PAD.decode(body).map_err(|_| wrong());
    let (name, plan) = match version {
        1 => {
            let V1 { name, plan } = serde_json::from_slice(&json(body)?).map_err(|_| wrong())?;
            (name, plan)
        }
        2 => {
            let (name, job, plan_to, skills, stats, gear): V2 = serde_json::from_slice(&json(body)?).map_err(|_| wrong())?;
            let plan = Plan {
                job,
                skills: skills.into_iter().map(|(skill_id, level)| SkillLevel { skill_id, level }).collect(),
                stats: stats
                    .into_iter()
                    .map(|(stat, target, from_level, with_gear)| StatGoal { stat, target, from_level, with_gear: with_gear != 0 })
                    .collect(),
                gear,
                plan_to,
            };
            (name, plan)
        }
        n if n > VERSION => {
            return Err(Error::Invalid(
                "That build code was made by a newer Leafline. Update Leafline, then paste it again.".into(),
            ));
        }
        _ => return Err(wrong()),
    };
    Ok((clean_name(&name), within_limits(plan)))
}

fn within_limits(mut plan: Plan) -> Plan {
    plan.skills.truncate(MAX_GOALS);
    for goal in &mut plan.skills {
        goal.level = goal.level.clamp(1, MAX_SKILL_LEVEL);
    }
    plan.stats.truncate(MAX_GOALS);
    for goal in &mut plan.stats {
        goal.target = goal.target.map(|t| t.min(MAX_STAT));
        goal.from_level = goal.from_level.map(|l| l.clamp(1, MAX_LEVEL));
    }
    let mut seen = std::collections::HashSet::new();
    plan.gear.retain(|id| seen.insert(*id));
    plan.gear.truncate(MAX_GOALS);
    plan.plan_to = plan.plan_to.clamp(1, MAX_LEVEL);
    plan
}

/// One line of plain text: no control characters, spaces run together, at most `MAX_NAME`.
fn clean_name(name: &str) -> String {
    let words: Vec<&str> = name.split(|c: char| c.is_whitespace() || c.is_control()).filter(|w| !w.is_empty()).collect();
    let name: String = words.join(" ").chars().filter(|c| !c.is_control()).take(MAX_NAME).collect();
    let name = name.trim().to_string();
    if name.is_empty() { UNNAMED.to_string() } else { name }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn plan() -> Plan {
        Plan {
            job: 420,
            skills: vec![SkillLevel { skill_id: 999_999, level: 5 }, SkillLevel { skill_id: 4_001_334, level: 20 }],
            stats: vec![
                StatGoal { stat: Stat::Dex, target: Some(60), from_level: None, with_gear: true },
                StatGoal { stat: Stat::Luk, target: None, from_level: Some(11), with_gear: false },
            ],
            gear: vec![7, 1_472_000],
            plan_to: 90,
        }
    }

    fn v1(name: &str, plan: &Plan) -> String {
        let json = serde_json::to_vec(&V1 { name: name.into(), plan: plan.clone() }).unwrap();
        format!("{MARK}1:{}", URL_SAFE_NO_PAD.encode(json))
    }

    fn v2(json: &str) -> String {
        format!("{MARK}2:{}", URL_SAFE_NO_PAD.encode(json))
    }

    #[test]
    fn a_plan_survives_the_trip_with_unknown_skills_kept() {
        let code = export("Fern runner", &plan()).unwrap();
        assert!(code.starts_with("LEAFLINE-BUILD-2:"));
        assert_eq!(import(&format!("  {code}\n")).unwrap(), ("Fern runner".to_string(), plan()));
    }

    #[test]
    fn a_link_brings_its_code() {
        let code = export("Fern runner", &plan()).unwrap();
        let link = format!("https://example.invalid/Leafline/#build={code}");
        assert_eq!(import(&link).unwrap(), ("Fern runner".to_string(), plan()));
        assert_eq!(import(&format!("{link}&more=1")).unwrap().1, plan());
    }

    #[test]
    fn version_one_codes_are_still_read() {
        assert_eq!(import(&v1("Old code", &plan())).unwrap(), ("Old code".to_string(), plan()));
    }

    #[test]
    fn a_newer_version_says_so() {
        let err = import(&format!("{MARK}3:{}", URL_SAFE_NO_PAD.encode("[]"))).unwrap_err().to_string();
        assert!(err.contains("newer Leafline"), "{err}");
        assert!(import(&format!("{MARK}0:abc")).unwrap_err().to_string().contains("isn't a Leafline build code"));
    }

    #[test]
    fn other_text_is_refused() {
        assert!(import("hello").is_err());
        assert!(import("").is_err());
        assert!(import("LEAFLINE-BUILD-").is_err());
        assert!(import("LEAFLINE-BUILD-x:abc").is_err());
        assert!(import("LEAFLINE-BUILD-1:not*base64").is_err());
        assert!(import("LEAFLINE-BUILD-1:aGVsbG8").is_err());
        assert!(import("LEAFLINE-BUILD-2:aGVsbG8").is_err());
        assert!(import(&v2(r#"{"name":"x"}"#)).is_err());
        assert!(import(&v2(r#"["x",420,70,[[1,-5]],[],[]]"#)).is_err());
        assert!(import(&v2(r#"["x",420,70,[],[["vit",null,null,0]],[]]"#)).is_err());
        assert!(import(&format!("{MARK}2:{}", "A".repeat(MAX_CODE))).is_err());
    }

    #[test]
    fn a_pasted_plan_stays_within_limits() {
        let huge = Plan {
            skills: vec![SkillLevel { skill_id: 1, level: 1 }; MAX_GOALS + 5],
            plan_to: 100_000,
            ..plan()
        };
        let (name, plan) = import(&export(&"x".repeat(500), &huge).unwrap()).unwrap();
        assert_eq!((plan.skills.len(), plan.plan_to, name.len()), (MAX_GOALS, MAX_LEVEL, MAX_NAME));
    }

    #[test]
    fn every_number_is_clamped() {
        let code = v2(r#"["x",420,0,[[1,0],[2,5000]],[["str",100000,0,7],["dex",null,9000,0]],[3,3,4]]"#);
        let (_, plan) = import(&code).unwrap();
        assert_eq!(plan.plan_to, 1);
        assert_eq!(plan.skills.iter().map(|s| s.level).collect::<Vec<_>>(), [1, MAX_SKILL_LEVEL]);
        assert_eq!(plan.stats[0], StatGoal { stat: Stat::Str, target: Some(MAX_STAT), from_level: Some(1), with_gear: true });
        assert_eq!(plan.stats[1].from_level, Some(MAX_LEVEL));
        assert_eq!(plan.gear, [3, 4]);
    }

    #[test]
    fn the_name_is_one_line_of_plain_text() {
        let code = v2(r#"["  <b>Fern</b>\n\u0007runner\t ",420,70,[],[],[]]"#);
        assert_eq!(import(&code).unwrap().0, "<b>Fern</b> runner");
        assert_eq!(import(&v2(r#"[" \n ",420,70,[],[],[]]"#)).unwrap().0, UNNAMED);
    }

    #[test]
    fn nothing_but_the_plan_goes_in_the_code() {
        let code = export("Fern runner", &plan()).unwrap();
        let json = String::from_utf8(URL_SAFE_NO_PAD.decode(code.split_once(':').unwrap().1).unwrap()).unwrap();
        assert_eq!(json, r#"["Fern runner",420,90,[[999999,5],[4001334,20]],[["dex",60,null,1],["luk",null,11,0]],[7,1472000]]"#);
    }
}
