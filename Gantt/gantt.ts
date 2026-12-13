// Timeline maths for the Gantt control. No React and no PCF here, so it runs under node --test.
//
// Every position is a "day number": days since 1 Jan 1970 on the user's wall clock, as a float
// (12:00 on a day is that day + 0.5). Whole days are what people schedule in, so drags snap to them.

export type Kind = "dateonly" | "datetime";
export type Zoom = "day" | "week" | "month" | "quarter";
export type DragMode = "move" | "start" | "end";

const MS_DAY = 86400000;

export function dayNum(y: number, m: number, d: number): number {
    return Date.UTC(y, m, d) / MS_DAY;
}

/** Calendar parts of a (whole) day number. */
export function parts(day: number): { y: number; m: number; d: number; wd: number } {
    const t = new Date(Math.floor(day) * MS_DAY);
    return { y: t.getUTCFullYear(), m: t.getUTCMonth(), d: t.getUTCDate(), wd: t.getUTCDay() };
}

/**
 * Where a column value sits on the user's wall clock.
 * Date and time columns arrive as the real instant, so the user's Dataverse offset is added.
 * Date only columns arrive as midnight: UTC midnight on some hosts, local midnight on others.
 * Whichever reading is midnight is the one meant.
 */
export function dayOf(value: unknown, kind: Kind, offsetMin: number): number | undefined {
    const v = value instanceof Date ? value : typeof value === "string" && value ? new Date(value) : undefined;
    if (!v || isNaN(v.getTime())) return undefined;
    if (kind === "dateonly") {
        const utcMidnight = v.getUTCHours() === 0 && v.getUTCMinutes() === 0;
        return utcMidnight
            ? dayNum(v.getUTCFullYear(), v.getUTCMonth(), v.getUTCDate())
            : dayNum(v.getFullYear(), v.getMonth(), v.getDate());
    }
    return (v.getTime() + offsetMin * 60000) / MS_DAY;
}

export interface RawTask {
    id: string;
    name: string;
    start: unknown;
    end: unknown;
    progress?: number | null;
    group?: string;
    /** Ids of the rows this one waits for (from a "Depends on" lookup). */
    after?: string[];
}

export interface Task {
    id: string;
    name: string;
    /** Wall-clock day numbers. `end` is exclusive: a date only task on 3 Dec runs from 3.0 to 4.0. */
    start: number;
    end: number;
    milestone: boolean;
    progress?: number;
    group?: string;
    after?: string[];
    /** The row has no end date (a milestone by choice): moving it changes only its start. */
    noEnd?: boolean;
    /** Changed and not saved yet. */
    dirty?: boolean;
    /** Added on the chart and not saved yet. */
    isNew?: boolean;
}

export interface Built {
    tasks: Task[];
    noStart: number;
    endBeforeStart: number;
}

export function buildTasks(rows: RawTask[], startKind: Kind, endKind: Kind | undefined, offsetMin: number): Built {
    const tasks: Task[] = [];
    let noStart = 0;
    let endBeforeStart = 0;
    for (const r of rows) {
        const s = dayOf(r.start, startKind, offsetMin);
        if (s === undefined) {
            noStart++;
            continue;
        }
        let e = endKind ? dayOf(r.end, endKind, offsetMin) : undefined;
        if (e !== undefined && endKind === "dateonly") e += 1;
        const startsAt = s;
        let milestone = e === undefined;
        if (e !== undefined && e < startsAt) {
            endBeforeStart++;
            milestone = true;
        }
        if (e !== undefined && e === startsAt) milestone = true;
        const p = typeof r.progress === "number" && isFinite(r.progress) ? clampPct(r.progress) : undefined;
        tasks.push({
            id: r.id,
            name: r.name,
            start: startsAt,
            end: milestone ? startsAt : (e as number),
            milestone,
            progress: p,
            group: r.group || undefined,
            after: r.after?.length ? r.after.map(normalId) : undefined,
            noEnd: e === undefined,
        });
    }
    return { tasks, noStart, endBeforeStart };
}

function clampPct(n: number): number {
    // A Decimal 0.4 and a Whole 40 both mean 40 %.
    const pct = n > 0 && n <= 1 && !Number.isInteger(n) ? n * 100 : n;
    return Math.max(0, Math.min(100, pct));
}

/** Record ids come as "{GUID}" from lookups and "guid" from the grid: compare them bare and lower case. */
export function normalId(id: string): string {
    return id.replace(/[{}]/g, "").toLowerCase();
}

