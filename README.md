# BetterEAMS

<p align="center">
  <img src="assets/preview-light.png" alt="BetterEAMS course workspace in light mode (student identity masked)" width="800" />
</p>

<details>
  <summary>Dark Mode Preview / 深色主题预览</summary>
  <p align="center">
    <img src="assets/preview-dark.png" alt="BetterEAMS course workspace in dark mode (student identity masked)" width="800" />
  </p>
</details>

**BetterEAMS** is a Tampermonkey userscript that replaces ShanghaiTech EAMS course election pages with an interactive split-pane workspace, week-aware timetable, fast search & filtering, multi-plan sandboxes, and direct EAMS enrollment actions.

## Key Features

- **Smart Weekly Timetable**: Automatically merges split multi-week/room entries of the same course, renders non-conflicting week-split slots (e.g. weeks `1-8` vs `9-16`) side-by-side without occlusion, collapses empty weekends by default, shows exact period start times, and supports unclipped hover/click popovers with quick actions (`定位课程`, slot filtering, drop/unstage).
- **Multi-Plan Sandboxes**: Create, rename, switch, and compare up to 8 local candidate plans alongside your live EAMS enrollments, overlay staged courses on the timetable, check conflicts early, and submit staged choices in one step.
- **Fast Search & Progressive Filtering**: Relevance-ranked search across course names, codes, instructors, Pinyin, and initials; quick toggles (`只看收藏`, `只看有余量`, `隐藏冲突`, `方案缺口`); a collapsible 3×3 filter drawer (`筛选`) with removable active filter chips; plus inline CourseBench links (`评课 ↗`).
- **CourseBench Ratings Integration**: Fetches course evaluations from [CourseBench](https://coursebench.org/) (cached for 6 hours via `GM_xmlhttpRequest`, with normalized code matching + course-name fallback for renumbered courses), shows subtle inline scores (`★ 4.8 · 4评`, dimmed when `< 3` reviews) and 4-dimension breakdowns (`质量 / 用时 / 难度 / 给分`) inside card details, and adds `评课分高` / `给分优先` sorting plus CourseBench filters (`已有评价`, `高分 >= 4.0`, `给分好 >= 4.0`).
- **Curriculum Plan Gap Hints**: Highlights required and elective gaps from your `myPlanCompl` completion table, with one-click muting (`×`) for unrelated specialization groups.
- **Theme & Screenshot Privacy**: Built-in `浅色 / 深色 / 自动` theme switcher and a one-click privacy mask on the student badge (`隐私保护 · 学籍信息已隐藏`) for safe screenshot sharing.

## Install

Install or update from:

https://raw.githubusercontent.com/Maotechh/BetterEAMS/main/userscripts/bettereams.user.js

Tampermonkey uses the metadata in [userscripts/bettereams.user.js](userscripts/bettereams.user.js) to check GitHub for updates:

- `@updateURL`: metadata/version checks
- `@downloadURL`: updated script download

## Scope

The script only runs on EAMS course election entry pages:

- `stdElectCourse!defaultPage.action`
- `stdElectCourse.action`

It intentionally does not inject into syllabus/detail pages.
