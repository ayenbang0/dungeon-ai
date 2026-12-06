import { describe, expect, it } from "vitest";
import { selfCubeCenter } from "../src/engine/spellcast.js";

describe("cube from Self (Thunderwave)", () => {
  it("sits against the caster and faces the target, however far the target is", () => {
    // 15 ft cube = 3 cells: centre 2 cells out, so it covers cells 1 to 3 from the caster.
    expect(selfCubeCenter({ x: 5, y: 5 }, { x: 20, y: 5 }, 15)).toEqual({ x: 7, y: 5 });
    expect(selfCubeCenter({ x: 5, y: 5 }, { x: 5, y: 0 }, 15)).toEqual({ x: 5, y: 3 });
    expect(selfCubeCenter({ x: 5, y: 5 }, { x: 9, y: 9 }, 15)).toEqual({ x: 7, y: 7 });
  });
});
