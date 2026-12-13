import { test } from "node:test";
import assert from "node:assert/strict";
import { buildTasks, byStart, dayNum, dayOf, duration, groupOrder, isoWeek, moved, parts, shifted, span, ticks } from "../Gantt/gantt.ts";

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