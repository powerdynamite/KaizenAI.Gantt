import * as React from "react";
import {
    Button,
    FluentProvider,
    Input,
    Link,
    MessageBar,
    MessageBarActions,
    MessageBarBody,
    Spinner,
    Text,
    Theme,
    ToggleButton,
    Tooltip,
    makeStyles,
    tokens,
} from "@fluentui/react-components";
import { EditDialog } from "./EditDialog";
import { printChart } from "./print";
import { DragMode, Draft, Kind, PX_PER_DAY, Task, ZOOMS, Zoom, bounds, byStart, gap, duration, elbow, fitZoom, isLate, links, matches, moved, normalId, parts, pctAt, span, ticks } from "./gantt";

export interface Notice {
    intent: "success" | "error" | "info";
    text: string;
    undo?: () => void;
}

export interface GanttProps {
    tasks: Task[];
    groups: string[];
    grouped: boolean;
    zoom: Zoom;
    /** Start in Fit: pick the zoom once the chart knows how wide it is. */
    startFit?: boolean;
    today: number;
    editable: boolean;
    hasProgress: boolean;
    progressEditable: boolean;
    linksEditable: boolean;
    canCreate: boolean;
    hasEnd: boolean;
    /** Unsaved changes waiting for Save. */
    changes: number;
    canUndo: boolean;
    canRedo: boolean;
    saving: boolean;
    /** For the printed page. */
    title: string;
    startKind: Kind;
    endKind?: Kind;
    loading: boolean;
    notes: string[];
    notice?: Notice;
    more?: string;
    height?: number;
    width?: number;
    theme: Theme;
    locale?: string;
    getString: (key: string) => string;
    onZoom: (z: Zoom) => void;
    onOpen: (id: string) => void;
    onCommit: (id: string, mode: DragMode, days: number) => void;
    onProgress: (id: string, pct: number) => void;
    onEdit: (id: string, d: Draft) => void;
    onCreate: (d: Draft) => void;
    onRemoveNew: (id: string) => void;
    onLink: (from: string, to: string) => void;
    onUnlink: (to: string) => void;
    onUndo: () => void;
    onRedo: () => void;
    onDiscard: () => void;
    onSave: () => void;
    onDismiss: () => void;
    onLoadMore: () => void;
}

const NAME_W = 220;
const ROW_H = 34;
const HEAD_H = 52;
const MS_DAY = 86400000;
const KEY_SAVE_DELAY = 700;

const PALETTE = ["Blue", "Teal", "Purple", "Marigold", "Berry", "Forest", "DarkOrange", "Lavender", "Pink", "Steel"] as const;
type Tok = keyof typeof tokens;
function colours(i: number): { bg: string; border: string; fg: string } {
    const n = PALETTE[i % PALETTE.length];
    return {
        bg: tokens[`colorPalette${n}Background2` as Tok],
        border: tokens[`colorPalette${n}BorderActive` as Tok],
        fg: tokens[`colorPalette${n}Foreground2` as Tok],
    };
}

