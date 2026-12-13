import * as React from "react";
import {
    Button,
    FluentProvider,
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
import { DragMode, Kind, PX_PER_DAY, Task, Zoom, byStart, duration, moved, parts, span, ticks } from "./gantt";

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
    today: number;
    editable: boolean;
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
    toolbar: { display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" },
    zoom: { display: "flex", gap: "2px" },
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
    groupName: { fontWeight: tokens.fontWeightSemibold, backgroundColor: tokens.colorNeutralBackground2 },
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
        whiteSpace: "nowrap",
        fontSize: tokens.fontSizeBase200,
        color: tokens.colorNeutralForeground2,
        pointerEvents: "none",
    },
    progress: { position: "absolute", left: 0, bottom: 0, height: "4px", pointerEvents: "none" },
    handle: { position: "absolute", top: 0, bottom: 0, width: "8px", cursor: "ew-resize" },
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
    footer: { display: "flex", flexDirection: "column", gap: "2px", color: tokens.colorNeutralForeground3, fontSize: tokens.fontSizeBase200 },
    center: { display: "flex", alignItems: "center", justifyContent: "center", padding: "24px" },
});

interface Drag {
    id: string;
    mode: DragMode;
    days: number;
    x0?: number;
    moved?: boolean;
    keys?: boolean;
}

