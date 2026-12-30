import { expect, it } from "vitest";
import { count_items_ar } from "./plural_ar";

it.each([
  [1, "صنف واحد"],
  [2, "صنفين"],
  [10, "10 أصناف"],
  [12, "12 صنفاً"],
  [104, "104 أصناف"],
])("counts %i menu items", (count, text) => {
  expect(count_items_ar(count)).toBe(text);
});
