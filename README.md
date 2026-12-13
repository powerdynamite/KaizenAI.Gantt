# Gantt by KaizenAI

A free PCF control that turns any Dataverse view into a Gantt chart. Each row becomes a bar between two
date columns. Drag bars, draw links, edit tasks and add new ones, then press Save. Export the plan to PDF.

![Gantt chart: tasks grouped by phase, with dependency arrows and a today line](images/gantt.png)

- **Any table, any view.** Put it on a subgrid or a table's grid, then pick which columns are Start, End,
  Progress and Group. The view's first column names the bars, and the view's filter still applies.
- **Days, weeks, months or quarters.** Switch the zoom on the chart, or press **Fit** to see the whole plan at once
  (it can also be the starting zoom). The "Today" button jumps back to a red line on today. Weekends are shaded.
- **Dependencies.** Map a "Depends on" lookup (a row of the same table) and arrows join each row to the one it
  waits for. An arrow turns red and dashed when a row starts before the one it depends on has finished, and
  the chart counts those clashes underneath. Arrows follow a bar while you drag it.
- **Draw and remove links.** Hover a bar and drag the dot at its end onto another bar: that bar now waits for
  this one. Click a link to see its lead or lag ("Starts 3 days before Build ends (lead)") and remove it with ✕
  or Delete. Loops are refused. One Depends on lookup means one predecessor per task, so a new link replaces
  the old one, and the chart says so.
- **Edit panel.** Click a bar or a name (or press Enter) to edit its name, start, end, length in days (or hours),
  % done and what it depends on. Changing the length moves the end; moving the start keeps the length.
- **New task.** Add rows straight from the chart. They're created when you save.
- **Save when you're ready.** Every change (drag, edit, link, new task) waits as a draft: changed bars get a dashed
  outline, and the toolbar shows "3 unsaved changes" with Undo, Redo (Ctrl+Z / Ctrl+Y), Discard and **Save**
  (Ctrl+S). Save writes everything in one go and keeps any row that failed marked, with the reason. The browser
  warns you before leaving with unsaved changes.
- **Export PDF.** Prints the whole chart, not just the part on screen, fitted to a landscape page with its title
  and date range. Choose **Save as PDF** in the print dialog. No add-ins, works offline.
- **Late work stands out.** With a Progress column, rows past their end that aren't 100 % done get a red outline
  and a LATE tag.
- **Hover card.** Point at a bar to see its dates, length, % done, group and what it comes after.
- **Search and fold.** Type in the search box to show only matching rows (name or group). Click a group header
  to fold it away; its summary line stays.
- **Change dates without opening the row.** Drag a bar to move it, or drag its left or right end to change
  only the start or the end.
- **Keyboard too.** Tab to the chart, then Up/Down to go from bar to bar. Left/Right moves the focused bar
  by a day; Shift + Left/Right changes its end. Enter opens the edit panel. Screen readers read each bar
  as "Name: 14 Dec 2026 – 20 Dec 2026, 7 days, 40% done, Build."
- **Groups and progress.** Map a Group column (a choice, lookup, yes/no or text, such as Owner or Phase)
  to put rows under headers, each with its own colour and a summary line. Rows and groups run in start date order.
  Map a Progress column (0–100, or 0–1) to show a progress strip along the bottom of each bar; drag the knob on
  the strip (or Ctrl + Left/Right on a focused bar) to change % done.
- **Milestones.** A row with no end date, or no End column at all, shows as a diamond.
- **Says what it left out.** Rows with no start date, or that end before they start, are counted under the chart
  instead of silently disappearing.
- **Date only and date and time columns.** Date only bars cover whole days, including the last day.
  Date and time bars keep their time of day when moved. Times show in the user's Dataverse time zone, not the
  computer's.
- **Theme aware.** Built on Fluent UI v9 and the app's own theme, so it matches modern model-driven apps.

## Settings

| Setting | What it does |
| --- | --- |
| Start (required) | Date column where each bar starts |
| End | Date column where each bar ends. Leave it out for milestones only |
| Progress | Whole number or decimal: percent done |
| Group | Column to group and colour rows by |
| Depends on | Lookup to the row this one waits for: draws dependency arrows |
| Starting zoom | Days, Weeks (default), Months, Quarters or Fit |
| Allow changing dates | Yes (default) lets people drag, edit, link and add tasks. No makes the chart read-only. It's also read-only when the form is read-only |

The chart loads up to 250 rows at a time, with a "Load more" link for the rest.

## Install

Import `KaizenAI_Gantt_1_2_4_managed.zip` from the release, then add the control to a subgrid on a form
(or to a table's views) and map the columns.

Changing dates needs write access to the rows. If a save is refused (security, a business rule, a plugin),
the bar goes back and the reason is shown.

## Build

```
npm ci
npm test
npm run build
cd GanttSolution && dotnet build -c Release
```

## Licence

MIT © 2026 KaizenAI
