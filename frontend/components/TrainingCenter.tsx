"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Card } from "./Card";
import { requestJson } from "../lib/api";
import {
  archiveKey,
  trainingApi,
  spot,
  selectIndex,
  policyKey,
  actionLabel,
  capitalize,
  cardText,
  exerciseLabel,
  facing,
  formatBB,
  historyByStreet,
  type Prompt,
  type Archive,
  type Attempt,
  type Report,
  type Feedback,
  type Hypothesis,
} from "../lib/training";

const empty: Archive = { version: "1", attempts: [] };
async function verify(
  raw: string,
): Promise<{ archive: Archive; report: Report }> {
  if (new Blob([raw]).size > 65536)
    throw Error("Archive exceeds 64 KiB. Export and start another archive.");
  const result = await fetch(trainingApi + "report", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: raw,
  });
  if (!result.ok)
    throw Error(
      "Archive failed verification. Check its version, attempt IDs and solver references.",
    );
  return await result.json();
}
export function TrainingCenter() {
  const [prompts, setPrompts] = useState<Prompt[]>([]),
    [selected, choose] = useState("");
  const [archive, setArchive] = useState<Archive>(empty),
    [report, setReport] = useState<Report>({});
  const [archiveLocked, lockArchive] = useState(false);
  const [policy, setPolicy] = useState<Hypothesis | null>(null);
  const [session, setSession] = useState(""),
    [profile, setProfile] = useState(""),
    [street, setStreet] = useState(""),
    [position, setPosition] = useState("");
  const [focus, setFocus] = useState("all"),
    [review, setReview] = useState<{ id: string; action: string } | null>(null);
  const [feedback, show] = useState<Attempt | null>(null),
    [busy, setBusy] = useState(true),
    [error, setError] = useState(""),
    [filter, setFilter] = useState("");
  async function work(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  function apply(data: { archive: Archive; report: Report }) {
    sessionStorage.setItem(archiveKey, JSON.stringify(data.archive));
    setArchive(data.archive);
    setReport(data.report);
  }
  useEffect(() => {
    void work(async () => {
      const catalog = await requestJson<Prompt[]>(trainingApi + "exercises");
      setPrompts(catalog);
      const params = new URLSearchParams(location.search);
      const p = params.has("source")
        ? catalog.find(
            (x) =>
              x.solution_id === params.get("source") &&
              x.scenario_id === params.get("scenario") &&
              x.combo === params.get("combo"),
          )
        : catalog[0];
      if (params.has("policy") && p) {
        const h: Hypothesis = JSON.parse(params.get("policy")!);
        if (
          !["tag", "lag", "lp", "tp", "standard_gto"].includes(h.profile) ||
          !p.solution_id.startsWith("ts-")
        )
          throw Error("Incompatible training hypothesis");
        setPolicy(h);
        setProfile(h.profile);
      }
      choose(p ? spot(p) : "");
      if (!p) setError("Requested exercise unavailable.");
      if (p && params.get("review") && params.get("action"))
        setReview({ id: params.get("review")!, action: params.get("action")! });
      const active =
        sessionStorage.getItem("miracle.training.session") ??
        crypto.randomUUID();
      sessionStorage.setItem("miracle.training.session", active);
      setSession(active);
      const raw = sessionStorage.getItem(archiveKey);
      if (raw) {
        lockArchive(true);
        apply(await verify(raw));
        lockArchive(false);
      }
    });
  }, []);
  const p = prompts.find((x) => spot(x) === selected);
  const labelCounts = new Map<string, number>();
  for (const x of prompts)
    labelCounts.set(exerciseLabel(x), (labelCounts.get(exerciseLabel(x)) ?? 0) + 1);
  // Fall back to the solution ID only where two exercises would otherwise read the same.
  const labelOf = (x: Prompt) =>
    exerciseLabel(x) +
    (labelCounts.get(exerciseLabel(x))! > 1 ? ` · ${x.solution_id}` : "");
  const shownActions = p
    ? p.actions.filter((a) => !(a === "fold" && p.actions.includes("check")))
    : [];
  const eligible = prompts.filter(
    (x) =>
      (!street || x.street === street) &&
      (!position || x.position === position) &&
      (!profile || x.solution_id.startsWith("ts-")),
  );
  const misses = archive.attempts
    .filter(
      (a) =>
        (a.feedback.loss_bb ?? 0) > 0 &&
        policyKey(a.submission.hypothesis) ===
          policyKey(profile ? (policy ?? { name: profile, profile }) : null),
    )
    .sort((a, b) => b.feedback.loss_bb! - a.feedback.loss_bb!);
  const pool =
    focus === "all"
      ? eligible
      : eligible.filter((x) =>
          misses.some((a) => spot(a.submission) === spot(x)),
        );
  function nextExercise() {
    if (!pool.length) return;
    if (focus === "highest") {
      const match = misses.find((a) =>
        pool.some((x) => spot(x) === spot(a.submission)),
      );
      if (match) pick(spot(match.submission));
    } else {
      const seed = crypto.getRandomValues(new Uint32Array(1))[0];
      pick(spot(pool[selectIndex(pool.length, seed)]));
    }
  }
  function pick(id: string) {
    choose(id);
    show(null);
    setReview(null);
  }
  async function save(data: Archive) {
    apply(await verify(JSON.stringify(data)));
  }
  async function submit(action: string) {
    if (!p) return;
    const submission = {
      solution_id: p.solution_id,
      scenario_id: p.scenario_id,
      combo: p.combo,
      version: p.version,
      action,
      hypothesis: profile ? (policy ?? { name: profile, profile }) : null,
    };
    const result = await requestJson<Feedback>(
      trainingApi + "grade",
      submission,
    );
    const a: Attempt = {
      submission,
      retry: archive.attempts.some(
        (x) =>
          spot(x.submission) === spot(submission) &&
          policyKey(x.submission.hypothesis) ===
            policyKey(submission.hypothesis),
      ),
      origin: review ? "review" : "practice",
      feedback: result,
      street: p.street,
      position: p.position,
      id: review?.id ?? crypto.randomUUID(),
      session,
      time: new Date().toISOString(),
    };
    if (archive.attempts.some((x) => x.id === a.id))
      throw Error("This reviewed decision is already saved.");
    await save({ ...archive, attempts: [...archive.attempts, a] });
    show(a);
  }
  const sessions = new Set(archive.attempts.map((a) => a.session));
  const graded = archive.attempts.filter(
    (a) => a.feedback.status === "graded",
  ).length;
  return (
    <main className="training-center">
      <header>
        <h1>Training Center</h1>
        <p>Practice a decision against an exact solver record.</p>
      </header>
      {error && <p role="alert">{error}</p>}
      {archive.attempts.length ? (
        <section aria-label="Practice statistics" className="training-stats">
          {Object.entries({
            Sessions: sessions.size,
            Decisions: archive.attempts.length,
            Graded: graded,
            Ungraded: archive.attempts.length - graded,
            "Avg GTO loss / decision": formatBB(report.GTO?.average_bb),
            "Avg model loss / decision": formatBB(report.Model?.average_bb),
          }).map(([label, v]) => (
            <div className="study-card" key={label}>
              <small>{label}</small>
              <h2>{v}</h2>
            </div>
          ))}
        </section>
      ) : (
        <p className="training-empty">
          No decisions yet. Pick an action below to start tracking your EV loss.
        </p>
      )}
      <fieldset disabled={busy || archiveLocked} className="study-card">
        <legend>Decision practice</legend>
        <div className="training-controls">
          <label>
            Benchmark
            <select
              value={profile}
              onChange={(e) => {
                setPolicy(null);
                setProfile(e.target.value);
                pick("");
              }}
            >
              {["", "standard_gto", "tag", "lag", "tp", "lp"].map((x) => (
                <option key={x} value={x}>
                  {x ? "Model · " + x.toUpperCase() : "GTO equilibrium"}
                </option>
              ))}
            </select>
          </label>
          <label>
            Street
            <select
              value={street}
              onChange={(e) => {
                setStreet(e.target.value);
                pick("");
              }}
            >
              {["", "turn", "river"].map((x) => (
                <option key={x} value={x}>
                  {x ? capitalize(x) : "All streets"}
                </option>
              ))}
            </select>
          </label>
          <label>
            Position
            <select
              value={position}
              onChange={(e) => {
                setPosition(e.target.value);
                pick("");
              }}
            >
              {["", "BTN", "BB"].map((x) => (
                <option key={x} value={x}>
                  {x || "Both seats"}
                </option>
              ))}
            </select>
          </label>
          <label>
            Practice focus
            <select
              value={focus}
              onChange={(e) => {
                setFocus(e.target.value);
                pick("");
              }}
            >
              <option value="all">Random supported decisions</option>
              <option value="missed">Repeat measured losses</option>
              <option value="highest">Highest measured loss</option>
            </select>
          </label>
        </div>
        <label className="field">
          Exercise
          <select
            aria-label="Exercise"
            value={selected}
            onChange={(e) => pick(e.target.value)}
          >
            <option value="">Select an exercise</option>
            {pool.map((x) => (
              <option key={spot(x)} value={spot(x)}>
                {labelOf(x)}
              </option>
            ))}
          </select>
        </label>
        <button disabled={!pool.length} onClick={nextExercise}>
          Next exercise
        </button>
        {p && (
          <>
            <div className="training-spot">
              <div>
                <small>Your hand</small>
                <div className="training-cards">
                  {(p.combo.match(/../g) ?? []).map((c) => (
                    <Card key={c} value={c} />
                  ))}
                </div>
              </div>
              <div>
                <small>Board</small>
                <div className="training-cards">
                  {p.board.map((c) => (
                    <Card key={c} value={c} />
                  ))}
                </div>
              </div>
            </div>
            <h2 className="training-situation">
              {capitalize(p.street)} · You&apos;re on the {p.position} vs{" "}
              {p.opponent_position} · {facing(p)}
            </h2>
            <p className="training-meta">
              Pot {p.pot.toLocaleString("en-US")} ({formatBB(p.pot / p.blind)}){" "}
              · Effective stack {p.effective_stack.toLocaleString("en-US")} (
              {formatBB(p.effective_stack / p.blind)}) ·
              Blinds {p.blind / 2}/{p.blind}
            </p>
            <ol className="training-history" aria-label="Betting so far">
              {historyByStreet(p.history).map((s) => (
                <li key={s.street}>
                  <b>{capitalize(s.street)}:</b> {s.actions.join(", ")}
                </li>
              ))}
            </ol>
            <details>
              <summary>Solver assumptions</summary>
              {p.assumptions.map((a) => (
                <p key={a}>{a}</p>
              ))}
            </details>
            <div className="training-actions">
              {review ? (
                <button
                  disabled={!!feedback}
                  onClick={() => void work(() => submit(review.action))}
                >
                  Save reviewed action: {actionLabel(review.action, p.pot)}
                </button>
              ) : (
                shownActions.map((a) => (
                  <button
                    key={a}
                    disabled={!!feedback}
                    onClick={() => void work(() => submit(a))}
                  >
                    {actionLabel(a, p.pot)}
                  </button>
                ))
              )}
            </div>
            {feedback && (
              <div aria-live="polite" className="training-feedback">
                <h3>
                  {feedback.feedback.status === "ungraded"
                    ? "Ungraded"
                    : feedback.feedback.loss === 0
                      ? "Best action"
                      : "EV loss: " + formatBB(feedback.feedback.loss_bb)}
                </h3>
                {feedback.feedback.status === "ungraded" ? (
                  <p>{feedback.feedback.reason}</p>
                ) : (
                  <p>
                    You chose {actionLabel(feedback.submission.action, p.pot)}
                    {feedback.feedback.loss === 0
                      ? ", the highest-EV action."
                      : ". Best: " +
                        feedback.feedback.best
                          .map((a) => actionLabel(a, p.pot))
                          .join(" or ") +
                        "."}
                  </p>
                )}
                {feedback.feedback.action_ev && (
                  <table className="training-ev">
                    <thead>
                      <tr>
                        <th>Action</th>
                        <th>EV</th>
                        <th>Solver frequency</th>
                        {profile && <th>Vs. model</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {Object.entries(feedback.feedback.action_ev).map(
                        ([a, v]) => {
                          const freq = feedback.feedback.frequencies?.[a] ?? 0;
                          return (
                            <tr
                              key={a}
                              className={
                                a === feedback.submission.action
                                  ? "chosen"
                                  : undefined
                              }
                            >
                              <td>{actionLabel(a, p.pot)}</td>
                              <td title={`${v} chips`}>
                                {formatBB(v / p.blind)}
                              </td>
                              <td>
                                <meter min={0} max={1} value={freq} />{" "}
                                {(freq * 100).toFixed(1)}%
                              </td>
                              {profile && (
                                <td>
                                  {(
                                    (feedback.feedback.response?.[a] ?? 0) * 100
                                  ).toFixed(1)}
                                  %
                                </td>
                              )}
                            </tr>
                          );
                        },
                      )}
                    </tbody>
                  </table>
                )}
                {profile && (
                  <p>
                    Against the {policy?.name ?? profile} model: gain from
                    exploiting{" "}
                    {formatBB(
                      feedback.feedback.model_gain === null
                        ? null
                        : feedback.feedback.model_gain / p.blind,
                    )}{" "}
                    · cost if the opponent plays GTO instead{" "}
                    {formatBB(
                      feedback.feedback.equilibrium_cost === null
                        ? null
                        : feedback.feedback.equilibrium_cost / p.blind,
                    )}
                  </p>
                )}
                <details>
                  <summary>How this was graded</summary>
                  <p>
                    {feedback.feedback.reason}. EV is the acting player&apos;s
                    expected value for each action in this solver tree; EV loss
                    is the gap to the best action.
                  </p>
                  {profile && (
                    <>
                      <p>
                        The opponent model&apos;s opening rate and any row
                        overrides apply only at the spots they name; everything
                        else follows the solver&apos;s baseline equilibrium.
                      </p>
                      <pre>
                        {JSON.stringify(feedback.submission.hypothesis, null, 2)}
                      </pre>
                    </>
                  )}
                  <p>
                    {p.solver} · {p.accuracy}
                  </p>
                </details>
                <button onClick={() => pick(selected)}>Retry exercise</button>{" "}
                <Link
                  href={
                    "/?" + new URLSearchParams({source:p.solution_id, scenario:p.scenario_id, combo:p.combo})
                  }
                >
                  Inspect in Study
                </Link>
              </div>
            )}
          </>
        )}
      </fieldset>
      <section className="study-card">
        <h2>Session history</h2>
        <p>
          Tab-scoped · Up to 64 attempts or 64 KiB. Export for a durable copy.
          EV loss measures decision quality within this library, in big blinds.
        </p>
        {!graded && <p>No graded decisions yet.</p>}
        <label>
          Filter history{" "}
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Scenario, position or street"
          />
        </label>
        {archive.attempts
          .slice()
          .reverse()
          .filter((a) =>
            [a.submission.solution_id, a.position, a.street]
              .join(" ")
              .toLowerCase()
              .includes(filter.toLowerCase()),
          )
          .map((a) => (
            <details key={a.id}>
              <summary>
                {new Date(a.time).toLocaleString()} · {a.position}{" "}
                {cardText(a.submission.combo).replace(" ", "")} ·{" "}
                {actionLabel(a.submission.action)} ·{" "}
                {a.feedback.loss_bb === null
                  ? "Ungraded"
                  : "EV loss " + formatBB(a.feedback.loss_bb)}
              </summary>
              <p>
                {a.origin} · {a.retry ? "Retry" : "First attempt"} ·{" "}
                {a.submission.solution_id} ·{" "}
                {a.submission.hypothesis?.name ?? "GTO"} · {a.feedback.reason}
              </p>
              <button
                disabled={busy}
                onClick={() =>
                  void work(() =>
                    save({
                      ...archive,
                      attempts: archive.attempts.filter((x) => x.id !== a.id),
                    }),
                  )
                }
              >
                Delete attempt
              </button>
            </details>
          ))}
        {misses.length > 0 && (
          <aside>
            <h3>Practice recommendation</h3>
            <p>
              Largest measured loss for this benchmark:{" "}
              {misses[0].submission.solution_id},{" "}
              {cardText(misses[0].submission.combo).replace(" ", "")} (
              {formatBB(misses[0].feedback.loss_bb)}).
            </p>
            <button
              onClick={() => {
                const a = misses[0];
                setStreet("");
                setPosition("");
                setFocus("all");
                setProfile(a.submission.hypothesis?.profile ?? "");
                setPolicy(a.submission.hypothesis);
                pick(spot(a.submission));
              }}
            >
              Revisit this decision
            </button>
          </aside>
        )}
        <details>
          <summary>Session trends and recurring losses</summary>
          {["GTO", "Model"].map((mode) => {
            const rows = Object.entries(report).filter(
              ([k, v]) =>
                k.startsWith(mode + " · session ") && v.average_bb !== null,
            );
            const peak = Math.max(
              0.000001,
              ...rows.map(([, v]) => v.average_bb!),
            );
            return (
              <section key={mode}>
                <h3>{mode} · mean loss per recorded session</h3>
                {rows.length ? (
                  rows.map(([key, v]) => (
                    <p key={key}>
                      {key.split("session ")[1].slice(0, 8)}{" "}
                      <meter min={0} max={peak} value={v.average_bb!} />{" "}
                      {formatBB(v.average_bb)}
                    </p>
                  ))
                ) : (
                  <p>No graded sessions.</p>
                )}
              </section>
            );
          })}
          {Object.entries(report)
            .filter(([k, v]) => k.includes(" · weakness ") && v.count > 1)
            .map(([k, v]) => (
              <p key={k}>
                {k} · {v.count} measured losses, including retries
              </p>
            ))}
        </details>
        <details>
          <summary>
            Performance by session, street, position and scenario
          </summary>
          {Object.entries(report).map(([key, m]) => (
            <p key={key}>
              {key} · {m.graded}/{m.count} graded · mean{" "}
              {formatBB(m.average_bb)} · total {formatBB(m.total_bb)}
            </p>
          ))}
        </details>
        <button
          onClick={() => {
            const id = crypto.randomUUID();
            setSession(id);
            sessionStorage.setItem("miracle.training.session", id);
            pick("");
          }}
        >
          Begin new session
        </button>
        <button
          onClick={() => {
            const url = URL.createObjectURL(
              new Blob(
                [sessionStorage.getItem(archiveKey) ?? JSON.stringify(archive)],
                { type: "application/json" },
              ),
            );
            const a = document.createElement("a");
            a.href = url;
            a.download = "miracle-training.json";
            a.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
          }}
        >
          Export history
        </button>
        <label>
          Replace from JSON{" "}
          <input
            disabled={busy}
            type="file"
            accept=".json"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file)
                void work(async () => {
                  if (file.size > 65536) throw Error("Archive exceeds 64 KiB");
                  apply(await verify(await file.text()));
                  lockArchive(false);
                  show(null);
                });
            }}
          />
        </label>
        <button
          disabled={busy}
          onClick={() => {
            if (confirm("Delete training history in this tab?"))
              void work(async () => {
                await save(empty);
                lockArchive(false);
                show(null);
              });
          }}
        >
          Reset history
        </button>
      </section>
    </main>
  );
}
