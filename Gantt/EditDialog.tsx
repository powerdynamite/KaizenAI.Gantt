import * as React from "react";
import {
    Button,
    Dialog,
    DialogActions,
    DialogBody,
    DialogContent,
    DialogSurface,
    DialogTitle,
    Dropdown,
    Field,
    Input,
    Option,
    Slider,
    Text,
    makeStyles,
    tokens,
} from "@fluentui/react-components";
import { Draft, Kind, Task, byStart, dayToInput, gap, inputToDay, normalId, wouldLoop } from "./gantt";

export interface EditProps {
    /** The task being edited, or undefined for a new one. */
    task?: Task;
    /** Where a new task starts. */
    defaultStart: number;
    tasks: Task[];
    startKind: Kind;
    endKind?: Kind;
    hasEnd: boolean;
    hasProgress: boolean;
    linksEditable: boolean;
    /** Opening the row leaves the page, which would lose unsaved changes. */
    canOpen: boolean;
    getString: (key: string) => string;
    onApply: (d: Draft) => void;
    onCancel: () => void;
    onOpen: () => void;
    onRemove: () => void;
}

const useStyles = makeStyles({
    grid: { display: "grid", gridTemplateColumns: "1fr 1fr", columnGap: "12px", rowGap: "12px" },
    wide: { gridColumnStart: 1, gridColumnEnd: 3 },
    note: { color: tokens.colorNeutralForeground3, fontSize: tokens.fontSizeBase200 },
    actions: { display: "flex", width: "100%", gap: "8px" },
    spacer: { flexGrow: 1 },
    progressRow: { display: "flex", alignItems: "center", gap: "8px" },
});

