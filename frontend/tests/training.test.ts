import { expect, it } from "vitest";
import { selectIndex, practiceUrl, spot } from "../lib/training";
it("selects deterministically within bounds and preserves exact exercise identity", () => {
  expect(selectIndex(10, 42)).toBe(2);
  expect(selectIndex(1, 0xffffffff)).toBe(0);
  expect(
    spot({
      solution_id: "s",
      scenario_id: "public",
      version: "v1",
      combo: "KhQh",
    }),
  ).toBe("public/KhQh/v1");
  expect(practiceUrl("s", "public", "KhQh", "bet@275", "unique")).toContain(
    "action=bet%40275&review=unique",
  );
});

import {
  actionLabel,
  cardText,
  exerciseLabel,
  facing,
  formatBB,
  historyByStreet,
  type BettingEvent,
  type Prompt,
} from "../lib/training";

const history: BettingEvent[] = [
  { street: "preflop", position: "UTG", action: "fold", amount: null },
  { street: "preflop", position: "HJ", action: "fold", amount: null },
  { street: "preflop", position: "CO", action: "fold", amount: null },
  { street: "preflop", position: "BTN", action: "raise", amount: 250 },
  { street: "preflop", position: "SB", action: "fold", amount: null },
  { street: "preflop", position: "BB", action: "call", amount: 150 },
  { street: "flop", position: "BB", action: "check", amount: null },
  { street: "flop", position: "BTN", action: "check", amount: null },
  { street: "river", position: "BB", action: "check", amount: null },
];

it("labels actions in plain poker terms", () => {
  expect(actionLabel("bet@275", 550)).toBe("Bet 275 (50% pot)");
  expect(actionLabel("raise@1650", 550)).toBe("Raise to 1650");
  expect(actionLabel("call@275")).toBe("Call 275");
  expect(actionLabel("check")).toBe("Check");
});

it("formats cards and big blinds without misleading precision", () => {
  expect(cardText("AcTd")).toBe("A♣ 10♦");
  expect(cardText(["Kd", "7h"])).toBe("K♦ 7♥");
  expect(formatBB(1.20574)).toBe("1.21 BB");
  expect(formatBB(0.0000784)).toBe("<0.01 BB");
  expect(formatBB(-2.5)).toBe("−2.50 BB");
  expect(formatBB(0)).toBe("0.00 BB");
  expect(formatBB(null)).toBe("—");
});

it("groups betting history by street and describes the decision", () => {
  expect(historyByStreet(history)).toEqual([
    {
      street: "preflop",
      actions: ["UTG, HJ, CO fold", "BTN raises to 250", "SB folds", "BB calls"],
    },
    { street: "flop", actions: ["BB checks", "BTN checks"] },
    { street: "river", actions: ["BB checks"] },
  ]);
  expect(facing({ history, street: "river", position: "BTN" })).toBe(
    "BB checked to you",
  );
  expect(facing({ history, street: "turn", position: "BB" })).toBe(
    "You act first",
  );
  const prompt = {
    street: "river",
    position: "BTN",
    opponent_position: "BB",
    combo: "AcAd",
    board: ["Kd", "7h", "2s", "Tc", "9d"],
    history,
    pot: 550,
    actions: ["fold", "check", "bet@275"],
  } as Prompt;
  expect(exerciseLabel(prompt)).toBe(
    "River · BTN vs BB · A♣A♦ · K♦ 7♥ 2♠ 10♣ 9♦ · BB checked to you · pot 550 · can bet 275",
  );
});