export const ZOOMS: Zoom[] = ["day", "week", "month", "quarter"];
export const PX_PER_DAY: Record<Zoom, number> = { day: 36, week: 14, month: 4, quarter: 1.5 };

/** The days to draw: every task plus today, padded and snapped to whole weeks, months or quarters. */
export function span(tasks: Task[], today: number, zoom: Zoom): { from: number; to: number } {
    let lo = today;
    let hi = today + 1;
    for (const t of tasks) {
        lo = Math.min(lo, t.start);
        hi = Math.max(hi, t.end, t.start + 1);
    }
    const pad = { day: 7, week: 14, month: 45, quarter: 90 }[zoom];
    let from = Math.floor(lo) - pad;
    let to = Math.ceil(hi) + pad;
    if (zoom === "month" || zoom === "quarter") {
        const step = zoom === "month" ? 1 : 3;
        const a = parts(from);
        from = dayNum(a.y, a.m - (a.m % step), 1);
        const b = parts(to);
        to = dayNum(b.y, b.m - (b.m % step) + step, 1);
    } else {
        from -= (parts(from).wd + 6) % 7; // back to Monday
        to += (7 - ((parts(to).wd + 6) % 7)) % 7;
    }
    return { from, to };
}

export interface Tick {
    start: number;
    end: number;
    label: string;
    title?: string;
}

/** ISO 8601 week number of a day. */
export function isoWeek(day: number): number {
    const thursday = Math.floor(day) - ((parts(day).wd + 6) % 7) + 3;
    const jan1 = dayNum(parts(thursday).y, 0, 1);
    return Math.floor((thursday - jan1) / 7) + 1;
}

/** Header rows: a top band (months or years) and a bottom band (days, weeks or months). */
export function ticks(from: number, to: number, zoom: Zoom, locale?: string): { top: Tick[]; bottom: Tick[] } {
    const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, { ...o, timeZone: "UTC" });
    const monthYear = fmt({ month: "long", year: "numeric" });
    const monthShort = fmt({ month: "short" });
    const dayMonth = fmt({ day: "numeric", month: "short" });
    const date = (d: number) => new Date(d * MS_DAY);

    const months: Tick[] = [];
    for (let d = from; d < to; ) {
        const p = parts(d);
        const next = Math.min(dayNum(p.y, p.m + 1, 1), to);
        months.push({ start: d, end: next, label: zoom === "month" ? monthShort.format(date(d)) : monthYear.format(date(d)) });
        d = next;
    }
    if (zoom === "month" || zoom === "quarter") {
        const years: Tick[] = [];
        for (let d = from; d < to; ) {
            const y = parts(d).y;
            const next = Math.min(dayNum(y + 1, 0, 1), to);
            years.push({ start: d, end: next, label: String(y) });
            d = next;
        }
        if (zoom === "month") return { top: years, bottom: months };
        const quarters: Tick[] = [];
        for (let d = from; d < to; ) {
            const p = parts(d);
            const next = Math.min(dayNum(p.y, p.m - (p.m % 3) + 3, 1), to);
            quarters.push({ start: d, end: next, label: "Q" + (Math.floor(p.m / 3) + 1), title: `${monthShort.format(date(d))} – ${monthShort.format(date(next - 1))}` });
            d = next;
        }
        return { top: years, bottom: quarters };
    }
    const bottom: Tick[] = [];
    if (zoom === "day") {
        const weekday = fmt({ weekday: "narrow" });
        for (let d = from; d < to; d++) {
            bottom.push({ start: d, end: d + 1, label: String(parts(d).d), title: weekday.format(date(d)) });
        }
    } else {
        for (let d = from; d < to; d += 7) {
            bottom.push({ start: d, end: Math.min(d + 7, to), label: dayMonth.format(date(d)), title: "W" + isoWeek(d) });
        }
    }
    return { top: months, bottom };
}

/** Where a task would land after dragging it by `delta` whole days. */
export function moved(t: Task, delta: number, mode: DragMode, kind: { start: Kind; end?: Kind }): { start: number; end: number } {
    if (t.milestone || mode === "move") return { start: t.start + delta, end: t.end + delta };
    // A date only task can't shrink below one day; a timed task can shrink to nothing.
    const min = kind.start === "dateonly" || kind.end === "dateonly" ? 1 : 0;
    if (mode === "start") return { start: Math.min(t.start + delta, t.end - min), end: t.end };
    return { start: t.start, end: Math.max(t.end + delta, t.start + min) };
}

