/**
 * Late-bound engine entry points for the Sorcerer hooks. spellcast.ts uses combat.ts values at its top level, so a subclass module
 * (loaded while combat.ts is still evaluating) must not import spellcast.ts; spellcast.ts fills this in when it loads instead.
 * No imports here, so it is always fully evaluated when anyone reads it.
 */
export const late: { castSpell?: (...args: never[]) => unknown } = {};
