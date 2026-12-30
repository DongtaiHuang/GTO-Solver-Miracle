export const archiveKey = "miracle.training.v1";
export const trainingApi = "/api/strategy/training/";
export type Exercise = {
  solution_id: string;
  scenario_id: string;
  version: string;
  combo: string;
};
export type BettingEvent = {
  street: string;
  position: string;
  action: string;
  amount: number | null;
};
export type Prompt = Exercise & {
  position: string;
  opponent_position: string;
  street: string;
  board: string[];
  pot: number;
  blind: number;
  effective_stack: number;
  actions: string[];
  history: BettingEvent[];
  assumptions: string[];
  solver: string;
  accuracy: string;
};
export type Hypothesis = {
  name: string;
  profile: string;
  opening_bet?: number | null;
  overrides?: {
    node: string;
    combo: string;
    probabilities: Record<string, number>;
  }[];
};
export type Submission = Exercise & {
  action: string;
  hypothesis: Hypothesis | null;
};
export type Feedback = {
  status: "graded" | "ungraded";
  reason: string;
  frequencies: Record<string, number> | null;
  action_ev: Record<string, number> | null;
  best: string[];
  loss: number | null;
  loss_bb: number | null;
  response: Record<string, number> | null;
  model_gain: number | null;
  equilibrium_cost: number | null;
};
export type Attempt = {
  retry: boolean;
  origin: "practice" | "review";
  id: string;
  session: string;
  time: string;
  submission: Submission;
  feedback: Feedback;
  street: string;
  position: string;
};
export type Archive = { version: "1"; attempts: Attempt[] };
export type Report = Record<
  string,
  {
    count: number;
    graded: number;
    total_bb: number | null;
    average_bb: number | null;
  }
>;
export function policyKey(h: Hypothesis | null) {
  return h
    ? JSON.stringify([
        h.profile,
        h.opening_bet ?? null,
        (h.overrides ?? [])
          .map((o) => [o.node, o.combo, Object.entries(o.probabilities).sort()])
          .sort(),
      ])
    : "equilibrium";
}
export function spot(p: Exercise) {
  return [p.scenario_id, p.combo, p.version].join("/");
}
export function practiceUrl(
  source: string,
  scenario: string,
  combo: string,
  action?: string,
  review?: string,
) {
  const query = new URLSearchParams({ source, scenario, combo });
  if (action && review) {
    query.set("action", action);
    query.set("review", review);
  }
  return "/training?" + query;
}
export function selectIndex(length: number, seed: number) {
  return Math.floor(
    (((Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296) * length,
  );
}

const suits: Record<string, string> = { c: "♣", d: "♦", h: "♥", s: "♠" };
/** "AcTd" or ["Ac", "Td"] → "A♣10♦" */
export function cardText(cards: string | string[]) {
  const list = typeof cards === "string" ? cards.match(/../g) ?? [] : cards;
  return list
    .map((c) => (c[0] === "T" ? "10" : c[0]) + (suits[c[1]] ?? c[1]))
    .join(" ");
}
export function capitalize(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
/** Formats a big-blind amount; tiny non-zero values never round to a misleading 0.00. */
export function formatBB(value: number | null | undefined) {
  if (value === null || value === undefined) return "—";
  if (value !== 0 && Math.abs(value) < 0.005)
    return (value < 0 ? "−" : "") + "<0.01 BB";
  return value.toFixed(2).replace("-", "−") + " BB";
}
/** "bet@275" with a 550 pot → "Bet 275 (50% pot)" */
export function actionLabel(key: string, pot?: number) {
  const [action, raw] = key.split("@");
  const amount = raw === undefined ? null : Number(raw);
  const name = action === "all_in" ? "All-in" : capitalize(action);
  if (amount === null) return name;
  if (action === "raise") return `Raise to ${amount}`;
  const share =
    action === "bet" && pot ? ` (${Math.round((amount / pot) * 100)}% pot)` : "";
  return `${name} ${amount}${share}`;
}
const verbs: Record<string, string> = {
  fold: "folds",
  check: "checks",
  call: "calls",
  bet: "bets",
  raise: "raises to",
  all_in: "goes all-in",
};
function describe(e: BettingEvent) {
  const verb = verbs[e.action] ?? e.action;
  return `${e.position} ${verb}${e.amount !== null && e.action !== "call" ? " " + e.amount : ""}`;
}
/** Groups public betting events by street; consecutive folds are collapsed. */
export function historyByStreet(history: BettingEvent[]) {
  const streets: { street: string; actions: string[] }[] = [];
  let folds: string[] = [];
  const flush = (into: string[]) => {
    if (folds.length) into.push(`${folds.join(", ")} fold${folds.length > 1 ? "" : "s"}`);
    folds = [];
  };
  for (const e of history) {
    let current = streets.at(-1);
    if (!current || current.street !== e.street) {
      if (current) flush(current.actions);
      current = { street: e.street, actions: [] };
      streets.push(current);
    }
    if (e.action === "fold" && e.amount === null) folds.push(e.position);
    else {
      flush(current.actions);
      current.actions.push(describe(e));
    }
  }
  if (streets.length) flush(streets.at(-1)!.actions);
  return streets;
}
/** What the hero faces on the decision street, e.g. "BB checked to you". */
export function facing(p: Pick<Prompt, "history" | "street" | "position">) {
  const last = p.history.filter((e) => e.street === p.street).at(-1);
  if (!last || last.position === p.position) return "You act first";
  const verb: Record<string, string> = {
    check: "checked to you",
    bet: `bet ${last.amount}`,
    raise: `raised to ${last.amount}`,
    call: "called",
    all_in: "went all-in",
  };
  return `${last.position} ${verb[last.action] ?? last.action}`;
}
/**
 * A readable exercise label, e.g.
 * "River · BTN vs BB · A♣A♦ · K♦ 7♥ 2♠ 10♣ 9♦ · BB checked to you · pot 550 · can bet 275".
 * Pot, sizings and an aggressive previous street separate the same hand in different trees.
 */
export function exerciseLabel(p: Prompt) {
  const sizes = p.actions
    .filter((a) => a.includes("@"))
    .map((a) => actionLabel(a).toLowerCase());
  const streets = historyByStreet(p.history).filter((s) => s.street !== p.street);
  const previous = streets.at(-1);
  // Only an aggressive previous street changes the spot enough to name it.
  const prior =
    previous && previous.street !== "preflop" &&
    previous.actions.some((a) => !a.endsWith("checks"))
      ? [`${previous.street}: ${previous.actions.join(", ")}`]
      : [];
  return [
    capitalize(p.street),
    `${p.position} vs ${p.opponent_position}`,
    cardText(p.combo).replace(" ", ""),
    cardText(p.board),
    ...prior,
    facing(p),
    `pot ${p.pot}`,
    ...(sizes.length ? ["can " + sizes.join(" or ")] : []),
  ].join(" · ");
}
