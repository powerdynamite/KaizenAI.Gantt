import { test } from "node:test";
import assert from "node:assert/strict";
import { applyDraft, buildTasks, byStart, dayToInput, gap, inputToDay, toWire, trimDraft, wouldLoop, dayNum, dayOf, duration, elbow, fitZoom, groupOrder, isLate, isoWeek, links, matches, moved, parts, pctAt, progressValue, shifted, span, ticks } from "../Gantt/gantt.ts";

const D = (y: number, m: number, d: number) => dayNum(y, m - 1, d);

test("date only values read the same whether they arrive as UTC or local midnight", () => {
    assert.equal(dayOf(new Date(Date.UTC(2026, 11, 24)), "dateonly", 0), D(2026, 12, 24));
    assert.equal(dayOf(new Date(2026, 11, 24), "dateonly", 0), D(2026, 12, 24));
    assert.equal(dayOf("2026-12-24T00:00:00Z", "dateonly", 300), D(2026, 12, 24));
});

test("date and time values move to the user's Dataverse clock", () => {
    const v = new Date("2026-12-12T22:00:00Z");
    assert.equal(dayOf(v, "datetime", 0), D(2026, 12, 12) + 22 / 24);
    assert.equal(dayOf(v, "datetime", 300), D(2026, 12, 13) + 3 / 24); // UTC+5: already the 13th
    assert.equal(dayOf(null, "datetime", 0), undefined);
    assert.equal(dayOf("", "datetime", 0), undefined);
});

test("tasks: date only end includes its last day; no end or a bad end is a milestone", () => {
    const b = buildTasks(
        [
            { id: "a", name: "A", start: "2026-12-01T00:00:00Z", end: "2026-12-03T00:00:00Z", progress: 0.4 },
            { id: "b", name: "B", start: "2026-12-05T00:00:00Z", end: null },
            { id: "c", name: "C", start: "2026-12-09T00:00:00Z", end: "2026-12-02T00:00:00Z" },
            { id: "d", name: "D", start: null, end: null },
        ],
        "dateonly",
        "dateonly",
        0,
    );
    assert.equal(b.noStart, 1);
    assert.equal(b.endBeforeStart, 1);
    const [a, m, c] = b.tasks;
    assert.deepEqual([a.start, a.end, a.milestone, a.progress], [D(2026, 12, 1), D(2026, 12, 4), false, 40]);
    assert.equal(m.milestone, true);
    assert.equal(c.milestone, true);
});

test("span pads around tasks and today and starts on a Monday or the 1st", () => {
    const today = D(2026, 12, 13);
    const tasks = buildTasks([{ id: "a", name: "A", start: "2026-12-20T00:00:00Z", end: "2027-01-05T00:00:00Z" }], "dateonly", "dateonly", 0).tasks;
    const w = span(tasks, today, "week");
    assert.equal(parts(w.from).wd, 1);
    assert.ok(w.from <= today - 14 && w.to >= D(2027, 1, 6) + 14);
    const m = span(tasks, today, "month");
    assert.equal(parts(m.from).d, 1);
    assert.equal(parts(m.to).d, 1);
});

test("ticks: weeks are labelled by their Monday with the ISO week as a tooltip", () => {
    const from = D(2026, 12, 28); // a Monday
    const { top, bottom } = ticks(from, from + 14, "week", "en-GB");
    assert.deepEqual(bottom.map((t) => t.label), ["28 Dec", "4 Jan"]);
    assert.deepEqual(bottom.map((t) => t.title), ["W53", "W1"]);
    assert.deepEqual(top.map((t) => t.label), ["December 2026", "January 2027"]);
    assert.equal(isoWeek(D(2027, 1, 1)), 53);
});

test("dragging: move keeps the length, edges can't cross for date only tasks", () => {
    const t = { id: "a", name: "A", start: 10, end: 13, milestone: false };
    const k = { start: "dateonly" as const, end: "dateonly" as const };
    assert.deepEqual(moved(t, 2, "move", k), { start: 12, end: 15 });
    assert.deepEqual(moved(t, 5, "start", k), { start: 12, end: 13 });
    assert.deepEqual(moved(t, -9, "end", k), { start: 10, end: 11 });
    assert.deepEqual(moved({ ...t, milestone: true, end: 10 }, 3, "end", k), { start: 13, end: 13 });
});

