import * as React from "react";
import { webLightTheme } from "@fluentui/react-components";
import { IInputs, IOutputs } from "./generated/ManifestTypes";
import { GanttView, Notice } from "./GanttView";
import { DragMode, Draft, Kind, Task, Zoom, applyDraft, buildTasks, dayOf, groupOrder, moved, normalId, progressValue, toWire, trimDraft, wouldLoop } from "./gantt";

type Ctx = ComponentFramework.Context<IInputs>;
type DataSet = ComponentFramework.PropertyTypes.DataSet;
type Column = ComponentFramework.PropertyHelper.DataSetApi.Column;
type Cols = { name?: Column; start?: Column; end?: Column; progress?: Column; group?: Column; dependsOn?: Column };
type Snapshot = { drafts: [string, Draft][]; created: string[] };
/** What the Web API needs to set the Depends on lookup. */
type LinkMeta = { set: string; nav: string } | null;

const PAGE_SIZE = 250;
const NEW = "new:";

export class Gantt implements ComponentFramework.ReactControl<IInputs, IOutputs> {
    private context: Ctx;
    private zoom?: Zoom | "fit";
    private notice?: Notice;
    /** Unsaved changes by row id; new rows have ids starting "new:". */
    private drafts = new Map<string, Draft>();
    private created: string[] = [];
    private newCount = 0;
    private past: Snapshot[] = [];
    private future: Snapshot[] = [];
    /** Saved changes, kept on screen until the refreshed rows agree with them. */
    private pending = new Map<string, Draft>();
    private saving = false;
    private saved: Task[] = [];
    private tasks: Task[] = [];
    private linkMeta?: Promise<LinkMeta>;
    private readonly onLeave = (e: BeforeUnloadEvent) => {
        if (!this.drafts.size) return;
        e.preventDefault();
        e.returnValue = "";
    };

    public init(context: Ctx): void {
        this.context = context;
        context.mode.trackContainerResize(true);
        const grid = context.parameters.tasks;
        if (grid.paging?.pageSize !== PAGE_SIZE) grid.paging?.setPageSize?.(PAGE_SIZE);
        window.addEventListener("beforeunload", this.onLeave);
    }