/** The value to send to the Web API for a column moved by whole days (0 days: the value as it is, for Undo). */
export function shifted(original: unknown, kind: Kind, days: number, offsetMin: number): string | undefined {
    if (kind === "dateonly") {
        const d = dayOf(original, kind, offsetMin);
        if (d === undefined) return undefined;
        const p = parts(d + days);
        return `${p.y}-${pad2(p.m + 1)}-${pad2(p.d)}`;
    }
    const v = original instanceof Date ? original : new Date(String(original));
    return new Date(v.getTime() + days * MS_DAY).toISOString().replace(/\.000Z$/, "Z");
}

function pad2(n: number): string {
    return n < 10 ? "0" + n : String(n);
}

/** Tasks in the order a Gantt reads: by start, then by end; ties keep the view's order. */
export function byStart(tasks: Task[]): Task[] {
    return tasks
        .map((t, i) => ({ t, i }))
        .sort((a, b) => a.t.start - b.t.start || a.t.end - b.t.end || a.i - b.i)
        .map((x) => x.t);
}

/** Groups by their earliest task, so the chart runs top left to bottom right. */
export function groupOrder(tasks: Task[]): string[] {
    const first = new Map<string, number>();
    for (const t of tasks) if (t.group && !(first.get(t.group)! <= t.start)) first.set(t.group, t.start);
    return [...first.keys()].sort((a, b) => first.get(a)! - first.get(b)! || a.localeCompare(b));
}

/** A length people read at a glance: whole days for dates, days and hours for times. */
export function duration(t: { start: number; end: number }, timed: boolean): { days: number; hours: number } {
    if (!timed) return { days: Math.round(t.end - t.start), hours: 0 };
    const h = Math.round((t.end - t.start) * 48) / 2; // to the half hour
    const days = h >= 24 ? Math.floor(h / 24) : 0;
    return { days, hours: h - days * 24 };
}

/** First start and last end of the tasks (today if there are none). */
export function bounds(tasks: Task[], today: number): { lo: number; hi: number } {
    if (!tasks.length) return { lo: today, hi: today + 1 };
    let lo = Infinity;
    let hi = -Infinity;
    for (const t of tasks) {
        lo = Math.min(lo, t.start);
        hi = Math.max(hi, t.end, t.start + 1);
    }
    return { lo, hi };
}

/** The most detailed zoom that shows every task, with a day either side, in `width` pixels. */
export function fitZoom(tasks: Task[], today: number, width: number): Zoom {
    const { lo, hi } = bounds(tasks, today);
    for (const z of ZOOMS) if ((hi - lo + 2) * PX_PER_DAY[z] <= width) return z;
    return "quarter";
}

/** Behind schedule: its end has passed and it isn't done. Needs a Progress column to know "done". */
export function isLate(t: Task, today: number, hasProgress: boolean): boolean {
    if (!hasProgress || (t.progress ?? 0) >= 100) return false;
    return (t.milestone ? t.start : t.end) <= today;
}

export interface Link {
    from: string;
    to: string;
    /** The task starts before the one it waits for has finished. */
    clash: boolean;
}

/** Dependency arrows between the rows that are on the chart. Links to rows that aren't are left out. */
export function links(tasks: Task[]): Link[] {
    const byId = new Map(tasks.map((t) => [normalId(t.id), t]));
    const out: Link[] = [];
    for (const t of tasks) {
        for (const a of t.after ?? []) {
            const pred = byId.get(a);
            if (!pred || pred === t) continue;
            out.push({ from: pred.id, to: t.id, clash: t.start < pred.end - 1e-6 });
        }
    }
    return out;
}

/**
 * The SVG path of an arrow from the end of one bar (x1, y1) to the start of another (x2, y2).
 * Straight across and down when there is room; otherwise it steps back between the rows.
 */
export function elbow(x1: number, y1: number, x2: number, y2: number, rowH: number): string {
    const gap = 8;
    if (x2 - x1 >= gap * 2) return `M${x1},${y1} H${x1 + gap} V${y2} H${x2}`;
    const between = y2 + (y2 >= y1 ? -rowH / 2 : rowH / 2);
    return `M${x1},${y1} H${x1 + gap} V${between} H${x2 - gap} V${y2} H${x2}`;
}

/** Percent done from where the progress knob was dropped, snapped to 5 %. */
export function pctAt(offsetPx: number, widthPx: number): number {
    if (widthPx <= 0) return 0;
    return Math.max(0, Math.min(100, Math.round((offsetPx / widthPx) * 20) * 5));
}