const useStyles = makeStyles({
    root: { display: "flex", flexDirection: "column", gap: "8px", minHeight: "240px", minWidth: 0, backgroundColor: tokens.colorNeutralBackground1 },
    toolbar: { display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap", flexShrink: 0 },
    zoom: { display: "flex", gap: "2px" },
    search: { width: "180px" },
    legend: { display: "flex", gap: "12px", flexWrap: "wrap", marginLeft: "auto", alignItems: "center" },
    chip: { display: "inline-flex", alignItems: "center", gap: "6px", fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground2 },
    swatch: { width: "12px", height: "12px", borderRadius: tokens.borderRadiusSmall },
    scroller: { position: "relative", overflow: "auto", flexGrow: 1, minWidth: 0, outlineStyle: "none" },
    head: { position: "sticky", top: 0, zIndex: 3, backgroundColor: tokens.colorNeutralBackground2, display: "flex" },
    corner: {
        position: "sticky",
        left: 0,
        zIndex: 4,
        width: `${NAME_W}px`,
        flexShrink: 0,
        display: "flex",
        alignItems: "flex-end",
        padding: "0 8px 6px",
        boxSizing: "border-box",
        fontWeight: tokens.fontWeightSemibold,
        backgroundColor: tokens.colorNeutralBackground2,
    },
    band: { position: "relative", height: "26px" },
    tick: {
        position: "absolute",
        top: 0,
        bottom: 0,
        display: "flex",
        alignItems: "center",
        overflow: "hidden",
        whiteSpace: "nowrap",
        boxSizing: "border-box",
        paddingLeft: "4px",
        fontSize: tokens.fontSizeBase200,
        color: tokens.colorNeutralForeground2,
    },
    row: { display: "flex", height: `${ROW_H}px`, position: "relative" },
    name: {
        position: "sticky",
        left: 0,
        zIndex: 2,
        width: `${NAME_W}px`,
        flexShrink: 0,
        boxSizing: "border-box",
        padding: "0 8px",
        display: "flex",
        alignItems: "center",
        backgroundColor: tokens.colorNeutralBackground1,
        overflow: "hidden",
        whiteSpace: "nowrap",
        textOverflow: "ellipsis",
    },
    nameText: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
    groupName: { fontWeight: tokens.fontWeightSemibold, backgroundColor: tokens.colorNeutralBackground2, padding: 0 },
    groupButton: { justifyContent: "flex-start", width: "100%", height: "100%", minWidth: 0, fontWeight: tokens.fontWeightSemibold, paddingLeft: "4px" },
    chevron: { width: "16px", height: "16px", flexShrink: 0, transitionProperty: "transform", transitionDuration: tokens.durationFast },
    lane: { position: "relative", flexGrow: 1 },
    bar: {
        position: "absolute",
        top: "6px",
        height: `${ROW_H - 12}px`,
        boxSizing: "border-box",
        borderRadius: tokens.borderRadiusMedium,
        display: "flex",
        alignItems: "center",
        overflow: "hidden",
        whiteSpace: "nowrap",
        fontSize: tokens.fontSizeBase200,
        cursor: "pointer",
        outlineStyle: "none",
        touchAction: "none",
        userSelect: "none",
    },
    barText: { padding: "0 8px", overflow: "hidden", textOverflow: "ellipsis", pointerEvents: "none" },
    outside: {
        position: "absolute",
        top: 0,
        height: `${ROW_H}px`,
        display: "flex",
        alignItems: "center",
        gap: "6px",
        whiteSpace: "nowrap",
        fontSize: tokens.fontSizeBase200,
        color: tokens.colorNeutralForeground2,
        pointerEvents: "none",
    },
    lateTag: {
        fontSize: tokens.fontSizeBase100,
        fontWeight: tokens.fontWeightSemibold,
        color: tokens.colorPaletteRedForeground1,
        textTransform: "uppercase",
    },
    progress: { position: "absolute", left: 0, bottom: 0, height: "4px", pointerEvents: "none" },
    knob: {
        position: "absolute",
        bottom: "-1px",
        width: "10px",
        height: "10px",
        marginLeft: "-5px",
        borderRadius: "50%",
        boxSizing: "border-box",
        backgroundColor: tokens.colorNeutralBackground1,
        cursor: "ew-resize",
        zIndex: 1,
    },
    handle: { position: "absolute", top: 0, bottom: 0, width: "8px", cursor: "ew-resize" },
    linkDot: {
        position: "absolute",
        top: "50%",
        width: "12px",
        height: "12px",
        marginTop: "-6px",
        boxSizing: "border-box",
        ":hover": { transform: "scale(1.3)" },
        "::before": { content: "\"\"", position: "absolute", top: "-8px", right: "-10px", bottom: "-8px", left: "0px", borderRadius: "50%" },
        borderRadius: "50%",
        backgroundColor: tokens.colorNeutralBackground1,
        cursor: "crosshair",
        zIndex: 3,
        touchAction: "none",
    },
    saveBar: { display: "flex", alignItems: "center", gap: "6px", marginLeft: "auto" },
    unsaved: { color: tokens.colorPaletteMarigoldForeground2, fontWeight: tokens.fontWeightSemibold, fontSize: tokens.fontSizeBase200 },
    unlink: {
        position: "absolute",
        zIndex: 6,
        display: "flex",
        alignItems: "center",
        gap: "4px",
        padding: "2px 4px 2px 8px",
        borderRadius: tokens.borderRadiusMedium,
        backgroundColor: tokens.colorNeutralBackground1,
        boxShadow: tokens.shadow8,
        fontSize: tokens.fontSizeBase200,
        whiteSpace: "nowrap",
        transform: "translate(-50%, -50%)",
    },
    diamond: {
        position: "absolute",
        top: `${ROW_H / 2 - 8}px`,
        width: "16px",
        height: "16px",
        boxSizing: "border-box",
        transform: "rotate(45deg)",
        borderRadius: "2px",
        cursor: "pointer",
        outlineStyle: "none",
        touchAction: "none",
    },
    summary: { position: "absolute", top: `${ROW_H / 2 - 3}px`, height: "6px", borderRadius: "3px", opacity: 0.6 },
    today: { position: "absolute", top: 0, bottom: 0, width: "2px", backgroundColor: tokens.colorPaletteRedBorderActive, zIndex: 1, pointerEvents: "none" },
    line: { position: "absolute", top: 0, bottom: 0, width: "1px", backgroundColor: tokens.colorNeutralStroke3, pointerEvents: "none" },
    drag: {
        position: "absolute",
        top: "-2px",
        zIndex: 5,
        padding: "2px 6px",
        borderRadius: tokens.borderRadiusSmall,
        backgroundColor: tokens.colorNeutralForeground1,
        color: tokens.colorNeutralBackground1,
        fontSize: tokens.fontSizeBase100,
        whiteSpace: "nowrap",
        pointerEvents: "none",
        transform: "translateY(-100%)",
    },
    card: {
        position: "absolute",
        zIndex: 6,
        minWidth: "200px",
        maxWidth: "320px",
        padding: "10px 12px",
        borderRadius: tokens.borderRadiusMedium,
        backgroundColor: tokens.colorNeutralBackground1,
        boxShadow: tokens.shadow16,
        display: "flex",
        flexDirection: "column",
        gap: "2px",
        fontSize: tokens.fontSizeBase200,
        color: tokens.colorNeutralForeground2,
        pointerEvents: "none",
        whiteSpace: "normal",
    },
    cardTitle: { fontWeight: tokens.fontWeightSemibold, color: tokens.colorNeutralForeground1, fontSize: tokens.fontSizeBase300 },
    footer: { display: "flex", flexDirection: "column", gap: "2px", color: tokens.colorNeutralForeground3, fontSize: tokens.fontSizeBase200 },
    center: { display: "flex", alignItems: "center", justifyContent: "center", padding: "24px" },
});

interface Drag {
    id: string;
    mode: DragMode | "progress";
    days: number;
    pct?: number;
    x0?: number;
    /** For the progress knob: where the bar is on screen. */
    barLeft?: number;
    barWidth?: number;
    moved?: boolean;
    keys?: boolean;
}

type TaskLine = { kind: "task"; task: Task; colour: number };
type GroupLine = { kind: "group"; key: string; name: string; colour: number; start?: number; end?: number; count: number; open: boolean };
type Line = GroupLine | TaskLine;

const Chevron: React.FC<{ open: boolean; className: string }> = ({ open, className }) => (
    <svg className={className} viewBox="0 0 16 16" aria-hidden="true" style={{ transform: open ? "rotate(90deg)" : undefined }}>
        <path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
);
const PlusIcon: React.FC = () => (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
        <path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
);

const PrintIcon: React.FC = () => (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.2">
        <path d="M4.5 6V2.5h7V6M4.5 11.5h-2v-5h11v5h-2" />
        <path d="M4.5 9.5h7v4h-7z" />
    </svg>
);

const UndoIcon: React.FC<{ flip?: boolean }> = ({ flip }) => (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" style={flip ? { transform: "scaleX(-1)" } : undefined}>
        <path d="M5.5 4 2.5 7l3 3" />
        <path d="M2.5 7h7a4 4 0 0 1 0 8H7" />
    </svg>
);

const SearchIcon: React.FC = () => (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
        <circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path d="m10.5 10.5 3.5 3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
);

let instances = 0;

export const GanttView: React.FC<GanttProps> = (p) => {
    const st = useStyles();
    const s = p.getString;
    const px = PX_PER_DAY[p.zoom];
    const scroller = React.useRef<HTMLDivElement>(null);
    const [drag, setDrag] = React.useState<Drag>();
    const dragRef = React.useRef<Drag>();
    dragRef.current = drag;
    const keyTimer = React.useRef<number>();
    const [focusId, setFocusId] = React.useState<string>();
    const [hoverId, setHoverId] = React.useState<string>();
    // Hover ends a moment after the pointer leaves, so it can cross the gap from a bar to its link dot.
    const hoverTimer = React.useRef<number>();
    const hoverIn = (id: string) => {
        window.clearTimeout(hoverTimer.current);
        setHoverId(id);
    };
    const hoverOut = (id: string) => {
        window.clearTimeout(hoverTimer.current);
        hoverTimer.current = window.setTimeout(() => setHoverId((h) => (h === id ? undefined : h)), 450);
    };
    React.useEffect(() => () => window.clearTimeout(hoverTimer.current), []);
    const [query, setQuery] = React.useState("");
    const [closed, setClosed] = React.useState<Set<string>>(() => new Set());
    const centre = React.useRef<number>();
    const toStart = React.useRef<number>();
    const placed = React.useRef(false);
    const uid = React.useMemo(() => `kai-gantt-${++instances}`, []);
    const rootRef = React.useRef<HTMLDivElement>(null);
    const chartRef = React.useRef<HTMLDivElement>(null);
    const svgRef = React.useRef<SVGSVGElement>(null);
    /** The edit panel: a task id, "+" for a new task, or closed. */
    const [editing, setEditing] = React.useState<string>();
    /** A dependency line being drawn from a bar end to the pointer. */
    const [linking, setLinking] = React.useState<{ from: string; x: number; y: number; over?: string }>();
    const [picked, setPicked] = React.useState<{ from: string; to: string }>();

    const { from, to } = React.useMemo(() => span(p.tasks, p.today, p.zoom), [p.tasks, p.today, p.zoom]);
    const head = React.useMemo(() => ticks(from, to, p.zoom, p.locale), [from, to, p.zoom, p.locale]);
    const width = (to - from) * px;
    const x = (day: number) => (day - from) * px;

    const fmtDay = React.useMemo(() => new Intl.DateTimeFormat(p.locale, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }), [p.locale]);
    const fmtTime = React.useMemo(
        () => new Intl.DateTimeFormat(p.locale, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "UTC" }),
        [p.locale],
    );
    const timed = p.startKind === "datetime";
    const show = (day: number) => (timed ? fmtTime : fmtDay).format(new Date(day * MS_DAY));
    // A date only end is exclusive inside the chart (3 Dec runs to 4.0); people expect to read "to 3 Dec".
    const showEnd = (day: number) => (p.endKind === "datetime" ? fmtTime : fmtDay).format(new Date((p.endKind === "datetime" ? day : day - 1) * MS_DAY));
    const count = (key: string, n: number) => (n === 1 ? s(key + "_One") : s(key + "_Many").replace("{0}", String(n)));
    const days = (t: { start: number; end: number }) => {
        const d = duration(t, timed);
        return [d.days ? count("Days", d.days) : "", d.hours ? count("Hours", d.hours) : ""].filter(Boolean).join(" ") || count("Hours", 0);
    };

    const byId = React.useMemo(() => new Map(p.tasks.map((t) => [normalId(t.id), t])), [p.tasks]);
    const afterNames = (t: Task) => (t.after ?? []).map((a) => byId.get(a)?.name).filter((n): n is string => !!n);
    const late = (t: Task) => isLate(t, p.today, p.hasProgress);

    const describe = (t: Task) => {
        const bits: string[] = [];
        if (t.milestone) bits.push(show(t.start));
        else bits.push(`${show(t.start)} – ${showEnd(t.end)}`, days(t));
        if (t.progress !== undefined) bits.push(s("Done").replace("{0}", String(Math.round(t.progress))));
        if (t.group) bits.push(t.group);
        const after = afterNames(t);
        if (after.length) bits.push(s("After").replace("{0}", after.join(", ")));
        if (late(t)) bits.push(s("Late_Label"));
        return t.milestone
            ? s("Milestone_Label").replace("{0}", t.name).replace("{1}", bits.join(", "))
            : s("Bar_Label").replace("{0}", t.name).replace("{1}", bits.join(", "));
    };

    // Rows in display order: by start date, under group headers when a Group column is set. Search hides rows; closed groups fold.
    const shown = React.useMemo(() => byStart(p.tasks).filter((t) => matches(t, query)), [p.tasks, query]);
    const lines = React.useMemo<Line[]>(() => {
        if (!p.grouped) return shown.map((task) => ({ kind: "task", task, colour: 0 }));
        const out: Line[] = [];
        [...p.groups, ""].forEach((g, gi) => {
            const members = shown.filter((t) => (t.group ?? "") === g);
            if (!members.length) return;
            const open = !closed.has(g);
            out.push({
                kind: "group",
                key: g,
                name: g || s("No_Group"),
                colour: gi,
                count: members.length,
                open,
                start: Math.min(...members.map((t) => t.start)),
                end: Math.max(...members.map((t) => Math.max(t.end, t.start))),
            });
            if (open) for (const task of members) out.push({ kind: "task", task, colour: gi });
        });
        return out;
    }, [shown, p.groups, p.grouped, closed]);
    const order = lines.filter((l): l is TaskLine => l.kind === "task").map((l) => l.task.id);
    const rowOf = new Map<string, number>();
    lines.forEach((l, i) => l.kind === "task" && rowOf.set(l.task.id, i));
    const arrows = React.useMemo(() => links(p.tasks), [p.tasks]);
    const clashes = arrows.filter((a) => a.clash).length;
    const hasNext = new Set(arrows.map((a) => a.from));

    // Scroll so today (or the zoom's old centre) sits a third of the way in.
    const scrollTo = (day: number, at = 1 / 3) => {
        const el = scroller.current;
        if (!el) return;
        el.scrollLeft = Math.max(0, x(day) - (el.clientWidth - NAME_W) * at);
    };
    React.useLayoutEffect(() => {
        if (toStart.current !== undefined) {
            scrollTo(toStart.current - 1, 0);
            toStart.current = undefined;
        } else if (centre.current !== undefined) {
            scrollTo(centre.current, 0.5);
            centre.current = undefined;
        } else if (!placed.current && p.tasks.length) {
            placed.current = true;
            if (p.startFit) fit();
            else scrollTo(p.today);
        }
    });
    const changeZoom = (z: Zoom) => {
        const el = scroller.current;
        if (el) centre.current = from + (el.scrollLeft + (el.clientWidth - NAME_W) / 2) / px;
        p.onZoom(z);
    };
    const fit = () => {
        const room = (scroller.current?.clientWidth ?? 900) - NAME_W - 4;
        const z = fitZoom(p.tasks, p.today, room);
        toStart.current = bounds(p.tasks, p.today).lo;
        if (z === p.zoom) scrollTo(toStart.current - 1, 0);
        p.onZoom(z);
    };

    // --- dragging ------------------------------------------------------------------------------
    const start = (e: React.PointerEvent, id: string, mode: DragMode | "progress") => {
        if (e.button !== 0) return;
        e.stopPropagation();
        (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
        setFocusId(id);
        setHoverId(undefined);
        const d: Drag = { id, mode, days: 0, x0: e.clientX, moved: false };
        if (mode === "progress") {
            const bar = (e.currentTarget as HTMLElement).parentElement!.getBoundingClientRect();
            d.barLeft = bar.left;
            d.barWidth = bar.width;
            d.pct = pctAt(e.clientX - bar.left, bar.width);
        }
        setDrag(d);
    };
    const move = (e: React.PointerEvent) => {
        const d = dragRef.current;
        if (!d || d.x0 === undefined) return;
        const dx = e.clientX - d.x0;
        const isMove = d.moved || Math.abs(dx) > 4;
        if (d.mode === "progress") {
            const pct = pctAt(e.clientX - (d.barLeft ?? 0), d.barWidth ?? 1);
            if (isMove !== d.moved || pct !== d.pct) setDrag({ ...d, moved: isMove, pct });
            return;
        }
        if (!p.editable) return;
        const n = Math.round(dx / px);
        if (isMove !== d.moved || n !== d.days) setDrag({ ...d, moved: isMove, days: n });
    };
    const end = (e: React.PointerEvent) => {
        const d = dragRef.current;
        if (!d || d.x0 === undefined) return;
        e.stopPropagation();
        setDrag(undefined);
        if (d.mode === "progress") {
            const t = p.tasks.find((x) => x.id === d.id);
            if (d.pct !== undefined && Math.round(t?.progress ?? -1) !== d.pct) p.onProgress(d.id, d.pct);
        } else if (!d.moved) openEditor(d.id);
        else if (d.days) p.onCommit(d.id, d.mode, d.days);
    };

    // --- editing, linking ----------------------------------------------------------------------
    const canEdit = p.editable || p.progressEditable || p.linksEditable;
    const openEditor = (id: string) => {
        setPicked(undefined);
        if (canEdit) setEditing(id);
        else p.onOpen(id);
    };
    type Pt = { clientX: number; clientY: number };
    const chartPoint = (e: Pt) => {
        const r = chartRef.current?.getBoundingClientRect();
        return { x: e.clientX - (r?.left ?? 0), y: e.clientY - (r?.top ?? 0) };
    };
    const barUnder = (e: Pt) => {
        const el = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-bar]");
        return el?.dataset.bar;
    };
    const linkStart = (e: React.PointerEvent, id: string) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        e.preventDefault();
        setHoverId(undefined);
        setPicked(undefined);
        setLinking({ from: id, ...chartPoint(e) });
    };
    const linkingRef = React.useRef(linking);
    linkingRef.current = linking;
    React.useEffect(() => {
        if (!linking) return undefined;
        const move = (e: PointerEvent) => {
            const l = linkingRef.current;
            if (!l) return;
            const over = barUnder(e);
            setLinking({ ...l, ...chartPoint(e), over: over && over !== l.from ? over : undefined });
        };
        const up = (e: PointerEvent) => {
            const l = linkingRef.current;
            setLinking(undefined);
            const to = barUnder(e);
            if (l && to && to !== l.from) p.onLink(l.from, to);
        };
        const key = (e: KeyboardEvent) => e.key === "Escape" && setLinking(undefined);
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
        window.addEventListener("pointercancel", up);
        window.addEventListener("keydown", key);
        return () => {
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", up);
            window.removeEventListener("pointercancel", up);
            window.removeEventListener("keydown", key);
        };
    }, [!!linking]);
    const onRootKey = (e: React.KeyboardEvent) => {
        if (editing) return;
        const ctrl = e.ctrlKey || e.metaKey;
        const k = e.key.toLowerCase();
        if (ctrl && k === "z" && !e.shiftKey) {
            e.preventDefault();
            p.onUndo();
        } else if (ctrl && (k === "y" || (k === "z" && e.shiftKey))) {
            e.preventDefault();
            p.onRedo();
        } else if (ctrl && k === "s") {
            // Keep the form's own Ctrl+S away while the chart has focus: this saves the chart.
            e.preventDefault();
            e.stopPropagation();
            p.onSave();
        } else if (picked && (e.key === "Delete" || e.key === "Backspace")) {
            e.preventDefault();
            p.onUnlink(picked.to);
            setPicked(undefined);
        } else if (picked && e.key === "Escape") {
            setPicked(undefined);
        }
    };
    const exportPdf = () => {
        const provider = rootRef.current?.parentElement;
        const chart = chartRef.current;
        if (!provider || !chart) return;
        const span = p.tasks.length ? `${show(Math.min(...p.tasks.map((t) => t.start)))} – ${showEnd(Math.max(...p.tasks.map((t) => t.end)))}` : "";
        const printed = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date());
        printChart(provider, chart, p.title, s("Print_Sub").replace("{0}", span).replace("{1}", printed));
    };

    // --- keyboard ------------------------------------------------------------------------------
    const flushKeys = () => {
        window.clearTimeout(keyTimer.current);
        const d = dragRef.current;
        if (!d?.keys) return;
        setDrag(undefined);
        if (d.mode === "progress") {
            if (d.pct !== undefined) p.onProgress(d.id, d.pct);
        } else if (d.days) p.onCommit(d.id, d.mode, d.days);
    };
    React.useEffect(() => () => window.clearTimeout(keyTimer.current), []);
    const focusBar = (id: string | undefined) => {
        if (!id) return;
        setFocusId(id);
        const el = scroller.current?.querySelector<HTMLElement>(`[data-bar="${CSS.escape(id)}"]`);
        el?.focus();
        if (el && scroller.current) {
            const sc = scroller.current;
            const left = el.offsetLeft;
            if (left < sc.scrollLeft || left > sc.scrollLeft + sc.clientWidth - NAME_W - 40) scrollTo(left / px + from);
        }
    };
    const later = () => {
        window.clearTimeout(keyTimer.current);
        keyTimer.current = window.setTimeout(flushKeys, KEY_SAVE_DELAY);
    };
    const onKey = (e: React.KeyboardEvent, t: Task) => {
        const i = order.indexOf(t.id);
        const d = dragRef.current;
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            flushKeys();
            focusBar(order[i + (e.key === "ArrowDown" ? 1 : -1)]);
        } else if (e.key === "Home" || e.key === "End") {
            e.preventDefault();
            flushKeys();
            focusBar(order[e.key === "Home" ? 0 : order.length - 1]);
        } else if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            flushKeys();
            openEditor(t.id);
        } else if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && (e.ctrlKey || e.metaKey) && p.progressEditable && !t.milestone) {
            e.preventDefault();
            const step = e.key === "ArrowRight" ? 10 : -10;
            if (d?.keys && (d.id !== t.id || d.mode !== "progress")) flushKeys();
            const base = d?.keys && d.id === t.id && d.mode === "progress" ? d.pct ?? 0 : Math.round(t.progress ?? 0);
            setDrag({ id: t.id, mode: "progress", days: 0, pct: Math.max(0, Math.min(100, Math.round((base + step) / 10) * 10)), keys: true });
            later();
        } else if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && p.editable) {
            e.preventDefault();
            const step = e.key === "ArrowRight" ? 1 : -1;
            const mode: DragMode = e.shiftKey && !t.milestone ? "end" : "move";
            const n = d?.keys && d.id === t.id && d.mode === mode ? d.days + step : step;
            if (d?.keys && (d.id !== t.id || d.mode !== mode)) flushKeys();
            setDrag({ id: t.id, mode, days: n, keys: true });
            later();
        } else if (e.key === "Escape" && d) {
            window.clearTimeout(keyTimer.current);
            setDrag(undefined);
        }
    };

    const kinds = { start: p.startKind, end: p.endKind };
    const firstFocusable = focusId && order.includes(focusId) ? focusId : order[0];

    /** Where a task is drawn right now: dragged, nudged with keys, or as saved. */
    const place = (t: Task): Task => {
        if (!drag || drag.id !== t.id) return t;
        if (drag.mode === "progress") return drag.pct === undefined ? t : { ...t, progress: drag.pct };
        return drag.keys || drag.moved ? { ...t, ...moved(t, drag.days, drag.mode, kinds) } : t;
    };

    /** "Starts 2 days after X ends" (lag), "… before X ends" (lead), or "Starts as X ends". */
    const lagText = (pred: Task, t: Task) => {
        const g = gap(pred, t);
        const n = Math.abs(timed ? Math.round(g * 48) / 2 : Math.round(g));
        if (n === 0) return s("Lag_None").replace("{0}", pred.name);
        const amount = timed ? count("Hours", n) : count("Days", n);
        return (g > 0 ? s("Lag_After") : s("Lead_Before")).replace("{0}", amount).replace("{1}", pred.name);
    };
    const lagLine = (t: Task) => {
        const pred = t.after?.[0] ? p.tasks.find((x) => normalId(x.id) === t.after![0]) : undefined;
        return pred ? lagText(pred, t) : "";
    };

    const card = (t: Task, left: number, row: number) => {
        const below = row < lines.length - 4;
        const after = afterNames(t);
        return (
            <div data-print-hide="" className={st.card} style={{ left: `${Math.max(0, left)}px`, top: below ? `${ROW_H - 2}px` : undefined, bottom: below ? undefined : `${ROW_H - 2}px` }} aria-hidden="true">
                <span className={st.cardTitle}>{t.name}</span>
                <span>{t.milestone ? show(t.start) : `${show(t.start)} – ${showEnd(t.end)}`}</span>
                {!t.milestone && <span>{days(t)}</span>}
                {t.progress !== undefined && <span>{s("Done").replace("{0}", String(Math.round(t.progress)))}</span>}
                {t.group && <span>{t.group}</span>}
                {after.length > 0 && <span>{s("After").replace("{0}", after.join(", "))}</span>}
                {lagLine(t) && <span>{lagLine(t)}</span>}
                {t.dirty && <span className={st.unsaved}>{t.isNew ? s("Not_Saved_New") : s("Not_Saved")}</span>}
                {late(t) && <span className={st.lateTag}>{s("Late")}</span>}
            </div>
        );
    };

    const bar = (t0: Task, colour: number, row: number) => {
        const c = p.grouped ? colours(colour) : colours(0);
        const t = place(t0);
        const live = t !== t0;
        const left = x(t.start);
        const w = Math.max((t.end - t.start) * px, 6);
        const label = describe(t);
        const isLateNow = late(t);
        const common = {
            "data-bar": t.id,
            role: "button",
            tabIndex: t.id === firstFocusable ? 0 : -1,
            "aria-label": label,
            onKeyDown: (e: React.KeyboardEvent) => onKey(e, t0),
            onBlur: flushKeys,
            onFocus: () => setFocusId(t.id),
            onPointerDown: (e: React.PointerEvent) => start(e, t.id, "move"),
            onPointerMove: move,
            onPointerUp: end,
            onPointerCancel: () => setDrag(undefined),
            onPointerEnter: () => !dragRef.current && hoverIn(t.id),
            onPointerLeave: () => hoverOut(t.id),
            onDoubleClick: () => openEditor(t.id),
        };
        const outline = t.dirty ? { outline: `2px dashed ${tokens.colorPaletteMarigoldBorderActive}`, outlineOffset: "2px" } : {};
        const isTarget = linking?.over === t.id;
        const linkDot = p.linksEditable && !drag && !linking && hoverId === t.id && (
            <span
                data-print-hide=""
                className={st.linkDot}
                title={s("Link_Dot")}
                style={{ left: `${(t.milestone ? left + 8 : left + Math.max((t.end - t.start) * px, 6)) + 1}px`, border: `2px solid ${c.border}`, pointerEvents: "auto" }}
                onPointerDown={(e) => linkStart(e, t.id)}
                onPointerEnter={() => hoverIn(t.id)}
                onPointerLeave={() => hoverOut(t.id)}
            />
        );
        const ring = focusId === t.id ? `0 0 0 2px ${tokens.colorStrokeFocus2}` : undefined;
        const lateRing = isLateNow ? `0 0 0 2px ${tokens.colorPaletteRedBorderActive}` : undefined;
        const targetRing = isTarget ? `0 0 0 3px ${tokens.colorBrandStroke1}` : undefined;
        const shadow = [ring, lateRing, targetRing].filter(Boolean).join(", ") || undefined;
        const moving = live && drag?.mode !== "progress" && (drag?.days ?? 0) !== 0;
        const tip = moving ? `${show(t.start)}${t.milestone ? "" : " – " + showEnd(t.end)}` : undefined;
        const hovering = hoverId === t.id && !drag;
        const tag = isLateNow ? <span className={st.lateTag}>{s("Late")}</span> : null;
        if (t.milestone) {
            return (
                <>
                    <div {...common} className={st.diamond} style={{ left: `${left - 8}px`, backgroundColor: c.border, border: `2px solid ${c.border}`, boxShadow: shadow, pointerEvents: "auto", ...outline }} />
                    {linkDot}
                    <span className={st.outside} style={{ left: `${left + 14}px` }}>
                        {t.name}
                        {tag}
                    </span>
                    {tip && <span data-print-hide="" className={st.drag} style={{ left: `${left - 8}px`, top: "6px" }}>{tip}</span>}
                    {hovering && card(t, left - 8, row)}
                </>
            );
        }
        // Names go inside the bar when they fit, beside it when they don't.
        const inside = w >= t.name.length * 6.6 + 18;
        const showKnob = p.progressEditable && (hovering || focusId === t.id || (drag?.id === t.id && drag.mode === "progress"));
        return (
            <>
                <div
                    {...common}
                    className={st.bar}
                    style={{
                        left: `${left}px`,
                        width: `${w}px`,
                        backgroundColor: c.bg,
                        color: c.fg,
                        border: `1px solid ${c.border}`,
                        opacity: moving ? 0.85 : 1,
                        boxShadow: shadow,
                        overflow: showKnob ? "visible" : undefined,
                        pointerEvents: "auto",
                        ...outline,
                    }}
                >
                    {inside && <span className={st.barText}>{t.name}</span>}
                    {t.progress !== undefined && (
                        <span className={st.progress} style={{ width: `${t.progress}%`, backgroundColor: c.border, borderBottomLeftRadius: "4px" }} />
                    )}
                    {p.editable && (
                        <>
                            <span data-print-hide="" className={st.handle} style={{ left: 0 }} onPointerDown={(e) => start(e, t.id, "start")} onPointerMove={move} onPointerUp={end} />
                            <span data-print-hide="" className={st.handle} style={{ right: 0 }} onPointerDown={(e) => start(e, t.id, "end")} onPointerMove={move} onPointerUp={end} />
                        </>
                    )}
                    {showKnob && (
                        <span
                            data-print-hide=""
                            className={st.knob}
                            title={s("Progress_Knob")}
                            style={{ left: `${t.progress ?? 0}%`, border: `2px solid ${c.border}` }}
                            onPointerDown={(e) => start(e, t.id, "progress")}
                            onPointerMove={move}
                            onPointerUp={end}
                        />
                    )}
                </div>
                {linkDot}
                {(!inside || tag) && (
                    // Leave room for a dependency arrow leaving the bar end before the name starts.
                    <span className={st.outside} style={{ left: `${left + w + (hasNext.has(t.id) || p.linksEditable ? 20 : 6)}px` }}>
                        {!inside && t.name}
                        {tag}
                    </span>
                )}
                {tip && (
                    <span data-print-hide="" className={st.drag} style={{ left: `${left}px`, top: "6px" }}>
                        {tip} ({days(t)})
                    </span>
                )}
                {drag?.id === t.id && drag.mode === "progress" && drag.pct !== undefined && (
                    <span data-print-hide="" className={st.drag} style={{ left: `${left + (w * drag.pct) / 100 - 14}px`, top: "6px" }}>
                        {drag.pct}%
                    </span>
                )}
                {hovering && card(t, left, row)}
            </>
        );
    };

    // Dependency arrows, drawn behind the bars, following a bar while it is dragged.
    const arrowLayer = () => {
        const drawn = arrows
            .map((a) => {
                const fromRow = rowOf.get(a.from);
                const toRow = rowOf.get(a.to);
                const ft = p.tasks.find((t) => t.id === a.from);
                const tt = p.tasks.find((t) => t.id === a.to);
                if (fromRow === undefined || toRow === undefined || !ft || !tt) return undefined;
                const f = place(ft);
                const t = place(tt);
                const clash = t.start < f.end - 1e-6;
                const x1 = f.milestone ? x(f.start) + 8 : x(f.end);
                const x2 = t.milestone ? x(t.start) - 9 : x(t.start);
                const y1 = fromRow * ROW_H + ROW_H / 2;
                const y2 = toRow * ROW_H + ROW_H / 2;
                const d = elbow(x1, y1, x2, y2, ROW_H);
                const isPicked = picked?.from === a.from && picked.to === a.to;
                return { key: a.from + a.to, from: a.from, to: a.to, d, clash, isPicked, mid: { x: (x1 + x2) / 2, y: (y1 + y2) / 2 }, text: lagText(f, t), names: [f.name, t.name] };
            })
            .filter((a): a is NonNullable<typeof a> => !!a);
        const sel = drawn.find((a) => a.isPicked);
        const colourOf = (a: (typeof drawn)[number]) => (a.isPicked ? tokens.colorBrandStroke1 : a.clash ? tokens.colorPaletteRedBorderActive : tokens.colorNeutralForeground3);
        return (
            <>
                {drawn.length > 0 && (
                    <svg
                        width={width}
                        height={lines.length * ROW_H}
                        style={{ position: "absolute", left: `${NAME_W}px`, top: `${HEAD_H}px`, zIndex: 0, pointerEvents: "none", overflow: "visible" }}
                    >
                        <defs>
                            {["ok", "clash", "picked"].map((k) => (
                                <marker key={k} id={`${uid}-${k}`} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
                                    <path
                                        d="M0,0 L8,4 L0,8 z"
                                        fill={k === "ok" ? tokens.colorNeutralForeground3 : k === "clash" ? tokens.colorPaletteRedBorderActive : tokens.colorBrandStroke1}
                                    />
                                </marker>
                            ))}
                        </defs>
                        {drawn.map((a) => (
                            <g key={a.key}>
                                <path
                                    d={a.d}
                                    fill="none"
                                    stroke={colourOf(a)}
                                    strokeWidth={a.isPicked ? 2.5 : a.clash ? 1.75 : 1.25}
                                    strokeDasharray={a.clash && !a.isPicked ? "4 3" : undefined}
                                    markerEnd={`url(#${uid}-${a.isPicked ? "picked" : a.clash ? "clash" : "ok"})`}
                                />
                                {/* A wide, invisible line that is easy to click. */}
                                <path
                                    data-print-hide=""
                                    d={a.d}
                                    fill="none"
                                    stroke="transparent"
                                    strokeWidth={10}
                                    style={{ pointerEvents: p.linksEditable || p.editable ? "stroke" : "none", cursor: "pointer" }}
                                    onClick={() => setPicked(a.isPicked ? undefined : { from: a.from, to: a.to })}
                                >
                                    <title>{`${a.names[1]}: ${a.text}`}</title>
                                </path>
                            </g>
                        ))}
                    </svg>
                )}
                {sel && (
                    <div data-print-hide="" className={st.unlink} style={{ left: `${NAME_W + sel.mid.x}px`, top: `${HEAD_H + sel.mid.y}px` }} role="group" aria-label={sel.text}>
                        <span>{sel.text}</span>
                        {p.linksEditable && (
                            <Button
                                size="small"
                                appearance="subtle"
                                aria-label={s("Unlink").replace("{0}", sel.names[1]).replace("{1}", sel.names[0])}
                                title={s("Unlink").replace("{0}", sel.names[1]).replace("{1}", sel.names[0])}
                                onClick={() => {
                                    p.onUnlink(sel.to);
                                    setPicked(undefined);
                                }}
                            >
                                ✕
                            </Button>
                        )}
                    </div>
                )}
                {linking && (
                    <svg
                        data-print-hide=""
                        width={NAME_W + width}
                        height={HEAD_H + lines.length * ROW_H}
                        style={{ position: "absolute", left: 0, top: 0, zIndex: 7, pointerEvents: "none", overflow: "visible" }}
                    >
                        {(() => {
                            const ft = p.tasks.find((t) => t.id === linking.from);
                            const row = rowOf.get(linking.from);
                            if (!ft || row === undefined) return null;
                            const sx = NAME_W + (ft.milestone ? x(ft.start) + 8 : x(ft.end));
                            const sy = HEAD_H + row * ROW_H + ROW_H / 2;
                            return (
                                <path
                                    d={`M${sx},${sy} L${linking.x},${linking.y}`}
                                    stroke={tokens.colorBrandStroke1}
                                    strokeWidth={2}
                                    strokeDasharray="5 3"
                                    markerEnd={`url(#${uid}-picked)`}
                                    fill="none"
                                />
                            );
                        })()}
                    </svg>
                )}
            </>
        );
    };

    const lanesH = lines.length * ROW_H;
    const zoomKey = { day: "Zoom_Day", week: "Zoom_Week", month: "Zoom_Month", quarter: "Zoom_Quarter" } as const;
    const toggle = (key: string) =>
        setClosed((c) => {
            const n = new Set(c);
            if (n.has(key)) n.delete(key);
            else n.add(key);
            return n;
        });
    const notes = clashes ? [...p.notes, count("Clash", clashes)] : p.notes;

    return (
        // Pin the width: the host lays controls out with flexbox, where a wide timeline would otherwise stretch the form.
        <FluentProvider theme={p.theme} style={{ height: p.height ? `${p.height}px` : undefined, width: p.width ? `${p.width}px` : "100%", minWidth: 0, maxWidth: "100%" }}>
            <div ref={rootRef} className={st.root} style={{ height: p.height ? `${p.height}px` : "520px" }} onKeyDown={onRootKey}>
                <div className={st.toolbar}>
                    <div className={st.zoom} role="group" aria-label={s("Zoom_Label")}>
                        {ZOOMS.map((z) => (
                            <ToggleButton key={z} size="small" checked={p.zoom === z} appearance={p.zoom === z ? "primary" : "subtle"} onClick={() => changeZoom(z)}>
                                {s(zoomKey[z])}
                            </ToggleButton>
                        ))}
                        <Tooltip content={s("Fit_Title")} relationship="description" withArrow>
                            <Button size="small" appearance="subtle" onClick={fit}>
                                {s("Zoom_Fit")}
                            </Button>
                        </Tooltip>
                    </div>
                    <Button size="small" onClick={() => scrollTo(p.today)}>
                        {s("Today")}
                    </Button>
                    <Input
                        size="small"
                        className={st.search}
                        type="search"
                        value={query}
                        placeholder={s("Search")}
                        aria-label={s("Search")}
                        contentBefore={<SearchIcon />}
                        onChange={(_, d) => setQuery(d.value)}
                        onKeyDown={(e) => e.key === "Escape" && setQuery("")}
                    />
                    {p.canCreate && (
                        <Button size="small" icon={<PlusIcon />} onClick={() => setEditing("+")}>
                            {s("New_Task_Button")}
                        </Button>
                    )}
                    <Button size="small" appearance="subtle" icon={<PrintIcon />} onClick={exportPdf} disabled={!p.tasks.length} title={s("Export_Title")}>
                        {s("Export")}
                    </Button>
                    {canEdit && (
                        <div className={st.saveBar} role="group" aria-label={s("Changes_Label")}>
                            <Button size="small" appearance="subtle" icon={<UndoIcon />} disabled={!p.canUndo || p.saving} onClick={p.onUndo} aria-label={s("Undo")} title={s("Undo_Title")} />
                            <Button size="small" appearance="subtle" icon={<UndoIcon flip />} disabled={!p.canRedo || p.saving} onClick={p.onRedo} aria-label={s("Redo")} title={s("Redo_Title")} />
                            {p.changes > 0 && (
                                <span className={st.unsaved} role="status">
                                    {count("Unsaved", p.changes)}
                                </span>
                            )}
                            <Button size="small" appearance="subtle" disabled={!p.changes || p.saving} onClick={p.onDiscard}>
                                {s("Discard")}
                            </Button>
                            <Button size="small" appearance="primary" disabled={!p.changes || p.saving} onClick={p.onSave} title={s("Save_Title")} icon={p.saving ? <Spinner size="extra-tiny" /> : undefined}>
                                {s("Save")}
                            </Button>
                        </div>
                    )}
                </div>
                {p.grouped && (
                    <div className={st.toolbar}>
                        <div className={st.legend}>
                            {[...p.groups, ...(p.tasks.some((t) => !t.group) ? [""] : [])].map((g, i) => (
                                <span key={g || "-"} className={st.chip}>
                                    <span className={st.swatch} style={{ backgroundColor: colours(g ? i : p.groups.length).border }} />
                                    {g || s("No_Group")}
                                </span>
                            ))}
                        </div>
                    </div>
                )}

                {p.notice && (
                    <MessageBar intent={p.notice.intent} layout="multiline" style={{ flexShrink: 0 }}>
                        <MessageBarBody>{p.notice.text}</MessageBarBody>
                        <MessageBarActions
                            containerAction={
                                <Button size="small" appearance="transparent" aria-label="Dismiss" onClick={p.onDismiss}>
                                    ✕
                                </Button>
                            }
                        >
                            {p.notice.undo && (
                                <Button size="small" onClick={p.notice.undo}>
                                    {s("Undo")}
                                </Button>
                            )}
                        </MessageBarActions>
                    </MessageBar>
                )}

                {p.loading && !p.tasks.length ? (
                    <div className={st.center}>
                        <Spinner size="small" />
                    </div>
                ) : !p.tasks.length ? (
                    <div className={st.center}>
                        <Text>{s("Empty")}</Text>
                    </div>
                ) : !lines.length ? (
                    <div className={st.center}>
                        <Text>{s("No_Match").replace("{0}", query)}</Text>
                    </div>
                ) : (
                    <div className={st.scroller} ref={scroller}>
                        <div ref={chartRef} style={{ width: `${NAME_W + width}px`, position: "relative" }}>
                            <div className={st.head} style={{ height: `${HEAD_H}px`, borderBottom: `1px solid ${tokens.colorNeutralStroke2}` }}>
                                <div className={st.corner}>{s("Task_Column")}</div>
                                <div style={{ width: `${width}px`, flexShrink: 0 }}>
                                    {[head.top, head.bottom].map((band, bi) => (
                                        <div key={bi} className={st.band}>
                                            {band.map((t) => {
                                                const wknd = p.zoom === "day" && bi === 1 && parts(t.start).wd % 6 === 0;
                                                const isToday = p.zoom === "day" && bi === 1 && t.start === Math.floor(p.today);
                                                return (
                                                    <Tooltip key={t.start} content={t.title ?? t.label} relationship="description" withArrow>
                                                        <div
                                                            className={st.tick}
                                                            style={{
                                                                left: `${x(t.start)}px`,
                                                                width: `${(t.end - t.start) * px}px`,
                                                                borderLeft: `1px solid ${tokens.colorNeutralStroke2}`,
                                                                justifyContent: p.zoom === "day" && bi === 1 ? "center" : undefined,
                                                                paddingLeft: p.zoom === "day" && bi === 1 ? 0 : undefined,
                                                                color: isToday ? tokens.colorPaletteRedForeground1 : wknd ? tokens.colorNeutralForeground4 : undefined,
                                                                fontWeight: isToday || bi === 0 ? tokens.fontWeightSemibold : undefined,
                                                            }}
                                                        >
                                                            {t.label}
                                                        </div>
                                                    </Tooltip>
                                                );
                                            })}
                                        </div>
                                    ))}
                                </div>
                            </div>

                            {/* Weekends, lines and today sit behind the rows. */}
                            <div
                                aria-hidden="true"
                                style={{
                                    position: "absolute",
                                    left: `${NAME_W}px`,
                                    top: `${HEAD_H}px`,
                                    width: `${width}px`,
                                    height: `${lanesH}px`,
                                    backgroundImage:
                                        p.zoom === "day" || p.zoom === "week"
                                            ? `repeating-linear-gradient(90deg, transparent 0 ${5 * px}px, ${tokens.colorNeutralBackground3} ${5 * px}px ${7 * px}px)`
                                            : undefined,
                                }}
                            >
                                {head.bottom.map((t) => (
                                    <span key={t.start} className={st.line} style={{ left: `${x(t.start)}px` }} />
                                ))}
                                {p.today >= from && p.today <= to && <span className={st.today} style={{ left: `${x(p.today)}px` }} title={s("Today")} />}
                            </div>

                            {arrowLayer()}

                            <div role="list" aria-label={s("Control_Name")}>
                                {lines.map((l, row) =>
                                    l.kind === "group" ? (
                                        <div key={"g:" + l.key} className={st.row} role="listitem">
                                            <div className={`${st.name} ${st.groupName}`}>
                                                <Button
                                                    appearance="transparent"
                                                    className={st.groupButton}
                                                    aria-expanded={l.open}
                                                    aria-label={(l.open ? s("Collapse") : s("Expand")).replace("{0}", `${l.name} (${l.count})`)}
                                                    icon={<Chevron open={l.open} className={st.chevron} />}
                                                    onClick={() => toggle(l.key)}
                                                >
                                                    <span className={st.nameText}>
                                                        {l.name} ({l.count})
                                                    </span>
                                                </Button>
                                            </div>
                                            <div className={st.lane} style={{ width: `${width}px` }}>
                                                {l.start !== undefined && l.end !== undefined && (
                                                    <span
                                                        className={st.summary}
                                                        style={{ left: `${x(l.start)}px`, width: `${Math.max((l.end - l.start) * px, 4)}px`, backgroundColor: colours(l.colour).border }}
                                                    />
                                                )}
                                            </div>
                                        </div>
                                    ) : (
                                        <div key={l.task.id} className={st.row} role="listitem" style={{ zIndex: hoverId === l.task.id ? 5 : undefined, pointerEvents: "none" }}>
                                            <div className={st.name} title={l.task.name} style={{ pointerEvents: "auto" }}>
                                                <Link
                                                    as="button"
                                                    appearance="subtle"
                                                    tabIndex={-1}
                                                    className={st.nameText}
                                                    style={{ paddingLeft: p.grouped ? "20px" : undefined, fontStyle: l.task.dirty ? "italic" : undefined }}
                                                    onClick={() => openEditor(l.task.id)}
                                                >
                                                    {l.task.dirty ? "• " : ""}
                                                    {l.task.name}
                                                </Link>
                                            </div>
                                            <div className={st.lane} style={{ width: `${width}px` }}>
                                                {bar(l.task, l.colour, row)}
                                            </div>
                                        </div>
                                    ),
                                )}
                            </div>
                        </div>
                    </div>
                )}

                <div className={st.footer}>
                    <span>
                        {p.editable ? s("Edit_Hint") : s("Read_Only_Hint")}
                        {p.progressEditable ? " " + s("Edit_Hint_Progress") : ""}
                        {p.linksEditable ? " " + s("Edit_Hint_Links") : ""}
                        {canEdit ? " " + s("Edit_Hint_Save") : ""}
                    </span>
                    {notes.map((n) => (
                        <span key={n}>{n}</span>
                    ))}
                    {p.more && (
                        <span>
                            {p.more}{" "}
                            <Link as="button" onClick={p.onLoadMore}>
                                {s("Load_More")}
                            </Link>
                        </span>
                    )}
                </div>
            </div>
            {editing && (
                <EditDialog
                    task={editing === "+" ? undefined : p.tasks.find((t) => t.id === editing)}
                    defaultStart={p.startKind === "datetime" ? Math.floor(p.today) + 9 / 24 : Math.floor(p.today)}
                    tasks={p.tasks}
                    startKind={p.startKind}
                    endKind={p.endKind}
                    hasEnd={p.hasEnd}
                    hasProgress={p.progressEditable}
                    linksEditable={p.linksEditable}
                    canOpen={p.changes === 0}
                    getString={s}
                    onApply={(d) => {
                        if (editing === "+") p.onCreate(d);
                        else p.onEdit(editing, d);
                        setEditing(undefined);
                    }}
                    onCancel={() => setEditing(undefined)}
                    onOpen={() => {
                        const id = editing;
                        setEditing(undefined);
                        p.onOpen(id);
                    }}
                    onRemove={() => {
                        p.onRemoveNew(editing);
                        setEditing(undefined);
                    }}
                />
            )}
        </FluentProvider>
    );
};