    public updateView(context: Ctx): React.ReactElement {
        this.context = context;
        const p = context.parameters;
        const grid = p.tasks;
        const s = (k: string) => context.resources.getString(k);
        const offset = context.userSettings.getTimeZoneOffsetMinutes(new Date());
        this.zoom ??= (p.zoom?.raw as Zoom | "fit") || "week";

        const cols = this.columns(grid);
        const startKind = kindOf(cols.start);
        const endKind = cols.end ? kindOf(cols.end) : undefined;
        const today = dayOf(new Date(), "datetime", offset) as number;

        const notes: string[] = [];
        let saved: Task[] = [];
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
                        after: cols.dependsOn ? refIds(r.getValue(cols.dependsOn.name)) : undefined,
                    };
                }),
                startKind,
                endKind,
                offset,
            );
            saved = built.tasks;
            if (built.noStart) notes.push(plural(s, "Not_Shown", built.noStart));
            if (built.endBeforeStart) notes.push(plural(s, "Bad_End", built.endBeforeStart));
        }
        // Saved changes stay drawn until the refresh brings them back.
        for (const t of saved) {
            const want = this.pending.get(t.id);
            if (want && !trimDraft(t, want)) this.pending.delete(t.id);
        }
        this.saved = saved;
        const tasks = saved.map((t) => {
            const d = this.drafts.get(t.id) ?? this.pending.get(t.id);
            const shown = applyDraft(t, d);
            return this.drafts.has(t.id) ? shown : { ...shown, dirty: false };
        });
        for (const id of this.created) {
            const d = this.drafts.get(id);
            if (!d || d.start === undefined) continue;
            const end = d.end ?? d.start;
            tasks.push({
                id,
                name: d.name || s("New_Task"),
                start: d.start,
                end,
                milestone: end <= d.start,
                noEnd: d.end === undefined,
                progress: d.progress,
                after: d.after ? [d.after] : undefined,
                dirty: true,
                isNew: true,
            });
        }
        this.tasks = tasks;

        const editable =
            p.allowEdit?.raw !== "no" &&
            !!cols.start &&
            !cols.start.name.includes(".") &&
            !(cols.end && cols.end.name.includes(".")) &&
            !context.mode.isControlDisabled;
        const linksEditable = editable && !!cols.dependsOn && !cols.dependsOn.name.includes(".");
        if (linksEditable) void this.meta(); // warm up, so Save doesn't wait for it

        return React.createElement(GanttView, {
            tasks,
            groups: groupOrder(tasks),
            grouped: !!cols.group,
            zoom: this.zoom === "fit" ? "week" : this.zoom,
            startFit: this.zoom === "fit",
            today,
            hasProgress: !!cols.progress,
            progressEditable: editable && !!cols.progress && !cols.progress.name.includes("."),
            editable,
            linksEditable,
            canCreate: editable && !!cols.name && !cols.name.name.includes("."),
            hasEnd: !!cols.end,
            startKind,
            endKind,
            loading: grid.loading,
            notes,
            notice: this.notice,
            changes: this.drafts.size,
            canUndo: this.past.length > 0,
            canRedo: this.future.length > 0,
            saving: this.saving,
            title: safe(() => grid.getTitle?.()) || s("Control_Name"),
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
            onCommit: (id, mode, days) => this.drag(id, mode, days),
            onProgress: (id, pct) => this.edit(id, { progress: pct }),
            onEdit: (id, d) => this.edit(id, d),
            onCreate: (d) => this.create(d),
            onRemoveNew: (id) => this.removeNew(id),
            onLink: (from, to) => this.link(from, to),
            onUnlink: (to) => this.edit(to, { after: null }),
            onUndo: () => this.step(this.past, this.future),
            onRedo: () => this.step(this.future, this.past),
            onDiscard: () => {
                this.remember();
                this.drafts.clear();
                this.created = [];
                this.notice = undefined;
                this.render();
            },
            onSave: () => void this.saveAll(),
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
        window.removeEventListener("beforeunload", this.onLeave);
    }

    private render(): void {
        this.context.factory.requestRender();
    }

    /** The view's first column names the bars; the mapped columns come by their alias. */
    private columns(grid: DataSet): Cols {
        const all = grid.columns ?? [];
        const by = (alias: string) => all.find((c) => c.alias === alias);
        const view = all.filter((c) => c.order >= 0).sort((a, b) => a.order - b.order);
        const mapped = new Set(["start", "end", "progress", "group", "dependsOn"]);
        return {
            name: view.find((c) => !mapped.has(c.alias)) ?? view[0],
            start: by("start"),
            end: by("end"),
            progress: by("progress"),
            group: by("group"),
            dependsOn: by("dependsOn"),
        };
    }

    // --- drafts ----------------------------------------------------------------------------------

    private remember(): void {
        this.past.push(this.snapshot());
        if (this.past.length > 100) this.past.shift();
        this.future = [];
    }

    private snapshot(): Snapshot {
        return { drafts: [...this.drafts].map(([k, v]) => [k, { ...v }]), created: [...this.created] };
    }

    private step(from: Snapshot[], to: Snapshot[]): void {
        const snap = from.pop();
        if (!snap) return;
        to.push(this.snapshot());
        this.drafts = new Map(snap.drafts);
        this.created = snap.created;
        this.render();
    }

    /** Record a change. Changes that put a row back as it was saved drop out of the count. */
    private edit(id: string, change: Draft): void {
        this.remember();
        const merged = { ...this.drafts.get(id), ...change };
        if (id.startsWith(NEW)) {
            this.drafts.set(id, merged);
        } else {
            const kept = trimDraft(this.saved.find((t) => t.id === id), merged);
            if (kept) this.drafts.set(id, kept);
            else this.drafts.delete(id);
        }
        this.render();
    }

    private drag(id: string, mode: DragMode, days: number): void {
        const t = this.tasks.find((x) => x.id === id);
        const cols = this.columns(this.context.parameters.tasks);
        if (!t || !cols.start) return;
        const to = moved(t, days, mode, { start: kindOf(cols.start), end: cols.end ? kindOf(cols.end) : undefined });
        this.edit(id, t.noEnd ? { start: to.start } : { start: to.start, end: to.end });
    }

    private create(d: Draft): void {
        this.remember();
        const id = NEW + ++this.newCount;
        this.created.push(id);
        this.drafts.set(id, d);
        this.render();
    }

    private removeNew(id: string): void {
        this.remember();
        this.created = this.created.filter((x) => x !== id);
        this.drafts.delete(id);
        for (const [k, d] of this.drafts) if (d.after === id) this.drafts.set(k, { ...d, after: null });
        this.render();
    }

    /** `to` waits for `from`. One Depends on lookup per row, so a new link replaces the old one. */
    private link(from: string, to: string): void {
        const s = (k: string) => this.context.resources.getString(k);
        const a = this.tasks.find((t) => t.id === from);
        const b = this.tasks.find((t) => t.id === to);
        if (!a || !b || a === b) return;
        if (wouldLoop(this.tasks, normalId(from), normalId(to))) {
            this.notice = { intent: "error", text: s("Link_Loop").replace("{0}", b.name).replace("{1}", a.name) };
            this.render();
            return;
        }
        const old = b.after?.[0] ? this.tasks.find((t) => normalId(t.id) === b.after![0]) : undefined;
        if (old && normalId(old.id) === normalId(from)) return;
        this.notice = old
            ? { intent: "info", text: s("Link_Replaced").replace("{0}", b.name).replace("{1}", a.name).replace("{2}", old.name) }
            : undefined;
        this.edit(to, { after: normalId(from) });
    }

    // --- saving ----------------------------------------------------------------------------------

    /** Entity set and lookup navigation property, read once from the table's metadata. */
    private meta(): Promise<LinkMeta> {
        if (this.linkMeta) return this.linkMeta;
        const grid = this.context.parameters.tasks;
        const entity = grid.getTargetEntityType();
        const col = this.columns(grid).dependsOn?.name;
        const get = async (url: string) => {
            const r = await fetch(url, { headers: { Accept: "application/json" } });
            if (!r.ok) throw new Error(String(r.status));
            return r.json();
        };
        this.linkMeta = (async () => {
            if (!col) return null;
            const base = `/api/data/v9.2/EntityDefinitions(LogicalName='${entity}')`;
            const def = await get(`${base}?$select=EntitySetName`);
            const rel = await get(`${base}/ManyToOneRelationships?$select=ReferencingAttribute,ReferencingEntityNavigationPropertyName,ReferencedEntity&$filter=ReferencingAttribute eq '${col}'`);
            const r = rel.value?.[0];
            if (!r || r.ReferencedEntity !== entity) return null;
            return { set: def.EntitySetName as string, nav: r.ReferencingEntityNavigationPropertyName as string };
        })().catch(() => null);
        return this.linkMeta;
    }

    private payload(d: Draft, cols: Cols, link: LinkMeta, ids: Map<string, string>): Record<string, unknown> {
        const grid = this.context.parameters.tasks;
        const offset = this.context.userSettings.getTimeZoneOffsetMinutes(new Date());
        const out: Record<string, unknown> = {};
        if (d.name !== undefined && cols.name) out[cols.name.name] = d.name;
        if (d.start !== undefined && cols.start) out[cols.start.name] = toWire(d.start, kindOf(cols.start), offset, false);
        if (d.end !== undefined && cols.end) out[cols.end.name] = toWire(d.end, kindOf(cols.end), offset, true);
        if (d.progress !== undefined && cols.progress) {
            const col = cols.progress;
            // Decimal columns keep whatever scale the rows already use: 0–1 if every value is at most 1.
            const values = grid.sortedRecordIds.map((x) => grid.records[x].getValue(col.name)).filter((v) => v !== null && v !== undefined && v !== "").map(Number);
            out[col.name] = progressValue(d.progress, col.dataType === "Whole.None", values.length > 0 && values.every((v) => v <= 1));
        }
        if (d.after && link) {
            const target = ids.get(d.after) ?? d.after;
            if (!target.startsWith(NEW)) out[`${link.nav}@odata.bind`] = `/${link.set}(${target})`;
        }
        return out;
    }

    private async saveAll(): Promise<void> {
        if (this.saving || !this.drafts.size) return;
        const grid = this.context.parameters.tasks;
        const entity = grid.getTargetEntityType();
        const cols = this.columns(grid);
        const s = (k: string) => this.context.resources.getString(k);
        const link = cols.dependsOn ? await this.meta() : null;
        this.saving = true;
        this.notice = { intent: "info", text: s("Saving") };
        this.render();

        const ids = new Map<string, string>(); // new:1 -> real id
        const later: [string, string][] = []; // a new row waiting for another new row
        const failed: string[] = [];
        let done = 0;
        const nameOf = (id: string) => this.tasks.find((t) => t.id === id)?.name ?? id;
        const fail = (id: string, e: unknown) => failed.push(`${nameOf(id)}: ${(e as { message?: string })?.message ?? String(e)}`);

        // New rows first, so links to them can point at their real ids.
        for (const id of this.created) {
            const d = this.drafts.get(id);
            if (!d) continue;
            try {
                const ref = await this.context.webAPI.createRecord(entity, this.payload({ ...d, name: d.name || s("New_Task") }, cols, link, ids));
                ids.set(id, normalId(ref.id as unknown as string));
                if (d.after?.startsWith(NEW)) later.push([id, d.after]);
                this.drafts.delete(id);
                done++;
            } catch (e) {
                fail(id, e);
            }
        }
        this.created = this.created.filter((id) => this.drafts.has(id));

        for (const [id, d] of [...this.drafts]) {
            if (id.startsWith(NEW)) continue;
            try {
                const body = this.payload(d, cols, link, ids);
                if (Object.keys(body).length) await this.context.webAPI.updateRecord(entity, id, body);
                if (d.after === null && link) {
                    const r = await fetch(`/api/data/v9.2/${link.set}(${normalId(id)})/${link.nav}/$ref`, { method: "DELETE", headers: { Accept: "application/json" } });
                    if (!r.ok && r.status !== 404) throw new Error((await r.json().catch(() => ({})))?.error?.message ?? String(r.status));
                }
                this.pending.set(id, d);
                this.drafts.delete(id);
                done++;
            } catch (e) {
                fail(id, e);
            }
        }

        // Links from new rows to other new rows, now that both exist.
        for (const [tmp, waitsFor] of later) {
            const row = ids.get(tmp);
            const target = ids.get(waitsFor);
            if (!row || !target || !link) continue;
            try {
                await this.context.webAPI.updateRecord(entity, row, { [`${link.nav}@odata.bind`]: `/${link.set}(${target})` });
            } catch (e) {
                fail(tmp, e);
            }
        }

        this.saving = false;
        this.past = [];
        this.future = [];
        this.notice = failed.length
            ? { intent: "error", text: s("Save_Partly").replace("{0}", String(done)).replace("{1}", failed.join("; ")) }
            : { intent: "success", text: done === 1 ? s("Saved_One") : s("Saved_Many").replace("{0}", String(done)) };
        grid.refresh();
        this.render();
    }
}

/** The row ids a lookup points at, however the grid hands the lookup over. */
function refIds(v: unknown): string[] | undefined {
    const one = (x: unknown): string | undefined => {
        if (!x) return undefined;
        if (typeof x === "string") return x;
        const id = (x as { id?: unknown }).id;
        if (typeof id === "string") return id;
        const guid = (id as { guid?: string } | undefined)?.guid;
        return typeof guid === "string" ? guid : undefined;
    };
    const list = (Array.isArray(v) ? v : [v]).map(one).filter((x): x is string => !!x);
    return list.length ? list : undefined;
}

function kindOf(c: Column | undefined): Kind {
    return c?.dataType === "DateAndTime.DateOnly" ? "dateonly" : "datetime";
}

function plural(s: (k: string) => string, key: string, n: number): string {
    return n === 1 ? s(key + "_One") : s(key + "_Many").replace("{0}", String(n));
}

function safe<T>(f: () => T): T | undefined {
    try {
        return f();
    } catch {
        return undefined;
    }
}
