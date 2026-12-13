import * as React from "react";
import { webLightTheme } from "@fluentui/react-components";
import { IInputs, IOutputs } from "./generated/ManifestTypes";
import { GanttView, Notice } from "./GanttView";
import { DragMode, Kind, Task, Zoom, buildTasks, dayOf, groupOrder, moved, shifted } from "./gantt";

type Ctx = ComponentFramework.Context<IInputs>;
type DataSet = ComponentFramework.PropertyTypes.DataSet;
type Column = ComponentFramework.PropertyHelper.DataSetApi.Column;

const PAGE_SIZE = 250;

export class Gantt implements ComponentFramework.ReactControl<IInputs, IOutputs> {
    private context: Ctx;
    private zoom?: Zoom;
    private notice?: Notice;
    /** Where bars were moved to while the save and the refresh are on their way. */
    private pending = new Map<string, { start: number; end: number }>();
    private tasks: Task[] = [];

    public init(context: Ctx): void {
        this.context = context;
        context.mode.trackContainerResize(true);
        const grid = context.parameters.tasks;
        if (grid.paging?.pageSize !== PAGE_SIZE) grid.paging?.setPageSize?.(PAGE_SIZE);
    }

    public updateView(context: Ctx): React.ReactElement {
        this.context = context;
        const p = context.parameters;
        const grid = p.tasks;
        const s = (k: string) => context.resources.getString(k);
        const offset = context.userSettings.getTimeZoneOffsetMinutes(new Date());
        this.zoom ??= (p.zoom?.raw as Zoom) || "week";

        const cols = this.columns(grid);
        const startKind = kindOf(cols.start);
        const endKind = cols.end ? kindOf(cols.end) : undefined;

        const notes: string[] = [];
        let tasks: Task[] = [];
        if (!cols.start) {
            notes.push(s("No_Start_Column"));
        } else if (!grid.loading || grid.sortedRecordIds.length) {
            const built = buildTasks(
                grid.sortedRecordIds.map((id) => {
                    const r = grid.records[id];
                    const prog = cols.progress ? r.getValue(cols.progress.name) : undefined;
                    return {
                        id,
                        name: (cols.name ? r.getFormattedValue(cols.name.name) : "") || "—",
                        start: r.getValue(cols.start!.name),
                        end: cols.end ? r.getValue(cols.end.name) : undefined,
                        progress: prog === null || prog === undefined || prog === "" ? undefined : Number(prog),
                        group: cols.group ? r.getFormattedValue(cols.group.name) ?? "" : undefined,
                    };
                }),
                startKind,
                endKind,
                offset,
            );
            // Keep a moved bar where it was dropped until the refreshed row agrees with it.
            tasks = built.tasks.map((t) => {
                const want = this.pending.get(t.id);
                if (!want) return t;
                if (Math.abs(want.start - t.start) < 1e-6 && Math.abs(want.end - t.end) < 1e-6) {
                    this.pending.delete(t.id);
                    return t;
                }
                return { ...t, ...want };
            });
            if (built.noStart) notes.push(plural(s, "Not_Shown", built.noStart));
            if (built.endBeforeStart) notes.push(plural(s, "Bad_End", built.endBeforeStart));
        }
        this.tasks = tasks;

        const editable =
            p.allowEdit?.raw !== "no" &&
            !!cols.start &&
            !cols.start.name.includes(".") &&
            !(cols.end && cols.end.name.includes(".")) &&
            !context.mode.isControlDisabled;

        return React.createElement(GanttView, {
            tasks,
            groups: groupOrder(tasks),
            grouped: !!cols.group,
            zoom: this.zoom,
            today: dayOf(new Date(), "datetime", offset) as number,
            editable,
            startKind,
            endKind,
            loading: grid.loading,
            notes,
            notice: this.notice,
            more: grid.paging?.hasNextPage ? s("More").replace("{0}", String(grid.sortedRecordIds.length)) : undefined,
            height: context.mode.allocatedHeight > 0 ? context.mode.allocatedHeight : undefined,
            width: context.mode.allocatedWidth > 0 ? context.mode.allocatedWidth : undefined,
            theme: context.fluentDesignLanguage?.tokenTheme ?? webLightTheme,
            getString: s,
            onZoom: (z) => {
                this.zoom = z;
                this.render();
            },
            onOpen: (id) => {
                const r = grid.records[id];
                if (r) grid.openDatasetItem(r.getNamedReference());
            },
            onCommit: (id, mode, days) => void this.commit(id, mode, days),
            onDismiss: () => {
                this.notice = undefined;
                this.render();
            },
            onLoadMore: () => grid.paging.loadNextPage(),
        });
    }

    public getOutputs(): IOutputs {
        return {};
    }

    public destroy(): void {
        // Nothing to clean up: the platform unmounts the React tree.
    }

    private render(): void {
        this.context.factory.requestRender();
    }

