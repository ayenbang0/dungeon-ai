/**
 * GM memory directives: structured write requests embedded in GM prose.
 *
 * One job: find every fenced ```memory JSON block in GM text, validate it
 * strictly, and return the remember/forget operations plus the text with the
 * blocks stripped.
 *
 * Contract:
 * - Block shape: {"remember": [{kind, subject, text, tags, importance}], "forget": [ids]};
 *   both keys optional (default []); objects are strict (unknown keys rejected).
 * - kind must be a known MemoryKind; importance an int 1-5; ids non-empty strings.
 * - Any block that is not valid JSON or fails schema throws MemoryDirectiveError
 *   naming the block index; invalid blocks are never silently dropped.
 * - On success every block is stripped from the returned text; runs of 3+
 *   newlines collapse to two and the result is trimmed.
 */
import { z } from "zod";
import { MemoryKind } from "./types.js";

/** Thrown when a ```memory block is malformed or invalid. Carries the 0-based block index. */
export class MemoryDirectiveError extends Error {
  /** 0-based index of the offending ```memory block in the input. */
  readonly blockIndex: number;
  /**
   * Builds the error. Pre: message non-empty. Post: name is "MemoryDirectiveError".
   */
  constructor(blockIndex: number, message: string) {
    super(`invalid memory directive in block ${blockIndex}: ${message}`);
    this.name = "MemoryDirectiveError";
    this.blockIndex = blockIndex;
  }
}

/** One validated remember operation. Tags default to []; all fields required otherwise. */
export const RememberDirectiveSchema = z
  .object({
    kind: MemoryKind,
    subject: z.string().min(1),
    text: z.string().min(1),
    tags: z.array(z.string()).default([]),
    importance: z.number().int().min(1).max(5),
  })
  .strict();
/** One validated remember operation. */
export type RememberDirective = z.infer<typeof RememberDirectiveSchema>;

/** Whole ```memory block shape. Both keys optional; unknown keys rejected. */
export const MemoryDirectiveBlockSchema = z
  .object({
    remember: z.array(RememberDirectiveSchema).default([]),
    forget: z.array(z.string().min(1)).default([]),
  })
  .strict();
/** Whole ```memory block shape. */
export type MemoryDirectiveBlock = z.infer<typeof MemoryDirectiveBlockSchema>;

/** Parsed result: stripped prose plus validated operations in block order. */
export interface ParsedDirectives {
  /** GM text with every ```memory block removed. */
  readonly text: string;
  /** Remember operations, concatenated across blocks in order. */
  readonly remember: readonly RememberDirective[];
  /** Ids to forget, concatenated across blocks in order. */
  readonly forget: readonly string[];
}

const FENCE_RE = /```memory\s*\n([\s\S]*?)```/g;

/**
 * Parses and strips ```memory blocks from GM text.
 * Pre: any string. Post: {text without blocks, remember, forget}; no block =>
 * {input unchanged, [], []}.
 * Throws: MemoryDirectiveError naming the block index on malformed JSON or schema failure.
 */
export function parseMemoryDirectives(gmText: string): ParsedDirectives {
  const remember: RememberDirective[] = [];
  const forget: string[] = [];
  let blockIndex = -1;
  const text = gmText.replace(FENCE_RE, (_fence, jsonText: string) => {
    blockIndex++;
    const index = blockIndex;
    let parsed: unknown;
    try {
      parsed = JSON.parse(jsonText);
    } catch (err) {
      throw new MemoryDirectiveError(index, `malformed JSON: ${(err as Error).message}`);
    }
    const result = MemoryDirectiveBlockSchema.safeParse(parsed);
    if (!result.success) {
      throw new MemoryDirectiveError(
        index,
        result.error.issues.map((iss) => `${iss.path.join(".") || "(root)"}: ${iss.message}`).join("; "),
      );
    }
    remember.push(...result.data.remember);
    forget.push(...result.data.forget);
    return "";
  });
  return { text: text.replace(/\n{3,}/g, "\n\n").trim(), remember, forget };
}
