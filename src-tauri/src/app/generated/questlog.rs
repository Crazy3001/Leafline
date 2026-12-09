//! Tauri commands for `leafline_core::service::quests`. Written by tools/gen-commands.py;
//! change the service function, then run the script again.
#![allow(unused_imports)]

use tauri::AppHandle;

use leafline_core::service;
use crate::app::host::AppHost;
use leafline_core::service::quests::*;
use leafline_core::service::host::{Host, emit};
use leafline_core::error::Result;
use leafline_core::mapdata::questlog::RegionTotal;
use leafline_core::clock::now as unix_now;
use leafline_core::mapdata::wholelog::{Hero, WholeLog, stamp};
use leafline_core::readers::hud::job_code;
use leafline_core::readers::questlog::DetailCounter;
use leafline_core::readers::text::squash;
use leafline_core::userdata::questlog::{HelperSeen, LogState, Mark, QuestLog};

#[tauri::command]
pub fn quest_log(app: AppHandle, name: Option<String>) -> Result<QuestLog> {
    service::quests::quest_log(&AppHost(app), name)
}

#[tauri::command]
pub fn forget_quest_log(app: AppHandle, name: String) -> Result<()> {
    service::quests::forget_quest_log(&AppHost(app), name)
}

#[tauri::command]
pub fn quest_region_totals(app: AppHandle) -> Vec<RegionTotal> {
    service::quests::quest_region_totals(&AppHost(app))
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn whole_quest_log(app: AppHandle, name: Option<String>, level: Option<u32>, helper: Vec<String>, map_name: Option<String>, map_street: Option<String>, map_twin: Option<u32>) -> Result<WholeLog> {
    service::quests::whole_quest_log(&AppHost(app), name, level, helper, map_name, map_street, map_twin)
}

#[tauri::command]
pub fn keep_quest_helper(app: AppHandle, name: String, quests: Vec<HelperQuest>) -> Result<()> {
    service::quests::keep_quest_helper(&AppHost(app), name, quests)
}

#[tauri::command]
pub fn keep_quest_complete(app: AppHandle, name: String, title: String, cut: bool) -> Result<()> {
    service::quests::keep_quest_complete(&AppHost(app), name, title, cut)
}

#[tauri::command]
pub fn set_quest_mark(app: AppHandle, name: String, quest_id: Option<u32>, title: String, mark: Option<Mark>) -> Result<()> {
    service::quests::set_quest_mark(&AppHost(app), name, quest_id, title, mark)
}

#[tauri::command]
pub fn set_quest_follow(app: AppHandle, name: String, quest_id: Option<u32>, title: String, follow: bool) -> Result<()> {
    service::quests::set_quest_follow(&AppHost(app), name, quest_id, title, follow)
}