test("saving: date only sends a plain date, date and time keeps its time of day", () => {
    assert.equal(shifted(new Date(Date.UTC(2026, 11, 30)), "dateonly", 3, 0), "2027-01-02");
    assert.equal(shifted(new Date(2026, 11, 30), "dateonly", -1, 0), "2026-12-29");
    assert.equal(shifted(new Date("2026-12-12T14:30:00Z"), "datetime", 2, 0), "2026-12-14T14:30:00Z");
    assert.equal(shifted(new Date("2026-12-12T14:30:00Z"), "datetime", 0, 0), "2026-12-12T14:30:00Z");
});

test("order: groups and rows run by start date, ties keep the view's order", () => {
    const t = (id: string, start: number, group?: string) => ({ id, name: id, start, end: start + 2, milestone: false, group });
    const tasks = [t("b1", 20, "Build"), t("p2", 12, "Plan"), t("p1", 10, "Plan"), t("x", 12), t("y", 12)];
    assert.deepEqual(byStart(tasks).map((x) => x.id), ["p1", "p2", "x", "y", "b1"]);
    assert.deepEqual(groupOrder(tasks), ["Plan", "Build"]);
});

test("duration: whole days for dates, days and half hours for times", () => {
    assert.deepEqual(duration({ start: 10, end: 13 }, false), { days: 3, hours: 0 });
    assert.deepEqual(duration({ start: 10 + 9 / 24, end: 21 + 17.5 / 24 }, true), { days: 11, hours: 8.5 });
    assert.deepEqual(duration({ start: 10 + 9 / 24, end: 10 + 17.5 / 24 }, true), { days: 0, hours: 8.5 });
});
test("quarters: span snaps to quarter starts and ticks read Q1..Q4", () => {
    const tasks = buildTasks([{ id: "a", name: "A", start: "2026-12-20T00:00:00Z", end: "2027-03-05T00:00:00Z" }], "dateonly", "dateonly", 0).tasks;
    const q = span(tasks, D(2026, 12, 13), "quarter");
    assert.deepEqual([parts(q.from).m % 3, parts(q.from).d, parts(q.to).m % 3, parts(q.to).d], [0, 1, 0, 1]);
    const { top, bottom } = ticks(D(2026, 10, 1), D(2027, 4, 1), "quarter", "en-GB");
    assert.deepEqual(bottom.map((t) => t.label), ["Q4", "Q1"]);
    assert.deepEqual(top.map((t) => t.label), ["2026", "2027"]);
});

test("fit: picks the most detailed zoom that shows the whole plan", () => {
    const today = D(2026, 12, 13);
    const short = buildTasks([{ id: "a", name: "A", start: "2026-12-14T00:00:00Z", end: "2026-12-20T00:00:00Z" }], "dateonly", "dateonly", 0).tasks;
    assert.equal(fitZoom(short, today, 400), "day"); // 7 days + 2 at 36 px
    assert.equal(fitZoom(short, today, 200), "week");
    const twoMonths = buildTasks([{ id: "a", name: "A", start: "2026-12-01T00:00:00Z", end: "2027-01-30T00:00:00Z" }], "dateonly", "dateonly", 0).tasks;
    assert.equal(fitZoom(twoMonths, today, 614), "month");
    const long = buildTasks([{ id: "a", name: "A", start: "2026-01-01T00:00:00Z", end: "2028-12-31T00:00:00Z" }], "dateonly", "dateonly", 0).tasks;
    assert.equal(fitZoom(long, today, 600), "quarter");
});

test("late: only with a Progress column, unfinished and past its end", () => {
    const t = { id: "a", name: "A", start: 10, end: 12, milestone: false, progress: 50 };
    assert.equal(isLate(t, 13, true), true);
    assert.equal(isLate(t, 11, true), false);
    assert.equal(isLate({ ...t, progress: 100 }, 13, true), false);
    assert.equal(isLate(t, 13, false), false);
});

test("links: lookup ids in any case or braces; a task starting too early clashes", () => {
    const b = buildTasks(
        [
            { id: "aaaa-1", name: "Design", start: "2026-12-07T00:00:00Z", end: "2026-12-15T00:00:00Z" },
            { id: "bbbb-2", name: "Build", start: "2026-12-12T00:00:00Z", end: "2026-12-23T00:00:00Z", after: ["{AAAA-1}"] },
            { id: "cccc-3", name: "Ship", start: "2026-12-24T00:00:00Z", end: "2026-12-24T00:00:00Z", after: ["bbbb-2", "gone-9"] },
        ],
        "dateonly",
        "dateonly",
        0,
    );
    assert.deepEqual(links(b.tasks), [
        { from: "aaaa-1", to: "bbbb-2", clash: true },
        { from: "bbbb-2", to: "cccc-3", clash: false },
    ]);
});

