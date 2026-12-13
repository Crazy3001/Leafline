# Leafline

**A free, read-only companion for MapleStory Classic World that tells you what to do next.** It sits beside the game, follows your quests and gives directions one step at a time, checks items, keeps your build plan on track, and measures your EXP and meso rates, all from what the game already shows on screen.

[**Download the latest release**](https://github.com/Crazy3001/Leafline/releases/latest) · Windows 10 and 11 · [FAQ](#faq) · [Known limitations](#known-limitations) · [Changelog](CHANGELOG.md) · [Code signing policy](#code-signing-policy)

> [!WARNING]
> **Leafline is unofficial, and you use it at your own risk.** Nexon says it has zero tolerance for third-party tools and bans for them permanently, and it has never said whether a read-only overlay counts. [More on the risk](#is-it-allowed-can-i-get-banned)

> [!NOTE]
> **Leafline is a work in progress.** This is an early version: some readings still slip, and plenty is still to come. It will keep growing and getting better with the community's help, so every bug report, misread picture and idea makes a difference. [How to help](#how-to-help)

<!-- Screenshots: Leafline-only pictures live in .github/screenshots. Pictures that show the game
     are GitHub attachments, never files in the repo. -->

![Leafline's overlay beside the game: the Quests tab with each step's directions, and a pinned Route showing the next portal to take](https://github.com/user-attachments/assets/c67687d5-de72-4b6e-bbae-68838a2d9dd5)

## What it does

### Training
- **EXP and meso rates as you play:** EXP gained, EXP/hour from your second kill, kills per hour, time to level with a likely range, mesos/hour (after potions, counted from your quick slots once you set their cost), the loot you pick up with what it's worth, solo and party apart, overall, per map and over the last five minutes, with a trend graph.
- **Readings are checked, not trusted:** EXP points and percent have to agree, a level-up has to show twice, and big meso jumps need several readings. Time in town, deaths, quest rewards and shop trades are kept out of the rates.
- **Sessions save themselves** as you go, with a line for each map, level, party size and job, and carry on after a crash or restart. The **training log** compares sessions and maps, keeps your records per map, and lists the drops you logged. Export it all to CSV. Each character keeps its own numbers.
- **Where to train:** the Train tab ranks maps by a forecast worked out from your character's stats, gear and buffs and from how you really play, with a likely range and plain reasons for each. A check shows how close the estimates have been. Bookmark the spots you like, and set a level goal.
- **Share card:** turn a session into a picture to post anywhere. Leafline draws it from scratch (no game art), leaves your character's name off unless you add it, and never posts anything itself.

![The desk view with the Train panel and the training log: a session's EXP and mesos per hour, its rate over time, each map, and the drops logged](.github/screenshots/desk-log.png)

### Items
- **Item check:** rest the mouse on an item in game, or hover it and press your hotkey. Leafline reads the tooltip and shows its stats with the base and bonus, its requirements, whether it's clean or scrolled (and how many scrolls failed), and whether your build can wear it.
- **Where to get it:** every monster players have seen drop it, each with the maps it lives on and a route there, the NPC shops that sell it, the quests that give it, and the recipe that crafts it.
- **Sell or keep:** open an inventory tab and hold it still, or press your hotkey. Leafline names each item by its picture, says which to keep (a quest you're doing needs it, crafting uses it, your build will wear it, you're tracking it, or it's a supply or scroll), which to check first (gear, items another quest asks for, unknown prices) and which to sell, and what the slots read fetch from an NPC. On the website, scrolling through a tab joins what it reads into one bag.
- **Tracked items:** star an item to keep it listed with who drops it, the best map to hunt it and a shop when one sells it.
- **Drop log:** log an item as a drop from a monster on your map, and send it on to MeowDB's community drop lists with one click if you like. You can also share your map pickup counts anonymously (opt-in) to build Leafline's own community drop lists and training rates, shown on each monster and map.
- **Your own notes** on any item, kept on your PC.

![Item check: an item hovered in game and Leafline's reading of it, with its stats, requirements, upgrade slots and whether the build can use it](https://github.com/user-attachments/assets/42d09ee0-da2e-4b64-9b6a-22e009952e03)

### Getting around
- **The map you're on:** its monsters, exits, NPCs, quests, shops and drops, plus your rates there and your own notes, with a picture of the map you can zoom that shows where each portal, NPC and spawn point is.
- **Go here:** pick a map, NPC, monster or quest target, and a small bar shows the next step (which portal, taxi or return scroll) and moves on as you travel. Routes take the quickest walk, and the bar can list every step. On the desk, a compass at the top shows a picture of the map you're on with its portals, the next one ringed.
- **Lookup:** search every item, monster, map, NPC, skill and crafting recipe, with filters. Any coloured name in Leafline opens a small card about it.

### Quests
- **Quest Helper, read live:** your tracked quests with their counters and rewards. Open one for its steps, directions to each monster, and who takes it in.
- **Quest log, read from the Quest window** while you have it open: which quests you've done, which are in progress with their counts, and which you can take, kept for each character. The quests to take at your level leave out what you've done, and quests ready to hand in say who takes them.
- **Every quest in one list**, region by region, with where each stands for you and questlines folded into one row that shows how far along you are. Search by name, NPC, monster or region; a quest opens beside the list with its steps and the rest of its line.

![The desk view with Quests, Map and Lookup: each quest's steps with directions, the map's exits and NPCs, and where a monster lives and what it drops](.github/screenshots/desk-questing.png)

### Your character
- **Me tab:** level, job, HP, MP, EXP and mesos at a glance, with what your build plan says to do at this level.
- **Remembers each character:** every character Leafline has read is in the character picker. With the game closed, or for another character you pick, it shows what it last read of them (level, job, EXP, mesos, last map, stats, quest log and each bag tab, each with its own age), faded and dated, until it reads the game again. Once it reads the name on screen, it switches to that character by itself.
- **Stats and buffs:** every number your Character Stat window shows, read from the game, and switches for the buffs you have running, counted in the stats and the training estimates.
- **Build planner:** a job and a list of goals in order ("this skill to 20, DEX to 25, the rest into LUK"), laid out level by level. It warns when a goal comes too late or SP would be lost at a job advancement. Ready-made plans for each 2nd job, each following one credited guide.
- **Follows your real character:** open your Stat or Skill window in game and the plan picks up from where you really are.
- **Gear:** what you're wearing, the best you can wear now, and a piece for every level tier after it, ranked by the stats your plan raises.
- **Job advancement checklist:** who to see and where, with a route, when an advancement comes up.

![The desk view with the build planner and the Character panel: skill goals in order, the plan level by level, and gear to wear now and next](.github/screenshots/desk-planner.png)

### Fits around the game
- **A small overlay** over the game with five tabs (Now, Quests, Map, Train and Me), one search box for everything, and a Tools list for the rest. Shrink it to a **compact HUD**, one strip with your level, EXP bar, rates and time to level. Lock it so clicks pass through.
- **Four looks:** Ember Dark, Ember Light, Sprout Light and Sprout Dark.
- **Pin** any tab into its own small window, including Now (your session and quests) and a Route pin for Go here.
- **Desk view** for a big window or a second screen: a sidebar of views (Now, Quests, Map, Train, Me, Look up, the training log, the build planner and the tools), each laid out across the width, or **My layout**, boards of cards you pick and arrange yourself.
- **Hotkeys** that work while the game is in front, without sending the game any input. Setup tests each key with the game in front.
- **Countdown timers** for anything you want to keep time on.
- **What Leafline sees:** when each part of the game was last read (status bar, level, EXP, name, map, mesos, Quest Helper, Pickup Log, item cards, and the Stat, Skill, inventory and Quest windows), or why not: not seen yet, HDR, UI size, a black or frozen picture. A reading check in setup and Settings ticks off what reads with the game in front, and readings left out as doubtful are listed with why. It all stays on your PC.

![The overlay with Train, Lookup, Route, Quests, Character and Map each pinned into its own small window around the game](https://github.com/user-attachments/assets/b8d5ae3a-1122-4ef2-a91c-9f3864ad642c)

## What it never does

Leafline only looks at the game window, the way OBS or Discord capture it, and reads the text by the game's own letter shapes, with the OCR built into Windows for the rest.

- It never reads or changes the game's memory, files or network traffic.
- It never injects into the game or draws inside it. The overlay is its own window.
- It never presses keys or clicks for you. Nothing is automated: no botting, macros or auto-potions.
- It never saves pictures of your game unless you press **Save frame**, and never uploads screenshots, readings or records. The one thing it can share is opt-in: see [Privacy](#privacy).
- It ships no Nexon assets: no sprites, icons or extracted game data. Item, monster, NPC and map pictures are downloaded from OSMS Data Explorer the first time each is shown and kept on your PC; turn them off in **Settings → Data**.

### Privacy

Screenshots, chat, your character's name and your records never leave your PC. Leafline only goes online to:

- download the community map, monster, quest and drop data (on first launch, then checked once a day), plus taxi routes if you turn travel on,
- download a game picture from OSMS Data Explorer the first time it is shown, if game pictures are on (they start on), and
- ask GitHub for the latest version number at startup and every few hours, unless you turn the update check off (it starts on). That request carries Leafline's name and version and nothing else. A new version is downloaded only when you press **Update**: Leafline fetches the release's installer and its `SHA256SUMS.txt` from this repository, runs the installer only if its SHA-256 matches, and closes so it can install, then starts again, and
- share your drop reports, only if you turn **Share** on (it starts off). After a play session of 10 active minutes or more it sends the map, the items picked up right after kills and how many, kills, mesos, EXP from kills, active minutes, solo or party, a 5-level band, your job branch, the Leafline version and a random session ID, plus a random install ID or your sign-in ID if you sign in. Never your character's name, exact level, chat, screenshots or the time you played. The totals are public under CC BY-SA 4.0. Details are in **Settings → Privacy**.

Your sessions, notes, drop log, builds and settings stay in `%APPDATA%\app.leafline.overlay`, with a daily backup of the last 7 days. **Settings → Data → Backups** lists them with what each holds beside your records now, and restores one, keeping your current records aside first so a restore can be undone. **Settings → Data** also opens the folder.

## Website

Leafline also runs in a browser at **[crazy3001.github.io/Leafline](https://crazy3001.github.io/Leafline/)**, with nothing to install, on Windows, Mac, Linux and phones. It is the same Leafline, built from the same code:

- look up items, monsters, maps, NPCs, quests and skills, with who drops what and where to find it
- Go here routes to any map or NPC you pick
- where to train, with the assumptions you set
- the build planner, scroll odds, Your fight and craft levelling
- the drop log, timers and the training log
- the four looks, a desk layout on a computer and the overlay's tabs on a phone
- on a computer, in Chrome or Edge share the game window, or in Firefox the screen the game is on (Firefox can't film a game's window), and it reads your level, EXP, mesos, map, Quest Helper and loot as you play and tracks the session, the way the program does. Rest the mouse on an item for its card, and open your Stat, Skill, inventory or Quest window to have it read

A **Get started** checklist on the website ticks itself off as Leafline reads your game, and every part read from the screen shows whether it is being read now and when it was last read.

**It reads only a window you share,** in the browser, and the picture never leaves your computer. It carries the same ban risk as the program. Your records stay in that browser on that computer and are never sent anywhere. A browser can clear a site's storage, so save them with **Save records file** in the sidebar (or **Settings → Data → Records file**) now and then; the same file opens in the program or another browser. One tab at a time can use your records.

## Install

1. Download `Leafline_x.y.z_x64-setup.exe` from the [latest release](https://github.com/Crazy3001/Leafline/releases/latest). The `.msi` works too. Only download Leafline from this repository: copies elsewhere may have been changed.
2. Run it. The installer isn't code-signed, so Windows SmartScreen may say it "protected your PC". Choose **More info → Run anyway**.
3. Leafline opens a short **setup** the first time.

You need Windows 10 or 11 (64-bit) and the **English** MapleStory Classic World client. WebView2 comes with Windows 11; the installer adds it on Windows 10 if it's missing.

**Updating:** when a new version is out, a note pops up on the desk (and in Settings → Help & about) with **Update** and **Not now**. **Update** downloads the installer, checks its SHA-256 against the release's checksum list, installs it with nothing to click and starts Leafline again; or download it yourself from the release page and install it over the old one. Your records stay either way.
**Uninstalling:** from Windows' *Installed apps*. Your records stay in the folder above, so delete that too if you want them gone.

## Getting started

Setup walks you through six short steps while the community data downloads:

1. **Welcome:** turn live reading and the update check on or off.
2. **Look:** pick one of the four looks.
3. **Hotkeys:** nothing is bound until you choose. It suggests `Win+F8` to read an item, `Win+F9` to show or hide the overlay and `Win+F7` to lock it, then asks you to press each one with the game in front to be sure it gets through.
4. **Game settings** that help Leafline read (below).
5. **Reading check:** see that Leafline can read the game.
6. **Views:** the overlay, the desk view, or both.

Then play. Leafline finds the game window by itself and starts reading. Closing a window hides it; Leafline keeps running in the tray until you choose **Quit**. Run setup again any time from **Settings → About**.

### Recommended game settings

| Setting | Why |
|---|---|
| **UI Size: Ideal Ratio** (Graphics options) | Tested most. Other UI sizes can misread for now. |
| **Windows HDR off**, then restart the game | HDR washes out captures. Leafline warns you if it's on. |
| **Windowed or Full Screen** | Both work. The game's Full Screen isn't exclusive, so the overlay still shows. |
| **English client** | Other languages aren't read yet. |

### Hotkey tips

Add **Win** to every hotkey. While the game is in front it keeps plain keys to itself, even ones it doesn't use (Pause, the numpad), but Win combinations get through, and the game can't bind Win. Avoid **Ctrl** and **Alt**: the game sees them while you hold them, so a hotkey with Ctrl can make your character attack. F12 can't be used; Windows keeps it.

## FAQ

### Is it allowed? Can I get banned?
You could. On 17 November 2026 Nexon announced a ban wave and said it has "zero tolerance" for cheating, botting and third-party tools, with a permanent ban for using any of them. It didn't say whether a read-only overlay like Leafline counts, and support replies to similar questions only quote the rule against unauthorised third-party software and say they can't comment on specific programs. A support ticket asking whether read-only overlays are allowed has had no answer yet. Nexon also hasn't said what its anti-cheat looks for. Leafline is built to stay on the safe side of every line we know of (see [What it never does](#what-it-never-does)), but passive doesn't mean approved, and nobody can promise it won't get an account banned. Penalties carry across both MapleStory games on one Nexon account, so think about using a separate account.

### Is it free?
Yes, and it stays free: no ads, no paid features, no account. The code is open source under the MIT licence.

### Why does Windows warn me when I install it?
The installer isn't code-signed, and SmartScreen warns about unsigned programs it hasn't seen often. Choose **More info → Run anyway**, or build it yourself from this code. To check a download, compare its SHA-256 with the release's `SHA256SUMS.txt` ([Code signing policy](#code-signing-policy)).

### Was it made with AI?
Yes. Leafline is built with Claude, Anthropic's AI coding assistant. I decide what it does, test it in game and send back what goes wrong; Claude writes the code. All of it is open source here, so anyone can read exactly what it does and how.

### Does it work on Mac or Linux?
The [website](#website) runs in any current browser. The program is Windows only for now.

### Does it need the game's files, or log in to anything?
No. It only looks at the game window. It has no login and never asks for your Nexon account.

### Why doesn't it show market prices?
Leafline won't use a price site's data without its permission, and it won't read chat or player shops as you play. Price data may come later if a site agrees. For now each item shows its NPC sell price from the data.

### Something reads wrong. What should I check?
**Settings → What Leafline sees** shows what reads and names the likely cause of what doesn't. Most misreads come from game settings: **UI Size: Ideal Ratio**, **HDR off** (restart the game after), and the English client. Bright, busy maps such as Henesys can make the Quest Helper hard to read, since its text is black on a see-through panel. Item tooltips are the same: the box is drawn over whatever is behind it, so move your inventory or equipment window to a quiet part of the screen and close any windows (chat, other panels) behind where the tooltip appears, then hover the item and press the hotkey again. Leafline prefers showing nothing over showing a wrong number, so a blank usually means it wasn't sure.

### How do I report a bug?
[Open an issue](https://github.com/Crazy3001/Leafline/issues). **Settings → Feedback → Bug report details → Copy** copies what Leafline knows about its own state, with no character names, chat or file paths. If something read wrong, press **This misread** (in the overlay's Tools, or **Settings → What Leafline sees**): it saves the last picture Leafline read together with what it read from it, in one folder on your PC (on the website, as two downloads), ready to attach. **Save frame** saves just the picture. Both show your game, so only post them if you're happy to share them. Leafline never uploads them.

### Where's the data from?
Map, monster, NPC, quest, skill and item facts come from OSMS Data Explorer. Quest turn-ins and monster drops come from Leafline's own data files: turn-ins as the game itself records them, drops from the game's item text, StrategyWiki and players' reports. See [Data and credits](#data-and-credits). The drop list covers etc items without rates, so it says who drops what, not how often.

## How to help

Leafline is built in the open, and what players send in decides what gets fixed and added next.

- **Report what reads wrong.** [Open a bug report](https://github.com/Crazy3001/Leafline/issues/new?template=bug_report.yml) with **Settings → Feedback → Bug report details → Copy**. A saved frame of the misread (**Save frame**) is the single most useful thing you can send, since every reading fix so far started from one.
- **Suggest what it should do.** [Share an idea](https://github.com/Crazy3001/Leafline/issues/new?template=idea.yml): something you look up mid-game, or a number you wish you could see.
- **Send in the drops you see.** [Share them as an idea](https://github.com/Crazy3001/Leafline/issues/new?template=idea.yml) ("Ribbon Pig: Leather"). Leafline's drop list is partly built from players' reports, so every drop you send shows up for every player.
- **Tell other players about it,** and star the repository if it helps you.
- **Write code.** [DEVELOPMENT.md](DEVELOPMENT.md) explains how to build it and how it works inside.

## Known limitations

This is an early release, and these are the rough edges known so far. Please [report](https://github.com/Crazy3001/Leafline/issues) anything else that doesn't work.

- **Tested mostly at 2560×1440 and 1920×1080**, at Ideal Ratio. Other resolutions and UI sizes are less tested.
- **The Quest Helper** reads well over dark maps and poorly over bright, busy ones.
- **Mesos/hour** needs a look at your mesos now and then (inventory open, or a shop). It says how much of the session it covers.
- **Shop, storage and trade windows** are recognised by their buttons, which hasn't been checked much on real frames.
- **The party count** hasn't been checked on a real party yet.
- **Ready-made build plans** follow one written guide each and credit it in the app. Nobody has played them through yet, so treat them as a starting point.
- **The planner counts points.** It doesn't work out damage, accuracy or HP, because those are unsettled for Classic.
- **Training forecasts** use community formulas for hit chance and damage and assume a respawn time, so treat them as a guide until you have played a few maps: they lean on your own play more as you go. Buffs are switched on by you, not read from the screen.
- **Walking times** in routes are rough guesses for a character with no speed bonus.
- **A jump of several levels** between two readings adds no EXP, since the levels in between were never measured.
- **The website's reading** is newer than the program's and has had less play in game, most of it in Edge.
- **Windows HDR** has to be off for reliable readings.
- **Windows only**, English client only.

## Data and credits

Leafline ships no game data. It downloads community data to your PC by itself, keeps it in a local cache, and credits it in the app:

- Map, monster, NPC, quest, skill, crafting and equipment data, and the game pictures: [OSMS Data Explorer](https://osmsdataexplorer.com), CC BY 4.0.
- Monster drops: built for Leafline from the game's item text, [StrategyWiki](https://strategywiki.org/wiki/MapleStory/Drops_(Victoria_Island)) contributors (CC BY-SA 4.0) and players' reports.
- Taxi routes and return scrolls: [mapleclassic.wiki](https://mapleclassic.wiki) contributors, CC BY-NC-SA 4.0.
- The website reads the map's name, the Quest Helper's titles and item names with [ocrs](https://github.com/robertknight/ocrs) (MIT / Apache-2.0), whose model is trained on HierText (CC BY-SA 4.0).

Item cards link to [Club FM, maplefm.gg](https://maplefm.gg/?ref=leafline), a player-run Free Market price board, with its maker's permission. The prices stay on their site.

Game content belongs to Nexon. Leafline is unofficial and not affiliated with or endorsed by Nexon.

## Code signing policy

Releases aren't code-signed, and there are no plans to sign them.

A download is genuine if it comes from this repository's [Releases](https://github.com/Crazy3001/Leafline/releases) page. Every release is built from this repository's source by its [release workflow](.github/workflows/release.yml) on GitHub Actions, not on anyone's PC, and lists each installer's SHA-256 in `SHA256SUMS.txt`. In PowerShell, `Get-FileHash .\Leafline_x.y.z_x64-setup.exe` shows a download's hash to compare. Leafline's own **Download and install** does that check for you.

- Committers and reviewers: [Crazy3001](https://github.com/Crazy3001)
- Release approvers: [Crazy3001](https://github.com/Crazy3001)

**Privacy policy:** this program will not transfer any information to other networked systems unless specifically requested by the user or the person installing or operating it. In detail: it downloads the community data from [OSMS Data Explorer](https://osmsdataexplorer.com) and [mapleclassic.wiki](https://mapleclassic.wiki), and Leafline's own data files from GitHub, on first launch (then checks them for changes once a day; taxi routes only with travel on), asks GitHub for the latest version number unless you turn the update check off, and downloads a new version's installer from this repository only when you press Update. Screenshots, chat, character names and your records are never sent anywhere. The one opt-in exception, off until you turn Share on, is anonymous drop counts from your play sessions (map, items and counts, kills, mesos, EXP from kills, active minutes), which become public community drop lists. See [Privacy](#privacy).

## Building from source

See [DEVELOPMENT.md](DEVELOPMENT.md) for building, testing the readers, and how Leafline works inside.

## Licence

Leafline's code is under the [MIT licence](LICENSE). It doesn't cover game content or the downloaded data above, which keep their own terms.

If you publish a fork or your own build, please give it a different name, so players don't mistake it for Leafline or download it thinking it's the real thing.
