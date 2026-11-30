import { useState, type ReactNode } from "react";
import {
  MAX_TASKS,
  dayLabel,
  isDone,
  localDate,
  parsePlanImport,
  pickToday,
  planDays,
  planLists,
  planPeople,
  planProgress,
  planTaskSchema,
  planToText,
  visibleTasks,
  type PlanEntry,
  type PlanTask,
  type PlanTier,
} from "../../domain";
import { addPlanTask, removePlanTask, savePlanEntries, setLowDay, setTaskDone, writeInBackground } from "../../repositories";
import { newId, nowIso } from "../../repositories/shared";
import { Button, Confirm, ErrorLine, Field, Screen, SubscriptionFailed, TextArea } from "../kit";

/**
 * The plan: the days left before the move, one at a time, and the standing
 * lists beside them. Opens on today. Built so a person can look once and
 * know what today is for, who has it, what dinner is, and when to stop.
 *
 * A mark is one field written through `setTaskDone`, so two phones checking
 * the same day both land. Everything else writes the entry whole. Offline
 * the write lands in the local cache and the listener redraws from it, the
 * same as a box. See decisions/0010-plan-page.md.
 */
export function Plan({
  moveId,
  uid,
  entries,
  loaded,
  failed,
  retry,
  onBack,
  today = localDate(new Date()),
}: {
  moveId: string;
  uid: string;
  entries: PlanEntry[];
  loaded: boolean;
  failed: boolean;
  retry: () => void;
  onBack: () => void;
  /** Injected by tests. The screen otherwise reads the phone's clock once per render. */
  today?: string;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const [who, setWho] = useState<string | null>(null);
  // Ids, not snapshots: the form can sit open while the other phone marks a
  // line, and what is written must come from the entry as it stands then.
  const [addingId, setAddingId] = useState<string | null>(null);
  const [removingIds, setRemovingIds] = useState<{ entryId: string; taskId: string } | null>(null);
  const [editing, setEditing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [line, setLine] = useState<string | null>(null);

  if (failed) return <SubscriptionFailed title="Cannot load the plan" onRetry={retry} />;

  const days = planDays(entries);
  const lists = planLists(entries);
  const showingLists = picked === "lists" && lists.length > 0;
  const day = showingLists ? null : (days.find((d) => d.id === picked) ?? pickToday(entries, today));

  const notReached = () => setLine("That change did not reach the server. It is saved on this phone.");

  const mark = (entry: PlanEntry, task: PlanTask) => {
    setLine(null);
    writeInBackground(setTaskDone(entry, task, !isDone(entry, task.id), uid), notReached);
  };

  const adding = entries.find((e) => e.id === addingId) ?? null;
  const removingEntry = entries.find((e) => e.id === removingIds?.entryId) ?? null;
  const removingTask = removingEntry?.tasks.find((t) => t.id === removingIds?.taskId) ?? null;
  const setAdding = (entry: PlanEntry | null) => setAddingId(entry?.id ?? null);
  const setRemoving = (next: { entry: PlanEntry; task: PlanTask } | null) =>
    setRemovingIds(next ? { entryId: next.entry.id, taskId: next.task.id } : null);

  const edit = (work: () => Promise<void>) => {
    setLine(null);
    try {
      writeInBackground(work(), notReached);
    } catch (e) {
      console.error("Plan write refused", e);
      setLine("That change could not be saved. Check the task for anything too long.");
    }
  };

  const copyText = async () => {
    try {
      await navigator.clipboard.writeText(planToText(entries));
      setLine("Copied the plan.");
    } catch {
      setLine("Could not copy on this phone. Use Share from the browser instead.");
    }
  };

  return (
    <Screen title="Plan" onBack={onBack}>
      {!loaded ? (
        <p className="text-slate-400">Loading</p>
      ) : entries.length === 0 ? (
        <div className="flex flex-col gap-1 text-slate-400">
          <p>No plan yet.</p>
          <p>Paste a plan that was written up elsewhere.</p>
        </div>
      ) : (
        <>
          <div className="-mx-6 flex gap-2 overflow-x-auto px-6 pb-1" role="tablist" aria-label="Days">
            {days.map((d) => {
              const label = dayLabel(d.date ?? "");
              const on = day?.id === d.id;
              const p = planProgress(d);
              return (
                <button
                  key={d.id}
                  role="tab"
                  aria-selected={on}
                  aria-label={label.long + (d.date === today ? ", today" : "")}
                  onClick={() => setPicked(d.id)}
                  className={
                    "flex min-h-14 min-w-14 shrink-0 flex-col items-center justify-center rounded-xl px-2 " +
                    (on ? "bg-sky-500 text-slate-950" : "bg-slate-800 text-slate-300") +
                    (d.date === today && !on ? " ring-2 ring-sky-500" : "")
                  }
                >
                  <span className="text-xs">{label.weekday}</span>
                  <span className="text-lg font-semibold leading-tight">{label.day}</span>
                  <span className="text-[10px] leading-none">{p.of > 0 && p.done === p.of ? "done" : " "}</span>
                </button>
              );
            })}
            {lists.length > 0 ? (
              <button
                role="tab"
                aria-selected={showingLists}
                onClick={() => setPicked("lists")}
                className={
                  "min-h-14 shrink-0 rounded-xl px-4 text-lg font-semibold " +
                  (showingLists ? "bg-sky-500 text-slate-950" : "bg-slate-800 text-slate-300")
                }
              >
                Lists
              </button>
            ) : null}
          </div>

          {day ? (
            <DayCard
              day={day}
              isToday={day.date === today}
              who={who}
              onWho={setWho}
              editing={editing}
              onMark={(t) => mark(day, t)}
              onRemove={(t) => setRemoving({ entry: day, task: t })}
              onLow={(low) => {
                setLine(null);
                writeInBackground(setLowDay(day, low, uid), notReached);
              }}
            />
          ) : null}

          {showingLists
            ? lists.map((list) => (
                <section key={list.id} className="flex flex-col gap-3 rounded-2xl bg-slate-800 p-4">
                  <h3 className="text-xl font-semibold text-slate-100">{list.title}</h3>
                  {list.note ? <p className="text-slate-400">{list.note}</p> : null}
                  {list.tasks.length === 0 ? <p className="text-slate-400">Nothing on this list yet.</p> : null}
                  {list.tasks.map((t) => (
                    <TaskRow
                      key={t.id}
                      task={t}
                      done={isDone(list, t.id)}
                      showWho={false}
                      editing={editing}
                      onMark={() => mark(list, t)}
                      onRemove={() => setRemoving({ entry: list, task: t })}
                    />
                  ))}
                  {editing && list.tasks.length < MAX_TASKS ? (
                    <Button onClick={() => setAdding(list)} tone="quiet">
                      Add a line
                    </Button>
                  ) : null}
                </section>
              ))
            : null}
        </>
      )}

      <ErrorLine message={line} />

      <div className="flex flex-col gap-4">
        {day && day.tasks.length < MAX_TASKS ? (
          <Button onClick={() => setAdding(day)} tone="quiet">
            Add a task
          </Button>
        ) : null}
        {entries.length > 0 ? (
          <>
            <Button onClick={() => setEditing((v) => !v)} tone="quiet">
              {editing ? "Stop removing" : "Remove tasks"}
            </Button>
            <Button onClick={() => void copyText()} tone="quiet">
              Copy as text
            </Button>
          </>
        ) : null}
        <Button onClick={() => setImporting(true)} tone={entries.length === 0 ? "primary" : "quiet"}>
          Paste a plan
        </Button>
      </div>

      {adding ? (
        <TaskForm
          people={planPeople(adding)}
          isList={adding.kind === "list"}
          onSave={(task) => {
            if (adding.tasks.length >= MAX_TASKS) setLine("This day is full. Remove a task first.");
            else edit(() => addPlanTask(adding, task, uid));
            setAdding(null);
          }}
          onCancel={() => setAdding(null)}
        />
      ) : null}

      {removingEntry && removingTask ? (
        <Confirm
          title="Remove this task?"
          detail={removingTask.text}
          confirmLabel="Remove it"
          onConfirm={() => {
            edit(() => removePlanTask(removingEntry, removingTask, uid));
            setRemoving(null);
          }}
          onCancel={() => setRemoving(null)}
        />
      ) : null}

      {importing ? (
        <ImportPanel
          onImport={(text) => {
            const result = parsePlanImport(text, { moveId, uid, now: nowIso(), newId, existing: entries });
            if (!result.ok) {
              if (result.detail) console.error("Plan import refused", result.detail);
              return result.message;
            }
            try {
              writeInBackground(savePlanEntries(result.entries, uid, { change: "imported" }).written, notReached);
            } catch (e) {
              console.error("Plan import write refused", e);
              return "The plan could not be saved.";
            }
            setImporting(false);
            setLine(`Saved ${result.entries.length} entries.`);
            return null;
          }}
          onCancel={() => setImporting(false)}
        />
      ) : null}
    </Screen>
  );
}

function DayCard({
  day,
  isToday,
  who,
  onWho,
  editing,
  onMark,
  onRemove,
  onLow,
}: {
  day: PlanEntry;
  isToday: boolean;
  who: string | null;
  onWho: (who: string | null) => void;
  editing: boolean;
  onMark: (t: PlanTask) => void;
  onRemove: (t: PlanTask) => void;
  onLow: (low: boolean) => void;
}) {
  const people = planPeople(day);
  const shown = visibleTasks(day, who !== null && people.includes(who) ? who : null);
  const low = day.lowDay === true;
  const fixed = shown.filter((t) => t.time !== undefined);
  const rest = shown.filter((t) => t.time === undefined);
  const groups: Array<{ title: string; tasks: PlanTask[] }> = low
    ? [{ title: "Low-energy version", tasks: rest.filter((t) => t.tier === "low") }]
    : [
        { title: "Must", tasks: rest.filter((t) => t.tier === "must") },
        { title: "If there is energy", tasks: rest.filter((t) => t.tier === "more") },
      ];
  const progress = planProgress(day);
  const row = (t: PlanTask) => (
    <TaskRow
      key={t.id}
      task={t}
      done={isDone(day, t.id)}
      showWho={who === null}
      editing={editing}
      onMark={() => onMark(t)}
      onRemove={() => onRemove(t)}
    />
  );

  return (
    <section className="flex flex-col gap-4" aria-label={dayLabel(day.date ?? "").long}>
      <div>
        <p className="text-sm text-slate-400">
          {dayLabel(day.date ?? "").long}
          {isToday ? " · Today" : ""}
        </p>
        <h3 className="text-xl font-semibold text-slate-100">{day.title}</h3>
        {day.note ? <p className="mt-1 text-slate-300">{day.note}</p> : null}
        {progress.of > 0 ? (
          <p className="mt-1 text-slate-400">
            {progress.done} of {progress.of} {low ? "done" : progress.of === 1 ? "must done" : "musts done"}
          </p>
        ) : null}
      </div>

      {people.length > 1 ? (
        <div className="flex gap-2 overflow-x-auto" role="group" aria-label="Whose tasks">
          {[null, ...people].map((p) => (
            <button
              key={p ?? "everyone"}
              aria-pressed={who === p}
              onClick={() => onWho(p)}
              className={
                "min-h-14 shrink-0 rounded-xl px-4 text-lg " +
                (who === p ? "bg-slate-100 font-semibold text-slate-950" : "bg-slate-800 text-slate-300")
              }
            >
              {p ?? "Everyone"}
            </button>
          ))}
        </div>
      ) : null}

      {fixed.length > 0 ? <Group title="Fixed times">{fixed.map(row)}</Group> : null}
      {groups.map((g) => (g.tasks.length > 0 ? <Group key={g.title} title={g.title}>{g.tasks.map(row)}</Group> : null))}
      {shown.length === 0 ? (
        <p className="text-slate-400">{low ? "Nothing is asked today. Rest counts." : "Nothing here for this day."}</p>
      ) : null}

      <Button onClick={() => onLow(!low)} tone="quiet">
        {low ? "Show the full day" : "Switch to a low-energy day"}
      </Button>

      {day.lunch || day.dinner || day.stopAt ? (
        <div className="flex flex-col gap-1 rounded-2xl bg-slate-800 p-4 text-lg text-slate-100">
          {day.lunch ? <p><span className="text-slate-400">Lunch: </span>{day.lunch}</p> : null}
          {day.dinner ? <p><span className="text-slate-400">Dinner: </span>{day.dinner}</p> : null}
          {day.stopAt ? <p><span className="text-slate-400">Stop at: </span>{day.stopAt}</p> : null}
        </div>
      ) : null}

      {day.checkpoint ? (
        <div className="flex flex-col gap-1 rounded-2xl border border-amber-400/60 p-4">
          <p className="text-sm font-semibold text-amber-300">Checkpoint</p>
          <p className="text-lg text-slate-100">{day.checkpoint.question}</p>
          <p className="text-slate-300">If not: {day.checkpoint.ifBehind}</p>
        </div>
      ) : null}
    </section>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm font-semibold uppercase tracking-wide text-slate-400">{title}</p>
      {children}
    </div>
  );
}

function TaskRow({
  task,
  done,
  showWho,
  editing,
  onMark,
  onRemove,
}: {
  task: PlanTask;
  done: boolean;
  showWho: boolean;
  editing: boolean;
  onMark: () => void;
  onRemove: () => void;
}) {
  return (
    <div className="flex items-stretch gap-2">
      <button
        role="checkbox"
        aria-checked={done}
        onClick={onMark}
        className={"flex min-h-14 flex-1 items-start gap-3 rounded-xl p-3 text-left " + (done ? "bg-slate-800/60" : "bg-slate-800")}
      >
        <span
          aria-hidden="true"
          className={
            "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border-2 text-lg font-bold " +
            (done ? "border-emerald-400 bg-emerald-400 text-slate-950" : "border-slate-500 text-transparent")
          }
        >
          ✓
        </span>
        <span className="flex flex-col">
          <span className={"text-lg leading-snug " + (done ? "text-slate-500 line-through" : "text-slate-100")}>{task.text}</span>
          {showWho || task.time ? (
            <span className="text-sm text-slate-400">{[task.time, showWho ? task.who : null].filter(Boolean).join(" · ")}</span>
          ) : null}
        </span>
      </button>
      {editing ? (
        <button onClick={onRemove} aria-label={`Remove: ${task.text}`} className="min-h-14 min-w-14 rounded-xl bg-slate-700 text-slate-200">
          Remove
        </button>
      ) : null}
    </div>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-[60] overflow-y-auto bg-slate-900 p-6">
      <div className="flex flex-col gap-4">
        <h3 className="text-xl font-semibold text-slate-100">{title}</h3>
        {children}
      </div>
    </div>
  );
}

const TIERS: Array<{ tier: PlanTier; label: string }> = [
  { tier: "must", label: "Must" },
  { tier: "more", label: "If there is energy" },
  { tier: "low", label: "Low-energy version" },
];

function TaskForm({
  people,
  isList,
  onSave,
  onCancel,
}: {
  people: string[];
  isList: boolean;
  onSave: (task: PlanTask) => void;
  onCancel: () => void;
}) {
  const [text, setText] = useState("");
  const [who, setWho] = useState(people[0] ?? "");
  const [tier, setTier] = useState<PlanTier>("must");
  const [time, setTime] = useState("");
  const [error, setError] = useState<string | null>(null);

  const submit = () => {
    const parsed = planTaskSchema.safeParse({
      id: newId(),
      who: who.trim() || "Both",
      tier,
      text: text.trim(),
      ...(time.trim() ? { time: time.trim() } : {}),
    });
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      setError(`${String(first?.path[0] ?? "Task")}: ${first?.message ?? "not valid"}.`);
      return;
    }
    onSave(parsed.data);
  };

  return (
    <Panel title={isList ? "Add a line" : "Add a task"}>
      <Field label={isList ? "Line" : "Task"} value={text} onChange={setText} autoFocus />
      <Field label="Who" value={who} onChange={setWho} placeholder="Both" />
      {isList ? null : (
        <>
          <Field label="Fixed time, if it has one" value={time} onChange={setTime} placeholder="4:30 PM" />
          <div className="flex flex-col gap-2" role="group" aria-label="How much it matters">
            {TIERS.map((t) => (
              <button
                key={t.tier}
                aria-pressed={tier === t.tier}
                onClick={() => setTier(t.tier)}
                className={
                  "min-h-14 rounded-xl px-4 text-left text-lg " +
                  (tier === t.tier ? "bg-slate-100 font-semibold text-slate-950" : "bg-slate-800 text-slate-300")
                }
              >
                {t.label}
              </button>
            ))}
          </div>
        </>
      )}
      <ErrorLine message={error} />
      <Button onClick={submit} disabled={!text.trim()}>
        Save task
      </Button>
      <Button onClick={onCancel} tone="quiet">
        Go back
      </Button>
    </Panel>
  );
}

function ImportPanel({
  onImport,
  onCancel,
}: {
  /** Returns a sentence when the text was refused, null when it was taken. */
  onImport: (text: string) => string | null;
  onCancel: () => void;
}) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <Panel title="Paste a plan">
      <p className="text-slate-400">
        A plan written up elsewhere, in the app's plan format. A day already here is replaced by the pasted one and keeps its
        checkmarks. Days that are not in the paste are left alone.
      </p>
      <TextArea label="Plan" value={text} onChange={setText} rows={10} />
      <ErrorLine message={error} />
      <Button onClick={() => setError(onImport(text))} disabled={!text.trim()}>
        Save this plan
      </Button>
      <Button onClick={onCancel} tone="quiet">
        Go back
      </Button>
    </Panel>
  );
}