export const EditDialog: React.FC<EditProps> = (p) => {
    const st = useStyles();
    const s = p.getString;
    const t = p.task;
    const endKind = p.endKind ?? p.startKind;
    const timed = p.startKind === "datetime";
    const unit = timed ? 1 / 24 : 1; // durations: whole days for dates, hours count for times

    const firstStart = t?.start ?? p.defaultStart;
    const firstEnd = t ? (t.noEnd ? undefined : t.end) : p.hasEnd ? p.defaultStart + (timed ? 1 : 5) : undefined;
    const [name, setName] = React.useState(t?.name ?? "");
    const [start, setStart] = React.useState(dayToInput(firstStart, p.startKind, false));
    const [end, setEnd] = React.useState(firstEnd === undefined ? "" : dayToInput(firstEnd, endKind, true));
    const [progress, setProgress] = React.useState(Math.round(t?.progress ?? 0));
    const [after, setAfter] = React.useState(t?.after?.[0] ?? "");

    const startDay = inputToDay(start, p.startKind, false);
    const endDay = end ? inputToDay(end, endKind, true) : undefined;
    const days = startDay !== undefined && endDay !== undefined ? Math.round(((endDay - startDay) / unit) * 100) / 100 : undefined;

    // Moving the start keeps the length; changing the length moves the end.
    const changeStart = (v: string) => {
        const ns = inputToDay(v, p.startKind, false);
        if (ns !== undefined && startDay !== undefined && endDay !== undefined) setEnd(dayToInput(endDay + (ns - startDay), endKind, true));
        setStart(v);
    };
    const changeDuration = (v: string) => {
        const n = Number(v);
        if (!isFinite(n) || startDay === undefined) return;
        setEnd(dayToInput(startDay + Math.max(timed ? 0 : 1, n) * unit, endKind, true));
    };

    const errStart = startDay === undefined ? s("Edit_Need_Start") : undefined;
    const errEnd = !end && t && !t.noEnd && p.hasEnd ? s("Edit_Need_End") : endDay !== undefined && startDay !== undefined && endDay < startDay ? s("Edit_End_Before") : end && endDay === undefined ? s("Edit_Bad_Date") : undefined;
    const errName = !t && !name.trim() ? s("Edit_Need_Name") : undefined;
    const ok = !errStart && !errEnd && !errName;

    const self = t ? normalId(t.id) : "";
    const choices = byStart(p.tasks).filter((x) => normalId(x.id) !== self && (!t || !wouldLoop(p.tasks, normalId(x.id), self)));
    const pred = after ? p.tasks.find((x) => normalId(x.id) === after) : undefined;
    const lagText = () => {
        if (!pred || startDay === undefined) return "";
        const g = gap(pred, { ...(t ?? pred), start: startDay });
        const n = Math.abs(timed ? Math.round(g * 24 * 2) / 2 : Math.round(g));
        const amount = timed ? s(n === 1 ? "Hours_One" : "Hours_Many").replace("{0}", String(n)) : s(n === 1 ? "Days_One" : "Days_Many").replace("{0}", String(n));
        if (n === 0) return s("Lag_None").replace("{0}", pred.name);
        return (g > 0 ? s("Lag_After") : s("Lead_Before")).replace("{0}", amount).replace("{1}", pred.name);
    };

    const apply = () => {
        if (!ok || startDay === undefined) return;
        const d: Draft = { start: startDay };
        if (name.trim() && name.trim() !== t?.name) d.name = name.trim();
        if (p.hasEnd && endDay !== undefined) d.end = endDay;
        if (p.hasProgress && (t ? Math.round(t.progress ?? 0) !== progress : progress > 0)) d.progress = progress;
        if (p.linksEditable && after !== (t?.after?.[0] ?? "")) d.after = after || null;
        p.onApply(d);
    };

    return (
        <Dialog open modalType="modal" onOpenChange={(_, d) => !d.open && p.onCancel()}>
            <DialogSurface aria-describedby={undefined}>
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        apply();
                    }}
                >
                    <DialogBody>
                        <DialogTitle>{t ? s("Edit_Title").replace("{0}", t.name) : s("New_Title")}</DialogTitle>
                        <DialogContent>
                            <div className={st.grid}>
                                <Field label={s("Field_Name")} className={st.wide} required={!t} validationMessage={errName}>
                                    <Input value={name} onChange={(_, d) => setName(d.value)} autoFocus={!t} />
                                </Field>
                                <Field label={s("Start_Name")} required validationMessage={errStart}>
                                    <Input type={timed ? "datetime-local" : "date"} value={start} onChange={(_, d) => changeStart(d.value)} autoFocus={!!t} />
                                </Field>
                                {p.hasEnd ? (
                                    <Field label={s("End_Name")} validationMessage={errEnd} hint={!end ? s("Edit_Milestone") : undefined}>
                                        <Input type={endKind === "datetime" ? "datetime-local" : "date"} value={end} onChange={(_, d) => setEnd(d.value)} />
                                    </Field>
                                ) : (
                                    <div />
                                )}
                                {p.hasEnd && (
                                    <Field label={timed ? s("Edit_Duration_Hours") : s("Edit_Duration_Days")}>
                                        <Input
                                            type="number"
                                            min={timed ? 0 : 1}
                                            step={timed ? 0.5 : 1}
                                            value={days === undefined ? "" : String(days)}
                                            onChange={(_, d) => changeDuration(d.value)}
                                            disabled={startDay === undefined}
                                        />
                                    </Field>
                                )}
                                {p.hasProgress && (
                                    <Field label={s("Progress_Name")}>
                                        <div className={st.progressRow}>
                                            <Slider min={0} max={100} step={5} value={progress} onChange={(_, d) => setProgress(d.value)} aria-valuetext={`${progress}%`} />
                                            <Text>{progress}%</Text>
                                        </div>
                                    </Field>
                                )}
                                {p.linksEditable && (
                                    <Field label={s("Depends_Name")} className={st.wide} hint={lagText()}>
                                        <Dropdown
                                            value={pred?.name ?? s("Depends_None")}
                                            selectedOptions={[after]}
                                            onOptionSelect={(_, d) => setAfter(d.optionValue ?? "")}
                                        >
                                            <Option value="">{s("Depends_None")}</Option>
                                            {choices.map((c) => (
                                                <Option key={c.id} value={normalId(c.id)}>
                                                    {c.name}
                                                </Option>
                                            ))}
                                        </Dropdown>
                                    </Field>
                                )}
                                <Text className={`${st.note} ${st.wide}`}>{s("Edit_Note")}</Text>
                            </div>
                        </DialogContent>
                        <DialogActions fluid>
                            <div className={st.actions}>
                                {t && !t.isNew && (
                                    <Button appearance="subtle" disabled={!p.canOpen} title={p.canOpen ? undefined : s("Open_Save_First")} onClick={p.onOpen}>
                                        {s("Open_Row")}
                                    </Button>
                                )}
                                {t?.isNew && (
                                    <Button appearance="subtle" onClick={p.onRemove}>
                                        {s("Remove_New")}
                                    </Button>
                                )}
                                <span className={st.spacer} />
                                <Button appearance="secondary" onClick={p.onCancel}>
                                    {s("Cancel")}
                                </Button>
                                <Button appearance="primary" type="submit" disabled={!ok}>
                                    {t ? s("Apply") : s("Add")}
                                </Button>
                            </div>
                        </DialogActions>
                    </DialogBody>
                </form>
            </DialogSurface>
        </Dialog>
    );
};