/** Progress as the column stores it: Whole numbers as 0–100; decimals as 0–1 if that is how the rows hold them. */
export function progressValue(pct: number, wholeNumber: boolean, fractions: boolean): number {
    if (wholeNumber) return Math.round(pct);
    return fractions ? Math.round(pct) / 100 : Math.round(pct);
}

/** Rows whose name or group contains every word typed. */
export function matches(t: Task, query: string): boolean {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return true;
    const hay = `${t.name} ${t.group ?? ""}`.toLowerCase();
    return words.every((w) => hay.includes(w));
}
// --- editing ----------------------------------------------------------------------------------

/** A change waiting for Save. `after: null` removes the dependency. */
export interface Draft {
    name?: string;
    start?: number;
    end?: number;
    progress?: number;
    after?: string | null;
}

/** The task as it will be once its draft is saved. */
export function applyDraft(t: Task, d: Draft | undefined): Task {
    if (!d) return t;
    const start = d.start ?? t.start;
    const end = d.end ?? (t.noEnd ? start : t.end);
    return {
        ...t,
        name: d.name ?? t.name,
        start,
        end,
        milestone: d.end === undefined ? t.milestone && (t.noEnd || end <= start) : end <= start,
        noEnd: d.end === undefined ? t.noEnd : false,
        progress: d.progress ?? t.progress,
        after: d.after === undefined ? t.after : d.after === null ? undefined : [d.after],
        dirty: true,
    };
}

/** Drop the parts of a draft that are back to what is saved, so "3 unsaved changes" stays honest. */
export function trimDraft(saved: Task | undefined, d: Draft): Draft | undefined {
    if (!saved) return d;
    const out: Draft = {};
    if (d.name !== undefined && d.name !== saved.name) out.name = d.name;
    if (d.start !== undefined && Math.abs(d.start - saved.start) > 1e-6) out.start = d.start;
    if (d.end !== undefined && (saved.noEnd || Math.abs(d.end - saved.end) > 1e-6)) out.end = d.end;
    if (d.progress !== undefined && Math.round(d.progress) !== Math.round(saved.progress ?? -1)) out.progress = d.progress;
    if (d.after !== undefined && (d.after ?? undefined) !== saved.after?.[0]) out.after = d.after;
    return Object.keys(out).length ? out : undefined;
}

/** A day number as the Web API wants it: a plain date for date only (inclusive end), an instant for date and time. */
export function toWire(day: number, kind: Kind, offsetMin: number, isEnd: boolean): string {
    if (kind === "dateonly") {
        const p = parts(isEnd ? day - 1 : day);
        return `${p.y}-${pad2(p.m + 1)}-${pad2(p.d)}`;
    }
    return new Date(Math.round(day * MS_DAY - offsetMin * 60000)).toISOString().replace(/\.000Z$/, "Z");
}

/** A day number as an <input type="date"> or "datetime-local" value (wall clock). */
export function dayToInput(day: number, kind: Kind, isEnd: boolean): string {
    if (kind === "dateonly") {
        const p = parts(isEnd ? day - 1 : day);
        return `${p.y}-${pad2(p.m + 1)}-${pad2(p.d)}`;
    }
    return new Date(Math.round(day * MS_DAY)).toISOString().slice(0, 16);
}

/** The other way round. Undefined when the box is empty or not a date. */
export function inputToDay(value: string, kind: Kind, isEnd: boolean): number | undefined {
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/.exec(value.trim());
    if (!m) return undefined;
    const d = dayNum(+m[1], +m[2] - 1, +m[3]);
    if (kind === "dateonly") return isEnd ? d + 1 : d;
    return d + (+(m[4] ?? 0) * 60 + +(m[5] ?? 0)) / 1440;
}

/** Would making `to` wait for `from` close a loop (from already waits, directly or not, for to)? */
export function wouldLoop(tasks: Task[], from: string, to: string): boolean {
    const after = new Map(tasks.map((t) => [normalId(t.id), t.after ?? []]));
    const target = normalId(to);
    const seen = new Set<string>();
    const walk = [normalId(from)];
    while (walk.length) {
        const id = walk.pop()!;
        if (id === target) return true;
        if (seen.has(id)) continue;
        seen.add(id);
        walk.push(...(after.get(id) ?? []));
    }
    return false;
}

/** Days between the end of the task waited for and the start of the one waiting: above 0 is lag, below 0 is lead. */
export function gap(pred: Task, t: Task): number {
    return Math.round((t.start - pred.end) * 48) / 48;
}