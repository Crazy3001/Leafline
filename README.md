# Leafline

**A free, read-only companion for MapleStory Classic World that tells you what to do next.** It sits beside the game, follows your quests and gives directions one step at a time, checks items, keeps your build plan on track, and measures your EXP and meso rates, all from what the game already shows on screen.

<p>
<a href="https://github.com/Crazy3001/Leafline/releases/latest"><b>⬇ Download for Windows</b></a> &nbsp;·&nbsp;
<a href="https://crazy3001.github.io/Leafline/"><b>🌐 Open the website</b></a> &nbsp;·&nbsp;
<a href="#faq">FAQ</a> · <a href="#known-limitations">Known limitations</a> · <a href="CHANGELOG.md">Changelog</a> · <a href="#code-signing-policy">Code signing policy</a>
</p>

> [!WARNING]
> **Leafline is unofficial, and you use it at your own risk.** Nexon says it has zero tolerance for third-party tools and bans for them permanently, and it has never said whether a read-only overlay counts. [More on the risk](#is-it-allowed-can-i-get-banned)

> [!NOTE]
> **Leafline is a work in progress.** This is an early version: some readings still slip, and plenty is still to come. It will keep growing and getting better with the community's help, so every bug report, misread picture and idea makes a difference. [How to help](#how-to-help)

![Leafline's overlay beside the game: the Quests tab with each step's directions, and a pinned Route showing the next portal to take](https://github.com/user-attachments/assets/c67687d5-de72-4b6e-bbae-68838a2d9dd5)

## At a glance

- **Free, with no ads and no account needed.** Open source under the MIT licence.
- **Read-only.** It only looks at the game window, the way OBS or Discord capture it. It never touches the game's memory, files or network, and never presses a key or clicks for you. [What it never does](#what-it-never-does)
- **Private.** Screenshots, chat, your character's name and your records stay on your computer. [Privacy](#privacy)
- **Everything in one place:** your EXP and meso rates, where to train, quests with directions, item checks, sell-or-keep, a build planner, routes to any map, and lookups for every item, monster, map, NPC, quest and skill.

## Program or website?

Leafline comes two ways. They are the same Leafline, built from the same code, and your records file opens in either.

| | **Program** (Windows) | **Website** (browser) |
|---|---|---|
| **Get it** | [Download the installer](https://github.com/Crazy3001/Leafline/releases/latest) | Open [crazy3001.github.io/Leafline](https://crazy3001.github.io/Leafline/), nothing to install |
| **Runs on** | Windows 10 and 11 (64-bit) | Windows, Mac and Linux in a current browser; phones for look-ups and planning |
| **Reading your game** | Starts by itself when the game is open | Share the game window each visit (Chrome or Edge; in Firefox, the screen the game is on) |
| **Over the game** | A small overlay window on top of the game, a compact HUD strip, cards pinned into their own windows, and a lock so clicks pass through | **Pop out** opens the tabs in a small window of their own to keep beside the game |
| **Hotkeys** | Work while the game is in front: read an item, show or hide the overlay, lock it | None; rest the mouse on an item instead |
| **Your records** | Kept in `%APPDATA%\app.leafline.overlay`, with a daily backup of the last 7 days | Kept in that browser on that computer; save a records file now and then, since a browser can clear a site's storage |
| **Updates** | A note pops up when a new version is out, and **Update** installs it | Always the latest version |
| **Best for** | Playing with Leafline open every session | Trying Leafline out, a Mac or Linux PC, and looking things up from a phone |

Both carry the same ban risk, both keep your records on your own computer, and both can back up your records to your Leafline account, sealed with a passphrase only you know.

**Not sure?** Open the website first. If you like it and play on Windows, install the program and open your records file there.

## Contents

- [The guide](#the-guide): [Now](#now) · [Train](#train) · [Quests](#quests) · [Me](#me) · [Inventory](#inventory) · [Look up](#look-up) · [Tools](#tools) · [My layout](#my-layout) · [The overlay](#the-overlay) · [Settings](#settings)
- [What it never does](#what-it-never-does) · [Privacy](#privacy)
- [Install](#install) · [Getting started](#getting-started) · [Recommended game settings](#recommended-game-settings) · [Hotkey tips](#hotkey-tips)
- [FAQ](#faq) · [How to help](#how-to-help) · [Known limitations](#known-limitations) · [Data and credits](#data-and-credits)

---

# The guide

The pictures follow **Boltfinch**, a Lv 34 Crossbowman training in the Swamp of Despair, on the website's desk view. The program shows the same pages.

Across the top of every page:
- **Reading live** says Leafline is reading your game now.
- **Seeing 5 of 5** shows how many parts of the game it can see now. Click it to see when each was last read, or why it wasn't.
- **The header** holds your character, EXP, EXP and mesos an hour, time to the next level, and the session clock.

## Now

Your home page, with everything for this moment in play:
- **Next up:** quests ready to hand in, AP to spend and where to hunt.
- **Tracked quests:** the quests you follow, with what is left.
- **Session trend:** your EXP or mesos an hour through the session.
- **Current map:** your note on it, its exits, a picture with every portal and spawn point, and its monsters with their level, HP and EXP.

A new player sees a **Get started** checklist here too, which ticks itself off as Leafline reads the game.

![Now: the header with Boltfinch at Lv 34, Next up, Tracked quests, the session trend and the current map](.github/screenshots/now.png)
![Now, further down: the map's portals, its monsters, and today's play](.github/screenshots/now2.png)

## Train

Train has three parts: this session, where to train, and the training log.

**This session** times your play from the first EXP you gain. It shows:
- EXP and mesos an hour, live, with the trend through the session.
- This map against your best on it.
- How long the next level will take.
- Each map you trained on and what you earned there.

Time in town, deaths, quest rewards and shop trades are kept out of the rates. A session saves itself as you go.

![Train, this session: the session trend, this map against your best, and time to the next level](.github/screenshots/train.png)

**Where to train** ranks maps for your level:
- Each map shows how far it is, the monsters there and the EXP an hour you can expect.
- Maps you have played show your own rate. The rest are estimated from your stats, gear and buffs, and from how you really play.
- **Go** plans a route there, and you can save the spots you like.

![Where to train: maps ranked for Lv 34, with distance and EXP an hour](.github/screenshots/train-where.png)

The **Training log** keeps every session:
- Totals, EXP per day, and your best maps.
- Recent sessions, and how long each level took.
- Each session's drops, and where on the map the time went.
- Export to CSV.

Sessions under 10 minutes are never listed or ranked.

![Training log: 30 days of totals, EXP per day and best maps](.github/screenshots/train-log.png)
![Training log: recent sessions and time at each level](.github/screenshots/train-log2.png)

## Quests

**On now** shows the quests you follow, and the ones under way in your Quest window. Each one lists:
- What to collect, and which monster drops it on which map.
- Who takes it in, and the rewards.

**Go** plans the route to a monster or NPC. **All quests** lists every quest region by region, with questlines folded into one row and what is open to you at your level.

Leafline reads the Quest Helper as you play. Open your Quest window in game and it reads that too: what you've done, what's under way, and what you can take.

![Quests, On now: a followed quest with what to collect, who drops it and where, and the quests under way](.github/screenshots/quests.png)

## Me

Everything about your character:
- **Level up:** what your build plan says to spend at this level and the next few, and the new gear each level opens up.
- **Stats:** every number your Character Stat window shows, read from the game.
- **Buffs:** switch on the buffs you have running, and they count in your stats and the training estimates.
- **Gear:** what you wear slot by slot, with the upgrades your plan aims for next.
- **Skills:** the points your plan puts in each skill, against what you've spent.

Open your Character Stat and Skill windows in game, and the plan picks up from where you really are.

![Me: the plan for the next levels, the stats read from the game, buffs and gear](.github/screenshots/me.png)
![Me: skills against the plan](.github/screenshots/me2.png)

The **Build planner** lays a job out level by level: skills, stats and gear, as a list of goals in order ("Crossbow Mastery to 20, DEX to the rest"). It warns when a goal comes too late or SP would be lost at a job advancement. Start from:
- a ready-made plan for each 2nd job, each following one credited guide (marked untested),
- a blank plan, or
- a share code from another player.

![Build planner: the Crossbowman plan, skills by job, and its warnings](.github/screenshots/planner.png)

## Inventory

Each bag tab you open in game is read and kept, item by item. **Sell or keep** sorts it:
- **Keep:** items a quest you're doing needs, crafting materials, gear your build will wear, items you track, supplies and scrolls.
- **Check first:** gear and items you may want to look at before selling.
- **Sell:** the rest, with what an NPC pays.

Lock an item so it is never put up for selling. **Worn** shows what you have on.

![Inventory, Etc bag: the items read, and Sell or keep with NPC prices](.github/screenshots/inventory-etc.png)

## Look up

Search every item, monster, map, NPC, quest, skill and crafting recipe. Any coloured name in Leafline opens a small card about it.
- **Monsters:** stats, EXP, what they drop, and the maps they live on.
- **Maps:** a picture with the portals and spawn points, the monsters, NPCs and exits, and your rates there.
- **Items:** stats, who can wear it, the NPC price, which monsters drop it, the shops that sell it and the quests that give it.

The landing page lists the monsters on your map and those near your level. Rest the mouse on an item in game, and its card opens here.

![Look up: a monster, with its stats, drops and the maps it lives on](.github/screenshots/lookup-monster.png)
![Look up: an item, with its stats and where to get it](.github/screenshots/lookup-item.png)

## Tools

Everything else, grouped:
- **Right now:** timers for a buff, a boss or a quest you can take again, and potion costs.
- **Plan:** the route planner, the build planner and the gear finder.
- **Items:** tracked items, every crafting recipe, and the drop log.
- **Calculators:** scroll odds, Your fight and craft levelling. They use community formulas, hedged, and every number in them can be changed.

The **route planner** (Go here) gives the next step to any map or NPC (which portal, taxi or return scroll) and moves on as you travel. **Your fight** shows how many attacks a monster takes, how often you hit, and how long a kill takes, from your own stats.

![Tools: everything grouped](.github/screenshots/tools.png)
![Route planner: the steps from the Swamp of Despair to a chosen map](.github/screenshots/tools-route.png)
![Scroll odds: the chance of each result across a run of scrolls](.github/screenshots/tools-scroll.png)
![Your fight: hits to kill and EXP an hour against a monster, from Boltfinch's stats](.github/screenshots/tools-fight.png)

## My layout

Build your own page: put the cards you want on a board, in the order you like.

![My layout: a board of chosen cards](.github/screenshots/layout.png)

## The overlay

In the program, a small overlay sits over the game:

![The program over the game in Henesys: the overlay on the left on its Train tab, and pinned Train and Quests windows on the right, all at 85% opacity so the game shows through](.github/screenshots/game-overlay.png)

- Five tabs: Now, Quests, Map, Train and Me, with one search box for everything.
- Shrink it to a **compact HUD**, a single strip with your level, EXP bar, rates and time to level.
- **Pin** any tab or card into its own small window.
- **Lock** it so clicks pass through to the game.
- Set how see-through it is, so the game shows behind it.

On the website, **Pop out** opens the same tabs in a small window of their own, and on a phone the website uses this layout too.

![The overlay layout on its own: the map strip, Boltfinch's build for this level, and the Now, Quests, Map, Train and Me tabs](.github/screenshots/ov-sheet.png)

## Settings

Choose what Leafline reads, your hotkeys and look, game pictures and data, your records file and account backup, and what is shared. **What Leafline sees** shows when each part of the game was last read, or why not.

![Settings](.github/screenshots/settings.png)

---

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

On the website, **it reads only a window you share,** in the browser, and the picture never leaves your computer. Your records stay in that browser on that computer and are never sent anywhere. A browser can clear a site's storage, so save them with **Save records file** in the sidebar (or **Settings → Data → Records file**) now and then; the same file opens in the program or another browser. One tab at a time can use your records.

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

**On the website,** press **Share** at the top, pick the game window, and the **Get started** checklist on Now ticks itself off as Leafline reads it.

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
The [website](#program-or-website) runs in any current browser. The program is Windows only for now.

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