    /** The view's first column names the bars; the mapped columns come by their alias. */
    private columns(grid: DataSet): { name?: Column; start?: Column; end?: Column; progress?: Column; group?: Column } {
        const all = grid.columns ?? [];
        const by = (alias: string) => all.find((c) => c.alias === alias);
        const view = all.filter((c) => c.order >= 0).sort((a, b) => a.order - b.order);
        const mapped = new Set(["start", "end", "progress", "group"]);
        return {
            name: view.find((c) => !mapped.has(c.alias)) ?? view[0],
            start: by("start"),
            end: by("end"),
            progress: by("progress"),
            group: by("group"),
        };
    }

    private async commit(id: string, mode: DragMode, days: number): Promise<void> {
        const grid = this.context.parameters.tasks;
        const cols = this.columns(grid);
        const task = this.tasks.find((t) => t.id === id);
        const r = grid.records[id];
        if (!task || !r || !cols.start) return;
        const offset = this.context.userSettings.getTimeZoneOffsetMinutes(new Date());
        const startKind = kindOf(cols.start);
        const endKind = cols.end ? kindOf(cols.end) : undefined;

        // Shift from what is saved now, not from where the bar is drawn, so quick moves add up.
        const saved = buildTasks([{ id, name: task.name, start: r.getValue(cols.start.name), end: cols.end ? r.getValue(cols.end.name) : undefined }], startKind, endKind, offset).tasks[0];
        if (!saved) return;
        const target = moved(task, days, mode, { start: startKind, end: endKind });
        const startDays = Math.round(target.start - saved.start);
        const endDays = Math.round(target.end - saved.end);
        const hasEnd = !!cols.end && r.getValue(cols.end.name) !== null && r.getValue(cols.end.name) !== undefined && r.getValue(cols.end.name) !== "";

        const change: Record<string, string> = {};
        const before: Record<string, string> = {};
        if (startDays) {
            change[cols.start.name] = shifted(r.getValue(cols.start.name), startKind, startDays, offset) as string;
            before[cols.start.name] = shifted(r.getValue(cols.start.name), startKind, 0, offset) as string;
        }
        if (hasEnd && endDays && cols.end && endKind) {
            change[cols.end.name] = shifted(r.getValue(cols.end.name), endKind, endDays, offset) as string;
            before[cols.end.name] = shifted(r.getValue(cols.end.name), endKind, 0, offset) as string;
        }
        if (!Object.keys(change).length) return;

        const s = (k: string) => this.context.resources.getString(k);
        const where = { start: target.start, end: hasEnd ? target.end : target.start };
        const back = { start: saved.start, end: saved.end };
        await this.save(id, change, where, () => {
            const when = describeDates(where, startKind, hasEnd ? endKind : undefined);
            return { intent: "success", text: s("Saved").replace("{0}", task.name).replace("{1}", when), undo: () => void this.undo(id, task.name, before, back) };
        });
    }

    private async undo(id: string, name: string, before: Record<string, string>, back: { start: number; end: number }): Promise<void> {
        const s = (k: string) => this.context.resources.getString(k);
        await this.save(id, before, back, () => ({ intent: "info", text: s("Undone").replace("{0}", name) }));
    }

    private async save(id: string, change: Record<string, string>, where: { start: number; end: number }, done: () => Notice): Promise<void> {
        const grid = this.context.parameters.tasks;
        const s = (k: string) => this.context.resources.getString(k);
        const name = this.tasks.find((t) => t.id === id)?.name ?? "";
        this.pending.set(id, where);
        this.notice = { intent: "info", text: s("Saving") };
        this.render();
        try {
            await this.context.webAPI.updateRecord(grid.getTargetEntityType(), id, change);
            this.notice = done();
            grid.refresh();
        } catch (e) {
            this.pending.delete(id);
            const msg = (e as { message?: string })?.message ?? String(e);
            this.notice = { intent: "error", text: s("Save_Failed").replace("{0}", name).replace("{1}", msg) };
        }
        this.render();
    }
}

function kindOf(c: Column | undefined): Kind {
    return c?.dataType === "DateAndTime.DateOnly" ? "dateonly" : "datetime";
}

function plural(s: (k: string) => string, key: string, n: number): string {
    return n === 1 ? s(key + "_One") : s(key + "_Many").replace("{0}", String(n));
}

function describeDates(w: { start: number; end: number }, startKind: Kind, endKind: Kind | undefined): string {
    const fmt = (day: number, kind: Kind) =>
        new Intl.DateTimeFormat(undefined, {
            day: "numeric",
            month: "short",
            year: "numeric",
            ...(kind === "datetime" ? { hour: "numeric", minute: "2-digit" } : {}),
            timeZone: "UTC",
        }).format(new Date(day * 86400000));
    if (!endKind || w.end === w.start) return fmt(w.start, startKind);
    return `${fmt(w.start, startKind)} – ${fmt(endKind === "dateonly" ? w.end - 1 : w.end, endKind)}`;
}