test("arrows: straight when there is room, stepping back between rows when not", () => {
    assert.equal(elbow(100, 17, 140, 51, 34), "M100,17 H108 V51 H140");
    assert.equal(elbow(100, 17, 90, 51, 34), "M100,17 H108 V34 H82 V51 H90");
});

test("progress: knob snaps to 5 % and saves in the column's own scale", () => {
    assert.equal(pctAt(43, 100), 45);
    assert.equal(pctAt(-5, 100), 0);
    assert.equal(pctAt(120, 100), 100);
    assert.equal(progressValue(45, true, false), 45);
    assert.equal(progressValue(45, false, true), 0.45);
});

test("search: every word must appear in the name or group", () => {
    const t = { id: "a", name: "Build Gantt control", start: 0, end: 1, milestone: false, group: "Build" };
    assert.equal(matches(t, "gantt build"), true);
    assert.equal(matches(t, "gantt test"), false);
    assert.equal(matches(t, "  "), true);
});
test("drafts: applied over the saved task, and trimmed when changed back", () => {
    const saved = { id: "a", name: "A", start: 10, end: 13, milestone: false, progress: 40, after: ["x"] };
    const t = applyDraft(saved, { start: 12, end: 15, after: null });
    assert.deepEqual([t.start, t.end, t.after, t.dirty, t.progress], [12, 15, undefined, true, 40]);
    assert.equal(trimDraft(saved, { start: 10, end: 13, progress: 40 }), undefined);
    assert.deepEqual(trimDraft(saved, { start: 11, progress: 40, after: "x" }), { start: 11 });
    // A milestone with no end moves on its own; giving it an end turns it into a bar.
    const m = { id: "m", name: "M", start: 20, end: 20, milestone: true, noEnd: true };
    assert.deepEqual([applyDraft(m, { start: 22 }).end, applyDraft(m, { start: 22 }).milestone], [22, true]);
    assert.deepEqual([applyDraft(m, { end: 25 }).milestone, applyDraft(m, { end: 25 }).noEnd], [false, false]);
});

test("wire values: plain dates with an inclusive end; instants back in UTC", () => {
    assert.equal(toWire(D(2026, 12, 21), "dateonly", 300, false), "2026-12-21");
    assert.equal(toWire(D(2026, 12, 31), "dateonly", 300, true), "2026-12-30");
    assert.equal(toWire(D(2026, 12, 12) + 9 / 24, "datetime", 0, false), "2026-12-12T09:00:00Z");
    assert.equal(toWire(D(2026, 12, 12) + 14 / 24, "datetime", 300, false), "2026-12-12T09:00:00Z"); // 14:00 at UTC+5
});

test("inputs: date boxes show the inclusive end and read back to the same day number", () => {
    assert.equal(dayToInput(D(2026, 12, 31), "dateonly", true), "2026-12-30");
    assert.equal(inputToDay("2026-12-30", "dateonly", true), D(2026, 12, 31));
    assert.equal(dayToInput(D(2026, 12, 12) + 9.5 / 24, "datetime", false), "2026-12-12T09:30");
    assert.equal(inputToDay("2026-12-12T09:30", "datetime", false), D(2026, 12, 12) + 9.5 / 24);
    assert.equal(inputToDay("", "dateonly", false), undefined);
});

test("links: loops are refused; lead and lag are the gap in days", () => {
    const t = (id: string, start: number, end: number, after?: string[]) => ({ id, name: id, start, end, milestone: false, after });
    const tasks = [t("a", 0, 5), t("b", 5, 9, ["a"]), t("c", 7, 12, ["b"])];
    assert.equal(wouldLoop(tasks, "c", "a"), true); // a waiting for c: c already waits for a
    assert.equal(wouldLoop(tasks, "a", "c"), false);
    assert.equal(gap(tasks[0], tasks[1]), 0);
    assert.equal(gap(tasks[1], tasks[2]), -2); // lead
    assert.equal(gap(tasks[0], tasks[2]), 2); // lag
});