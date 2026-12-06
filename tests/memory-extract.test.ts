import { describe, expect, it } from "vitest";
import { MemoryDirectiveError, parseMemoryDirectives } from "../src/memory/extract.js";

describe("parseMemoryDirectives", () => {
  // If this fails: valid GM write requests never reach the store
  it("parses a happy-path block and strips it from the text", () => {
    const gmText = [
      "You find Eldrin by the lighthouse.",
      "```memory",
      JSON.stringify({
        remember: [
          { kind: "npc", subject: "Eldrin", text: "Eldrin keeps the lighthouse.", tags: ["ally"], importance: 4 },
          { kind: "fact", subject: "Tide", text: "High tide at dusk.", importance: 2 },
        ],
        forget: ["stale-1"],
      }),
      "```",
      "He waves you closer.",
    ].join("\n");
    const parsed = parseMemoryDirectives(gmText);
    expect(parsed.remember).toHaveLength(2);
    expect(parsed.remember[0]).toMatchObject({ kind: "npc", subject: "Eldrin", importance: 4 });
    expect(parsed.remember[1]?.tags).toEqual([]);
    expect(parsed.forget).toEqual(["stale-1"]);
    expect(parsed.text).toContain("Eldrin by the lighthouse");
    expect(parsed.text).toContain("He waves you closer.");
    expect(parsed.text).not.toContain("```");
    expect(parsed.text).not.toContain("remember");
  });

  // If this fails: prose without directives is altered (or crashes)
  it("returns prose-only input unchanged with empty operations", () => {
    const parsed = parseMemoryDirectives("  Just a quiet night in Grayhaven.  ");
    expect(parsed.text).toBe("Just a quiet night in Grayhaven.");
    expect(parsed.remember).toEqual([]);
    expect(parsed.forget).toEqual([]);
  });

  // If this fails: two directives in one reply clobber each other
  it("merges multiple blocks in order", () => {
    const block = (id: string) =>
      "```memory\n" + JSON.stringify({ remember: [], forget: [id] }) + "\n```";
    const parsed = parseMemoryDirectives(`first\n${block("a")}\nmiddle\n${block("b")}\nlast`);
    expect(parsed.forget).toEqual(["a", "b"]);
    expect(parsed.text).toBe("first\n\nmiddle\n\nlast");
  });

  // If this fails: malformed GM JSON is silently dropped (memory loss)
  it("throws MemoryDirectiveError on malformed JSON", () => {
    expect(() => parseMemoryDirectives("```memory\n{nope\n```")).toThrow(MemoryDirectiveError);
    expect(() => parseMemoryDirectives("```memory\n{nope\n```")).toThrow(/block 0/);
  });

  // If this fails: invented kinds enter the store as real memories
  it("throws on unknown kind", () => {
    const bad = "```memory\n" + JSON.stringify({ remember: [{ kind: "spell", subject: "X", text: "Y", importance: 1 }] }) + "\n```";
    expect(() => parseMemoryDirectives(bad)).toThrow(MemoryDirectiveError);
  });

  // If this fails: out-of-range importance corrupts ranking weights
  it("throws on importance out of range", () => {
    const bad = (importance: number) =>
      "```memory\n" + JSON.stringify({ remember: [{ kind: "fact", subject: "X", text: "Y", importance }] }) + "\n```";
    expect(() => parseMemoryDirectives(bad(0))).toThrow(MemoryDirectiveError);
    expect(() => parseMemoryDirectives(bad(6))).toThrow(MemoryDirectiveError);
  });

  // If this fails: one bad block hides behind a good one (wrong block blamed)
  it("names the offending block index", () => {
    const good = "```memory\n" + JSON.stringify({ forget: ["a"] }) + "\n```";
    const bad = "```memory\n" + JSON.stringify({ remember: [{ kind: "nope", subject: "X", text: "Y", importance: 1 }] }) + "\n```";
    try {
      parseMemoryDirectives(`${good}\n${bad}`);
      expect.unreachable("should have thrown");
    } catch (err) {
      expect(err).toBeInstanceOf(MemoryDirectiveError);
      expect((err as MemoryDirectiveError).blockIndex).toBe(1);
    }
  });

  // If this fails: empty remember/forget arrays are rejected though valid
  it("accepts empty blocks", () => {
    const parsed = parseMemoryDirectives("```memory\n{}\n```\ndone");
    expect(parsed.text).toBe("done");
    expect(parsed.remember).toEqual([]);
    expect(parsed.forget).toEqual([]);
  });
});