type Line = { kind: "group"; name: string; colour: number; start?: number; end?: number; count: number } | { kind: "task"; task: Task; colour: number };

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
    const centre = React.useRef<number>();
    const placed = React.useRef(false);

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
    const describe = (t: { name: string; start: number; end: number; milestone: boolean; progress?: number; group?: string }) => {
        if (t.milestone) return s("Milestone_Label").replace("{0}", t.name).replace("{1}", show(t.start));
        const bits = [`${show(t.start)} – ${showEnd(t.end)}`, days(t)];
        if (t.progress !== undefined) bits.push(s("Done").replace("{0}", String(Math.round(t.progress))));
        if (t.group) bits.push(t.group);
        return s("Bar_Label").replace("{0}", t.name).replace("{1}", bits.join(", "));
    };

    // Rows in display order: grouped under headers when a Group column is set, otherwise the view's own order.
    const lines = React.useMemo<Line[]>(() => {
        const sorted = byStart(p.tasks);
        if (!p.grouped) return sorted.map((task) => ({ kind: "task", task, colour: 0 }));
        const out: Line[] = [];
        const order = [...p.groups, ""];
        order.forEach((g, gi) => {
            const members = sorted.filter((t) => (t.group ?? "") === g);
            if (!members.length) return;
            out.push({
                kind: "group",
                name: g || s("No_Group"),
                colour: gi,
                count: members.length,
                start: Math.min(...members.map((t) => t.start)),
                end: Math.max(...members.map((t) => Math.max(t.end, t.start))),
            });
            for (const task of members) out.push({ kind: "task", task, colour: gi });
        });
        return out;
    }, [p.tasks, p.groups, p.grouped]);
    const order = lines.filter((l): l is Extract<Line, { kind: "task" }> => l.kind === "task").map((l) => l.task.id);

    // Scroll so today (or the zoom's old centre) sits a third of the way in.
    const scrollTo = (day: number, at = 1 / 3) => {
        const el = scroller.current;
        if (!el) return;
        el.scrollLeft = Math.max(0, x(day) - (el.clientWidth - NAME_W) * at);
    };
    React.useLayoutEffect(() => {
        if (centre.current !== undefined) {
            scrollTo(centre.current, 0.5);
            centre.current = undefined;
        } else if (!placed.current && p.tasks.length) {
            placed.current = true;
            scrollTo(p.today);
        }
    });
    const changeZoom = (z: Zoom) => {
        const el = scroller.current;
        if (el) centre.current = from + (el.scrollLeft + (el.clientWidth - NAME_W) / 2) / px;
        p.onZoom(z);
    };

    // --- dragging ------------------------------------------------------------------------------
    const start = (e: React.PointerEvent, id: string, mode: DragMode) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
        setFocusId(id);
        setDrag({ id, mode, days: 0, x0: e.clientX, moved: false });
    };
    const move = (e: React.PointerEvent) => {
        const d = dragRef.current;
        if (!d || d.x0 === undefined) return;
        const dx = e.clientX - d.x0;
        const isMove = d.moved || Math.abs(dx) > 4;
        if (!p.editable) return;
        const n = Math.round(dx / px);
        if (isMove !== d.moved || n !== d.days) setDrag({ ...d, moved: isMove, days: n });
    };
    const end = (e: React.PointerEvent) => {
        const d = dragRef.current;
        if (!d || d.x0 === undefined) return;
        e.stopPropagation();
        setDrag(undefined);
        if (!d.moved) p.onOpen(d.id);
        else if (d.days) p.onCommit(d.id, d.mode, d.days);
    };

    // --- keyboard ------------------------------------------------------------------------------
    const flushKeys = () => {
        window.clearTimeout(keyTimer.current);
        const d = dragRef.current;
        if (d?.keys) {
            setDrag(undefined);
            if (d.days) p.onCommit(d.id, d.mode, d.days);
        }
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
    const onKey = (e: React.KeyboardEvent, t: Task) => {
        const i = order.indexOf(t.id);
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
            p.onOpen(t.id);
        } else if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && p.editable) {
            e.preventDefault();
            const step = e.key === "ArrowRight" ? 1 : -1;
            const mode: DragMode = e.shiftKey && !t.milestone ? "end" : "move";
            const d = dragRef.current;
            const days = d?.keys && d.id === t.id && d.mode === mode ? d.days + step : step;
            if (d?.keys && (d.id !== t.id || d.mode !== mode)) flushKeys();
            setDrag({ id: t.id, mode, days, keys: true });
            window.clearTimeout(keyTimer.current);
            keyTimer.current = window.setTimeout(flushKeys, KEY_SAVE_DELAY);
        } else if (e.key === "Escape" && dragRef.current) {
            window.clearTimeout(keyTimer.current);
            setDrag(undefined);
        }
    };

    const kinds = { start: p.startKind, end: p.endKind };
    const firstFocusable = focusId && order.includes(focusId) ? focusId : order[0];

    const bar = (t: Task, colour: number) => {
        const c = p.grouped ? colours(colour) : colours(0);
        const live = drag && drag.id === t.id && (drag.keys || drag.moved) ? moved(t, drag.days, drag.mode, kinds) : undefined;
        const at = live ?? t;
        const left = x(at.start);
        const w = Math.max((at.end - at.start) * px, 6);
        const label = describe({ ...t, ...at });
        const common = {
            "data-bar": t.id,
            role: "button",
            tabIndex: t.id === firstFocusable ? 0 : -1,
            "aria-label": label,
            onKeyDown: (e: React.KeyboardEvent) => onKey(e, t),
            onBlur: flushKeys,
            onFocus: () => setFocusId(t.id),
            onPointerDown: (e: React.PointerEvent) => start(e, t.id, "move"),
            onPointerMove: move,
            onPointerUp: end,
            onPointerCancel: () => setDrag(undefined),
        };
        const focusRing = focusId === t.id ? { boxShadow: `0 0 0 2px ${tokens.colorStrokeFocus2}` } : {};
        const tip = live && drag?.days ? `${show(at.start)}${t.milestone ? "" : " – " + showEnd(at.end)}` : undefined;
        if (t.milestone) {
            return (
                <>
                    <div
                        {...common}
                        className={st.diamond}
                        style={{ left: `${left - 8}px`, backgroundColor: c.border, border: `2px solid ${c.border}`, ...focusRing }}
                        title={label}
                    />
                    <span className={st.outside} style={{ left: `${left + 14}px` }}>
                        {t.name}
                    </span>
                    {tip && <span className={st.drag} style={{ left: `${left - 8}px`, top: "6px" }}>{tip}</span>}
                </>
            );
        }
        // Names go inside the bar when they fit, beside it when they don't.
        const inside = w >= t.name.length * 6.6 + 18;
        return (
            <>
                <div
                    {...common}
                    className={st.bar}
                    title={label}
                    style={{
                        left: `${left}px`,
                        width: `${w}px`,
                        backgroundColor: c.bg,
                        color: c.fg,
                        border: `1px solid ${c.border}`,
                        opacity: live ? 0.85 : 1,
                        ...focusRing,
                    }}
                >
                    {inside && <span className={st.barText}>{t.name}</span>}
                    {t.progress !== undefined && (
                        <span className={st.progress} style={{ width: `${t.progress}%`, backgroundColor: c.border }} />
                    )}
                    {p.editable && (
                        <>
                            <span className={st.handle} style={{ left: 0 }} onPointerDown={(e) => start(e, t.id, "start")} onPointerMove={move} onPointerUp={end} />
                            <span className={st.handle} style={{ right: 0 }} onPointerDown={(e) => start(e, t.id, "end")} onPointerMove={move} onPointerUp={end} />
                        </>
                    )}
                </div>
                {!inside && (
                    <span className={st.outside} style={{ left: `${left + w + 6}px` }}>
                        {t.name}
                    </span>
                )}
                {tip && (
                    <span className={st.drag} style={{ left: `${left}px`, top: "6px" }}>
                        {tip} ({days(at)})
                    </span>
                )}
            </>
        );
    };

    const lanesH = lines.length * ROW_H;
    const zooms: Zoom[] = ["day", "week", "month"];
    const zoomKey = { day: "Zoom_Day", week: "Zoom_Week", month: "Zoom_Month" } as const;

    return (
        // Pin the width: the host lays controls out with flexbox, where a wide timeline would otherwise stretch the form.
        <FluentProvider theme={p.theme} style={{ height: p.height ? `${p.height}px` : undefined, width: p.width ? `${p.width}px` : "100%", minWidth: 0, maxWidth: "100%" }}>
            <div className={st.root} style={{ height: p.height ? `${p.height}px` : "520px" }}>
                <div className={st.toolbar}>
                    <div className={st.zoom} role="group" aria-label={s("Zoom_Label")}>
                        {zooms.map((z) => (
                            <ToggleButton key={z} size="small" checked={p.zoom === z} appearance={p.zoom === z ? "primary" : "subtle"} onClick={() => changeZoom(z)}>
                                {s(zoomKey[z])}
                            </ToggleButton>
                        ))}
                    </div>
                    <Button size="small" onClick={() => scrollTo(p.today)}>
                        {s("Today")}
                    </Button>
                    {p.grouped && (
                        <div className={st.legend}>
                            {[...p.groups, ...(p.tasks.some((t) => !t.group) ? [""] : [])].map((g, i) => (
                                <span key={g || "-"} className={st.chip}>
                                    <span className={st.swatch} style={{ backgroundColor: colours(g ? i : p.groups.length).border }} />
                                    {g || s("No_Group")}
                                </span>
                            ))}
                        </div>
                    )}
                </div>

                {p.notice && (
                    <MessageBar intent={p.notice.intent}>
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
                ) : !lines.length ? (
                    <div className={st.center}>
                        <Text>{s("Empty")}</Text>
                    </div>
                ) : (
                    <div className={st.scroller} ref={scroller}>
                        <div style={{ width: `${NAME_W + width}px`, position: "relative" }}>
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
                                        p.zoom === "month"
                                            ? undefined
                                            : `repeating-linear-gradient(90deg, transparent 0 ${5 * px}px, ${tokens.colorNeutralBackground3} ${5 * px}px ${7 * px}px)`,
                                }}
                            >
                                {head.bottom.map((t) => (
                                    <span key={t.start} className={st.line} style={{ left: `${x(t.start)}px` }} />
                                ))}
                                {p.today >= from && p.today <= to && <span className={st.today} style={{ left: `${x(p.today)}px` }} title={s("Today")} />}
                            </div>

                            <div role="list" aria-label={s("Control_Name")}>
                                {lines.map((l) =>
                                    l.kind === "group" ? (
                                        <div key={"g:" + l.name} className={st.row} role="listitem">
                                            <div className={`${st.name} ${st.groupName}`} title={l.name}>
                                                <span className={st.nameText}>
                                                    {l.name} ({l.count})
                                                </span>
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
                                        <div key={l.task.id} className={st.row} role="listitem">
                                            <div className={st.name} title={l.task.name}>
                                                <Link
                                                    as="button"
                                                    appearance="subtle"
                                                    tabIndex={-1}
                                                    className={st.nameText}
                                                    style={{ paddingLeft: p.grouped ? "12px" : undefined }}
                                                    onClick={() => p.onOpen(l.task.id)}
                                                >
                                                    {l.task.name}
                                                </Link>
                                            </div>
                                            <div className={st.lane} style={{ width: `${width}px` }}>
                                                {bar(l.task, l.colour)}
                                            </div>
                                        </div>
                                    ),
                                )}
                            </div>
                        </div>
                    </div>
                )}

                <div className={st.footer}>
                    <span>{p.editable ? s("Edit_Hint") : s("Read_Only_Hint")}</span>
                    {p.notes.map((n) => (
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
        </FluentProvider>
    );
};
