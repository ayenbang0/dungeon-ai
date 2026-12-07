/**
 * Hand-authored 8x8 pixel sprites and the functions that pick and tint them. One job: map game things (terrain, the hero, people,
 * monsters, items on the floor, landmarks) to small opaque or transparent PixelBufs in one shared palette.
 *
 * Sprite rows use the palette keys of pixel.ts; "." is transparent (nothing is baked onto a background); digits are recolourable slots:
 * people use 1 skin, 2 hair, 3 cloth, 4 cloth shadow, 5 accent; monsters use 6 body, 7 body shadow, 8 body highlight.
 * Light comes from the top-left: highlights sit top-left, shadows bottom-right. Figures keep a margin so `outline` has room.
 */
import type { NpcRole } from "../game/state.js";
import { type Theme, type TerrainKind, TERRAIN_KINDS } from "../engine/environment.js";
import {
  PALETTE, type PixelBuf, type Rgb, blit, desaturate, dilate, downsample2x, fromRows, hashString, hash2, mix, newBuf, outline, shade,
} from "./pixel.js";

export const SPRITE_SIZE = 8;

/** Rows of one sprite: exactly 8 strings of 8 characters. */
export type SpriteRows = readonly string[];

// ---------------------------------------------------------------- terrain

const FLOORS: Readonly<Record<Theme, readonly SpriteRows[]>> = {
  dungeon: [
    ["mmmmmmmd", "mggggggd", "mgggsggd", "mggggggd", "mggggggd", "mgsggggd", "mggggggd", "dddddddd"],
    ["mmmmmmmd", "mggggggd", "mgggdggd", "mggdgggd", "mgdggggd", "mggggggd", "mggggsgd", "dddddddd"],
    ["mmmmmmmd", "mgggsggd", "dddddddd", "mmmdmmmd", "mggdgggd", "mggdgsgd", "mggdgggd", "dddddddd"],
  ],
  cave: [
    ["ttrttttt", "tttttrtt", "tgtttttt", "tttrtttt", "rtttttgt", "ttttrttt", "tttttttr", "ttrttttt"],
    ["ttttttrt", "trtttttt", "tttgtttt", "ttttrtrt", "tttttttt", "rtttsttt", "tttttrtt", "trtttttt"],
    ["tttrtttt", "ttttttrt", "rttttttt", "ttttsttt", "tttrtttt", "tttttttr", "ttrttttt", "tttttttt"],
  ],
  forest: [
    ["ffffvfff", "fjffffff", "ffffffvf", "fffjffff", "vfffffff", "ffffvfjf", "fffffffv", "ffjfffff"],
    ["fffffvff", "ffjfffff", "vffffffj", "ffffjfff", "fffffffv", "fvffffjf", "ffffvfff", "jfffffff"],
    ["fvffffff", "ffffjfff", "fffvffff", "jffffffv", "ffffffjf", "fvfffvff", "ffjfffff", "fffffffj"],
  ],
  tavern: [
    ["EEEEEEEE", "eeeeeEee", "eeeeeeee", "rrrrrrrr", "EEEEEEEE", "eeeeeeee", "eEeeeeee", "rrrrrrrr"],
    ["EEEEEEEE", "eeeeeeee", "eeeeEeee", "rrrrrrrr", "EEEEEEEE", "eeEeeeee", "eeeeeeee", "rrrrrrrr"],
    ["EEEEEEEE", "eeeeeeee", "eEeeeeee", "rrrrrrrr", "EEEEEEEE", "eeereeee", "eeereeee", "rrrrrrrr"],
  ],
  street: [
    ["vvvvvlvv", "vlvvvvvv", "vvvvfvvv", "vvlvvvvv", "vvvvvvlv", "vfvvvvvv", "vvvlvvvf", "vvvvvvvv"],
    ["vvlvvvvv", "vvvvvvfv", "vvvvlvvv", "fvvvvvvv", "vvlvvvvl", "vvvvvfvv", "vlvvvvvv", "vvvvvlvv"],
    ["vvvvvvvv", "vvlvvvvv", "vvvvvvvf", "vvvvyvvv", "vfvvvvvv", "vvvvvlvv", "vvvvvvvv", "vlvvvvvv"],
  ],
  open: [
    ["vvvvvlvv", "vlvvvvvv", "vvvvfvvv", "vvlvvvvv", "vvvvvvlv", "vfvvvvvv", "vvvlvvvf", "vvvvvvvv"],
    ["vvlvvvvv", "vvvvvvfv", "vvvvlvvv", "fvvvvvvv", "vvlvvvvl", "vvvvvfvv", "vlvvvvvv", "vvvvvlvv"],
    ["vvvvvvvv", "vvlvvvvv", "vvvvvvvf", "vvvvyvvv", "vfvvvvvv", "vvvvvlvv", "vvvvvvvv", "vlvvvvvv"],
  ],
};

const WALLS: Readonly<Record<Theme, SpriteRows>> = {
  dungeon: ["dddddddd", "SmmmdSmm", "mmmgdmmg", "ggggdggg", "dddddddd", "mdSmmmdS", "mdmmmgdm", "gdggggdg"],
  cave: ["gSmmgdmm", "mmSsmmgd", "gmmmmsmg", "dgmmgmmm", "mmgsSmmg", "mSmmmgdm", "gmmgmmSm", "dgmgdgdd"],
  forest: ["jjfvvfjj", "jfvGvvfj", "fvGvvfvj", "jfvvvffj", "jjfvfjjj", "jfvvGvfj", "jjffvfjj", "jjjjjjjj"],
  tavern: ["tttttttt", "EeerEeer", "EeerEeer", "EeeeEeer", "EeerEeer", "EeerEeer", "EeerEeer", "tttttttt"],
  street: ["tttttttt", "eerrtere", "errrtrrn", "rrnntrnn", "tttttttt", "terrtere", "trrrtrrn", "tnnntnnn"],
  open: ["gSmmgdmm", "mmSsmmgd", "gmmmmsmg", "dgmmgmmm", "mmgsSmmg", "mSmmmgdm", "gmmgmmSm", "dgmgdgdd"],
};

/**
 * Terrain sprites by kind. Full-cell kinds (water, mud, lava, ice, doors) are opaque; the rest are transparent overlays drawn over the
 * theme's floor (see `terrainBuf`). "floor" and "wall" here are the dungeon looks; other themes override them through FLOORS/WALLS.
 */
export const TERRAIN_SPRITES: Readonly<Record<TerrainKind, readonly SpriteRows[]>> = {
  floor: FLOORS.dungeon,
  wall: [WALLS.dungeon],
  pillar: [["..kkkk..", ".khhSmk.", ".khSSmk.", ".kSSmgk.", ".kSSmgk.", ".kSmggk.", ".kmmggk.", "kddddddk"]],
  boulder: [["..kkkk..", ".kShhsk.", "kShhSssk", "kShSsssk", "kSssssgk", "ksssssgk", ".kgsggk.", "..kkkk.."]],
  tree: [["..jjjj..", ".jvGGvj.", "jvGvvvfj", "jvvvvffj", "jfvvfffj", ".jfffjj.", "...rt...", "...tt..."]],
  statue: [["...hh...", "..hSSm..", "..hSSm..", ".hSSSSm.", "..hSSm..", "..hSSm..", ".hmmmmgd", ".dddddd."]],
  "door-closed": [["dttttttd", "tEeEeeet", "tEeEeeet", "tggggggt", "tEeEeyet", "tEeEeeet", "tggggggt", "tttttttt"]],
  "door-open": [["tttttttt", "tE....et", "tE....et", "tE....et", "tE....et", "tE....et", "tE....et", "tE....et"]],
  rubble: [["........", "..hS....", ".hSsm.S.", "..sgm.sm", ".S...hsg", "sm.hSgg.", "sgmsgg..", ".gg.gg.."]],
  mud: [["rrtrrrtr", "trrrrrrt", "rrteerrr", "rtrrrrtr", "rrrrtrrr", "trrerrrt", "rrrrrtrr", "rtrrrrrt"]],
  "shallow-water": [["BBBBBBBB", "BcciBBBB", "BBBBBBBB", "BBBBcciB", "BBBBBBBB", "cciBBBBB", "BBBBBBcB", "BBBBBBBB"]],
  "deep-water": [["aaaaaaaa", "abbaaaaa", "aaaabbaa", "aaaaaaaa", "abbaaaaa", "aaaabBaa", "aaaaaaaa", "aaabbaaa"]],
  pit: [["........", "..hmmm..", ".mkkkkg.", ".mkddkg.", ".mkkkkg.", ".mkkkkg.", "..mggg..", "........"]],
  lava: [["RRoRRRoR", "RoxxoRRR", "RRoooRRn", "nRRRRoRR", "RRRoxoRR", "RoRRoooR", "RRRnRRRo", "oRRRRnRR"]],
  fire: [["...x....", "..xo.x..", "..xoxo..", ".xooYox.", ".oRYYRo.", ".RRYYRR.", "..RRRR..", "...nn..."]],
  fog: [["........", "..wiw...", ".wiwwiw.", "wiwwwiwi", ".wiwwiw.", "..iwwi..", "...ii...", "........"]],
  foliage: [["..l..l..", ".lvlvlv.", "lvvfvvfl", "vfvvlvvf", ".vfvvfv.", "..vffv..", "........", "........"]],
  ice: [["iiiiiiii", "iwwciiii", "iciiiiic", "iiiiwwci", "iiiiciii", "ciiiiiii", "iiwwciic", "iiiiiiii"]],
  furniture: [["........", ".EEEEEE.", ".eeeeeer", ".eeeeeer", ".rrrrrr.", ".r....r.", ".t....t.", "........"]],
  brazier: [["...xo...", "..xoYx..", "..oYRo..", ".kkkkkk.", ".khggmk.", "..kggk..", "...kk...", "..k..k.."]],
  web: [["w..w..w.", ".w.w.w..", "..www...", "wwwwwwww", "..www...", ".w.w.w..", "w..w..w.", "........"]],
};

/** Terrain whose sprite covers the whole cell (no floor drawn beneath it). */
export const OPAQUE_TERRAIN: ReadonlySet<TerrainKind> = new Set<TerrainKind>(["wall", "door-closed", "mud", "shallow-water", "deep-water", "lava", "ice"]);

const compiled = new Map<string, PixelBuf>();
const cached = (key: string, make: () => PixelBuf): PixelBuf => {
  let b = compiled.get(key);
  if (!b) { b = make(); compiled.set(key, b); }
  return b;
};

/**
 * A pixel-art "DUNGEON" banner for the title screen (45x14). Red letters, gold rule, white panel lines.
 * Pure: the buffer is built once and reused.
 */
export function titleLogo(): PixelBuf {
  // 5x7 capitals, 1px tracking ("r" = red, "." = transparent).
  const D = ["rrr..", "r...r", "r...r", "r...r", "r...r", "r...r", "rrr.."];
  const U = ["r...r", "r...r", "r...r", "r...r", "r...r", "r...r", ".rrr."];
  const N = ["r...r", "rr..r", "r.r.r", "r..rr", "r...r", "r...r", "r...r"];
  const G = [".rrr.", "r...r", "r....", "r..rr", "r...r", "r...r", ".rr.."];
  const E = ["rrrrr", "r....", "r....", "rrrr.", "r....", "r....", "rrrrr"];
  const O = [".rrr.", "r...r", "r...r", "r...r", "r...r", "r...r", ".rrr."];
  const word = [D, U, N, G, E, O, N];
  const rows: string[] = [];
  for (let r = 0; r < 7; r++) rows.push(`..${word.map((g) => (g as string[])[r]).join(".")}..`);
  rows.push(".............................................");
  rows.push("..yyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyy..");
  rows.push("..ywwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwy..");
  rows.push("..ywwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwy..");
  rows.push("..yyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyy..");
  rows.push(".............................................");
  rows.push(".............................................");
  const w = Math.max(...rows.map((s) => s.length));
  return fromRows(rows.map((s) => s.padEnd(w, ".")), PALETTE);
}

/**
 * The 8x8 picture of terrain `kind` at cell (x, y) in `theme`: the theme's floor (one of three variants picked by a hash of the cell,
 * so the same cell always looks the same) with the terrain drawn over it. Always fully opaque. Pure and cached.
 */
export function terrainBuf(kind: TerrainKind, theme: Theme, x: number, y: number): PixelBuf {
  const v = hash2(x, y, 7);
  const variants = kind === "floor" ? FLOORS[theme] : kind === "wall" ? [WALLS[theme]] : TERRAIN_SPRITES[kind];
  const idx = v % variants.length;
  return cached(`t|${kind}|${kind === "floor" || kind === "wall" ? theme : "-"}|${idx}|${theme}`, () => {
    const rows = variants[idx] as SpriteRows;
    const sprite = fromRows(rows, PALETTE);
    if (OPAQUE_TERRAIN.has(kind) || kind === "floor") return sprite;
    const base = fromRows(FLOORS[theme][v % FLOORS[theme].length] as SpriteRows, PALETTE);
    blit(base, sprite, 0, 0);
    return base;
  });
}

// ---------------------------------------------------------------- people
const SKINS: readonly Rgb[] = [0xf0c8a0, 0xd8a878, 0xb5805a, 0x8a5a3a, 0x5e3b27, 0xe8b894];
const HAIRS: readonly Rgb[] = [0x2a1a10, 0x5a3a1a, 0xa0663a, 0xd8b050, 0x8a8a90, 0xc8c8d0, 0x883030];
const CLOTHS: readonly Rgb[] = [0x597dce, 0xd04648, 0x6daa2c, 0x8b4fa8, 0xd27d2c, 0x6dc2ca, 0xc99a5b, 0x8a5a3a];

interface PersonColors { skin: Rgb; hair: Rgb; cloth: Rgb }
const slotsOfPerson = (c: PersonColors, accent: Rgb): Record<string, Rgb> => ({ "1": c.skin, "2": c.hair, "3": c.cloth, "4": shade(c.cloth, 0.62), "5": accent });

/** Person colours derived from a hash (stable per id); `cloth` may be forced by the role. */
export function personColors(seed: string, cloth?: Rgb): PersonColors {
  const h = hashString(seed);
  return { skin: SKINS[h % SKINS.length] as Rgb, hair: HAIRS[(h >>> 4) % HAIRS.length] as Rgb, cloth: cloth ?? (CLOTHS[(h >>> 9) % CLOTHS.length] as Rgb) };
}

/** One sprite per NPC role; the exhaustive Record makes a new role without a sprite a compile error. */
export const NPC_SPRITES: Readonly<Record<NpcRole, SpriteRows>> = {
  innkeeper: ["........", "..2222..", "..1111..", ".333333.", ".13ww31Y", "..wwww..", "..wwww..", ".4k..k4."],
  smith: ["......SS", "..2222e.", "..1111e.", ".3333331", ".135531.", "..5ee5..", "..4..4..", ".kk..kk."],
  merchant: ["..EEEE..", ".EEEEEE.", "..1111..", ".333333.", ".13yy31.", "..3333..", "..4..4..", ".kk..kk."],
  guard: ["......S.", "..hhhh.E", "..h11h.E", ".hSSSSmE", ".h3553h.", "..3553..", "..d..d..", ".kk..kk."],
  priest: ["..2222..", "..1111..", ".333333.", ".13y531.", "..3553..", "..3333..", ".334433.", ".kk..kk."],
  farmer: ["..EEEE..", ".EEEEEE.", "..1111..", ".333333.", ".13333eS", "..3333.e", "..4..4.e", ".kk..kk."],
  noble: ["..y..y..", "..yyyy..", "..1111..", ".335533.", ".135531.", "..3553..", "..3333..", ".4k..k4."],
  scholar: ["..bbbb..", ".bbbbbb.", "..1111..", ".333333.", ".13333PP", "..3333PP", "..4..4..", ".kk..kk."],
  hunter: ["..vvvv..", ".vvffvv.", "..1111..", ".vvvvvv.", "e1vvvv1.", "e.vvvv..", "e.4..4..", ".kk..kk."],
  child: ["........", "........", "..2222..", "..1111..", ".333333.", "..3443..", "..4..4..", ".kk..kk."],
  hermit: ["..2222..", ".w1111w.", ".wwwwww.", "e.3333..", "e13333..", "e.3333..", "e.4334..", ".kk..kk."],
  bard: ["..R..R..", "..2222R.", "..1111..", ".333333.", ".1E3331.", "..EE33..", "..4..4..", ".kk..kk."],
  thief: ["..dddd..", ".dddddd.", "..1kk1..", ".dddddd.", ".1dddd1S", "..dddd..", "..d..d..", ".kk..kk."],
  captive: ["..2222..", "..1111..", ".444444.", ".g4444g.", ".g4444g.", "..4444..", "..4..4..", "..1..1.."],
  traveler: ["..2222..", "..1111..", ".r3333r.", "rr3333.e", "rr3333.e", "rr4334.e", "..4..4.e", ".kk..kk."],
  elder: ["..wwww..", "..1111..", "..wwww..", "e.3333..", "e13333..", "e.3333..", "e.3333..", ".kk..kk."],
};

/** Hero look by class: heavy armour, robes or light leather. */
export type HeroKind = "armor" | "robe" | "leather";

const HERO_ROWS: Readonly<Record<HeroKind, SpriteRows>> = {
  armor: [".......w", "..hhhh.w", "..h11h.w", "BSSSSSSw", "ByS33SSy", "BB3553.e", "..S33S..", ".kk..kk."],
  robe: ["...PP...", "..PPPP..", "..P11P..", ".PPPPPPe", ".1P33P1e", "..3333.e", ".334433e", ".kkkkkk."],
  leather: ["..4444..", ".444444.", "..1111..", ".333333.", "e133331.", "e.3553..", "e.4..4..", ".kk..kk."],
};

const HERO_KIND_BY_CLASS: Readonly<Record<string, HeroKind>> = {
  barbarian: "armor", fighter: "armor", paladin: "armor", cleric: "armor",
  wizard: "robe", sorcerer: "robe", warlock: "robe", druid: "robe",
  bard: "leather", ranger: "leather", rogue: "leather", monk: "leather",
};
export const heroKindOf = (className: string): HeroKind => HERO_KIND_BY_CLASS[className.toLowerCase()] ?? "leather";

const OUTLINE = PALETTE.k as Rgb;

/** Adds the 1px dark outline that separates a figure from any terrain behind it. */
const outlined = (b: PixelBuf): PixelBuf => outline(b, OUTLINE);

/** The party leader (warm gold cloth) or a companion (teal cloth) of class `className`, outlined, 8x8, transparent around. */
export function heroSprite(className: string, companion: boolean, seed: string): PixelBuf {
  const kind = heroKindOf(className);
  return cached(`h|${kind}|${companion}|${companion ? seed : ""}`, () => {
    const colors = companion ? personColors(seed, 0x2f9c93) : personColors("hero", 0xd8a02c);
    const skin = companion ? colors.skin : (SKINS[0] as Rgb);
    const slots = { ...slotsOfPerson({ ...colors, skin }, companion ? 0xdeeed6 : 0xfff3a8), P: companion ? 0x2f9c93 : 0xd8a02c };
    return outlined(fromRows(HERO_ROWS[kind], { ...PALETTE, ...slots }));
  });
}

/** An NPC: the sprite of its role with skin, hair and cloth picked from a hash of its id. */
export function npcSprite(role: NpcRole, id: string): PixelBuf {
  const h = hashString(id);
  return cached(`n|${role}|${h}`, () => {
    const cloth = role === "guard" ? 0xb03a3a : role === "priest" ? 0xdeeed6 : role === "thief" ? undefined : role === "captive" ? 0x8a6a4a : undefined;
    const colors = personColors(id, cloth);
    const hairless = role === "elder" || role === "hermit";
    const slots = slotsOfPerson(hairless ? { ...colors, hair: 0xdeeed6 } : colors, mix(colors.cloth, 0xfff3a8, 0.5));
    return outlined(fromRows(NPC_SPRITES[role], { ...PALETTE, ...slots }));
  });
}

// ---------------------------------------------------------------- monsters

export const CREATURE_TYPES = [
  "humanoid", "beast", "undead", "dragon", "fiend", "aberration", "ooze", "construct", "giant", "plant", "elemental", "fey",
  "celestial", "monstrosity", "swarm",
] as const;
export type CreatureType = (typeof CREATURE_TYPES)[number];

/** Monster silhouettes by type; slots 6 body, 7 shadow, 8 highlight. */
export const MONSTER_SPRITES: Readonly<Record<CreatureType, SpriteRows>> = {
  humanoid: ["7.8888.7", ".6R66R6.", "..6ww6..", ".877776e", ".677776e", "..6776.e", "..7..7..", ".kk..kk."],
  beast: ["........", "7......7", "86R6666.", "w6688667", "w6666667", ".77..77.", ".7w..7w.", "........"],
  undead: ["..wwww..", ".wkwwkw.", "..wkkw..", ".SwwwwS.", "..wSSw..", ".SwwwwS.", "..S..S..", ".SS..SS."],
  dragon: ["7.....7.", "87...78.", ".86666R7", ".6688667", "7667776.", ".6666667", ".7w..w7.", "..7..7.."],
  fiend: ["w.7..7.w", ".w7777w.", ".76RR67.", "..6ww6..", ".877776.", "7.6666.7", "..6..6..", ".kk..kk."],
  aberration: ["..8888..", ".86RR68.", ".6RYYR6.", ".66RR66.", "7.6666.7", "7.7667.7", ".7.77.7.", "7..77..7"],
  ooze: ["........", "........", "..8888..", ".866666.", ".6R66R6.", ".666666.", "76666667", ".777777."],
  construct: ["..dddd..", ".SmRRmS.", ".mSSSSm.", "SSmmmmSS", "SmSSSSmS", ".mSddSm.", ".mm..mm.", ".dd..dd."],
  giant: [".778877.", ".86666R.", ".66ww66.", "8666666e", "86777766e", ".677776e", ".67..76e", ".kk..kk."],
  plant: ["..8..8..", ".888888.", "88688688", ".66RR66.", "..6666..", "7.6666.7", "..7667..", "..7..7.."],
  elemental: ["...Y....", "..YxY...", ".YxoxY..", ".xoRox..", "xoRRRox.", ".xoRox..", "..xox...", "...x...."],
  fey: ["8..88..8", ".8.88.8.", "..8R6R..", "..6666..", ".886688.", "8.6666.8", "..7..7..", "........"],
  celestial: [".Y.ww.Y.", "YYwwwwYY", ".Y1111Y.", "..wwww..", ".YwwwwY.", "..wYYw..", "..wwww..", "...ww..."],
  monstrosity: ["7..77..7", ".7.77.7.", "..6RR6..", ".w6666w.", "7.6886.7", ".667766.", "7.6..6.7", "7..77..7"],
  swarm: [".7..7...", "7..7..7.", "..7..7..", ".7..7..7", "7..7..7.", "..7..7..", ".7..7..7", "........"],
};

/** Normalises a monster catalog `type` (e.g. "Humanoid (goblinoid)") to a CreatureType; anything unknown is a monstrosity. */
export function creatureTypeOf(type: string): CreatureType {
  const t = type.toLowerCase();
  for (const c of CREATURE_TYPES) if (t.includes(c)) return c;
  return "monstrosity";
}

const BODY_TINTS: readonly Rgb[] = [0x6daa2c, 0xd27d2c, 0x597dce, 0x8b4fa8, 0xd04648, 0x8a5a3a, 0x6dc2ca, 0xd8b050, 0x4e4a4e, 0xc99a5b];

/** Body colours for a monster, stable per name; `body` tints slot 6. */
export function monsterColors(name: string): { body: Rgb } {
  return { body: BODY_TINTS[hashString(name.toLowerCase()) % BODY_TINTS.length] as Rgb };
}

/** Size classes that fill the cell (large and up) rather than fitting in it. */
export const BIG_SIZES: ReadonlySet<string> = new Set(["large", "huge", "gargantuan"]);

/**
 * A monster of catalog `type` named `name` at `size`. The silhouette is tinted from a hash of the name; Large and bigger creatures get
 * a second dilated layer so they fill more of the cell. Tiny creatures are downsampled off-centre to the bottom. Outlined, 8x8.
 */
export function monsterSprite(type: string, name: string, size: string): PixelBuf {
  const t = creatureTypeOf(type);
  const h = hashString(`${t}|${name.toLowerCase()}`);
  return cached(`m|${t}|${h % 997}|${BIG_SIZES.has(size.toLowerCase()) ? "big" : size.toLowerCase() === "tiny" ? "tiny" : "std"}`, () => {
    const body = BODY_TINTS[h % BODY_TINTS.length] as Rgb;
    const slots = { "6": body, "7": shade(body, 0.55), "8": mix(body, 0xdeeed6, 0.45), "R": 0xe03030, "Y": 0xffe080 };
    let b = outlined(fromRows(MONSTER_SPRITES[t], { ...PALETTE, ...slots }));
    if (BIG_SIZES.has(size.toLowerCase())) b = dilate(b, OUTLINE);
    if (size.toLowerCase() === "tiny") {
      const small = newBuf(8, 8);
      blit(small, downsample2x(b), 2, 4);
      b = small;
    }
    return b;
  });
}

// ---------------------------------------------------------------- things on the floor

/** A remembered marker is drawn over terrain (stairs, found traps) and forgotten loot glows on visible cells. */
const STAIRS_DOWN: SpriteRows = ["..dddd..", ".dddddd.", ".hSSShm.", ".hSSShm.", ".hdddh..", ".hSSShmd", ".hSSShmd", ".dddddd."];
const STAIRS_UP: SpriteRows = ["..dddd..", ".dSSSd..", ".dSSSd..", "..ddd...", ".hdddh..", ".hSSShm.", ".hSSShm.", ".dddddd."];
const TREASURE: SpriteRows = [".kkkkkk.", "kEEEEEEk", "keYYYYek", "kEkkkkEk", "kdYEEYdk", "kdYEEYdk", "kddddddk", ".kkkkkk."];
const CORPSE: SpriteRows = ["........", ".SSk....", "kSSkSS..", ".SkSSSk.", "..SkSSk.", ".kSSSSk.", "..kkkk..", "........"];
const TRAP_PIT: SpriteRows = ["........", "........", "..KKKK..", ".KKKKKK.", "KKKRRKKK", ".KKKKKK.", "..KKKK..", "........"];
const TRAP_DARTS: SpriteRows = [".n...n..", "..n.n...", "...n....", "SSSSS...", "...n....", "..n.n...", ".n...n..", "........"];

export const stairsDownSprite = (): PixelBuf => cached("stairs-down", () => outlined(fromRows(STAIRS_DOWN, PALETTE)));
export const stairsUpSprite = (): PixelBuf => cached("stairs-up", () => outlined(fromRows(STAIRS_UP, PALETTE)));
export const treasureSprite = (): PixelBuf => cached("treasure", () => outlined(fromRows(TREASURE, PALETTE)));
export const corpseSprite = (side: "party" | "foes"): PixelBuf => cached(`corpse|${side}`, () => {
  const tint = side === "party" ? 0x2f9c93 : 0xb03a3a;
  return outlined(fromRows(CORPSE, { ...PALETTE, S: tint }));
});
export const trapSprite = (kind: "pit" | "darts"): PixelBuf => cached(`trap|${kind}`, () => outlined(fromRows(kind === "pit" ? TRAP_PIT : TRAP_DARTS, PALETTE)));

/** A bright corner-bracket reticle: `rings` brackets drawn in order (outermost last) over the cell. */
export function reticleSprite(rings: number, color: Rgb): PixelBuf {
  return cached(`ret|${rings}|${color.toString(16)}`, () => {
    const b = newBuf(8, 8);
    const C = color;
    const put = (x: number, y: number): void => { b.px[y * 8 + x] = C; };
    for (let r = 0; r < rings; r++) {
      const o = r * 2;
      if (o + 1 >= 8 - o) break;
      for (let i = o; i < 8 - o; i++) { put(i, o); put(i, 7 - o); put(o, i); put(7 - o, i); }
    }
    return b;
  });
}

/** The four corner brackets of the targeting cursor, drawn over the finished cell. */
export const CURSOR_CORNERS: SpriteRows = ["YY....YY", "YY....YY", "........", "........", "........", "........", "YY....YY", "YY....YY"];
export const cursorSprite = (): PixelBuf => cached("cursor", () => fromRows(CURSOR_CORNERS, PALETTE));

// ---------------------------------------------------------------- landmarks

/** Distant or big places on the surface: houses, towers, portals, and sky/sea silhouettes seen from afar. All opaque-backed. */
const LANDMARK_SPRITES: Readonly<Record<string, SpriteRows>> = {
  house: ["...tt...", "..tttt..", ".tttttt.", "tttttttt", "teetteet", "tttttttt", "tddddddt", "dddddddd"],
  tower: ["...dd...", "..dSSd..", "..dSSd..", ".hdSSmh.", ".hdSSmh.", ".hdSSmh.", ".hddddh.", ".dddddd."],
  portal: ["..PPPP..", ".PxxxxP.", "PYxqxxYP", "PxxYxxYP", "PxqYxxYP", "PYxxxqYP", ".PxxxxP.", "..PPPP.."],
  gate: ["..dd.dd.", "..dS.dS.", ".hdd.ddh", ".hdd.ddh", ".hdd.ddh", ".hdd.ddh", ".hdd.ddh", ".dddddd."],
  ruin: ["dd....dd", "dd.rr.dd", "dddrrdd.", ".SdrrdS.", ".SdrrdS.", ".SdrrdS.", ".dddddd.", "dddddddd"],
  airship: ["...YY...", "..YxxY..", "...dd...", "ddddddee", "dSSSSSSd", ".dSSSSd.", "..d..d..", "........"],
  island: ["....vv..", "..vvvv..", "jvvvvvvj", "jvfvvvfj", ".tttttt.", "..tttt..", "...tt...", "........"],
  ship: ["...ww...", "...ww...", "..wwww..", "eeddddee", "edddddde", ".edddde.", "..e..e..", "........"],
  lighthouse: ["...YY...", "..YYYY..", "...ww...", "..wwww..", "..wrrw..", ".hwrrwh.", ".hwwwwh.", ".dddddd."],
};

/**
 * The sprite for a landmark, picked from its kind and name. Sky landmarks are airships or floating islands (island shapes when the
 * name says island, rock or spire); sea ones are ships or lighthouses.
 */
export function landmarkSprite(kind: string | undefined, domain: string, name: string): PixelBuf {
  const n = name.toLowerCase();
  const k = kind ?? "";
  const key = domain === "sky" ? (n.includes("island") || n.includes("rock") || n.includes("spire") ? "island" : "airship")
    : domain === "sea" ? (n.includes("light") || n.includes("beacon") || n.includes("tower") ? "lighthouse" : "ship")
    : k === "town" ? "house"
    : k === "portal" ? "portal"
    : k === "dungeon" ? "ruin"
    : n.includes("tower") ? "tower"
    : n.includes("gate") ? "gate"
    : n.includes("portal") || n.includes("circle") ? "portal"
    : n.includes("house") || n.includes("tavern") || n.includes("temple") || n.includes("market") || n.includes("hall") ? "house"
    : "ruin";
  return cached(`l|${key}`, () => outlined(fromRows(LANDMARK_SPRITES[key] as SpriteRows, PALETTE)));
}

// ---------------------------------------------------------------- item icons

/** Pixel icons for the screens that show sigils: one small hand-drawn base per item kind. */
const ITEM_ICONS: Readonly<Record<string, SpriteRows>> = {
  sword: ["......ww", ".....wSw", "....wSw.", "...wSw..", "Sw.wS...", ".SwSw...", "..yS....", ".yhh...."],
  axe: ["..SSSS..", ".SSssSS.", ".SSsSS..", "..SSh...", "...h....", "...h....", "...h....", "...h...."],
  bow: [".w...w..", "..w.w...", "...w....", "YY.w..YY", "...w....", "..w.w...", ".w...w..", "........"],
  armor: ["..dddd..", ".dSSSSd.", "dSSSSSSd", "dSwwwwSd", ".SSSSSS.", ".SSSSSS.", ".SddddS.", "..kkkk.."],
  shield: [".dddddd.", "dSSSSSSd", "dSwwSSSd", "dSwSSSd.", "dSSSSSd.", ".dSSSd..", "..dSd...", "...d...."],
  potion: ["...rr...", "...rr...", "..rrrr..", "..rRRr..", ".rRRRRr.", ".rRYYRr.", ".rRRRRr.", "..kkkk.."],
  ring: ["........", "...YY...", "..YccY..", "..c..c..", "..c..c..", "..YccY..", "...YY...", "........"],
  scroll: ["..wwww..", "..wPPw..", "..wPPw..", "..wPPw..", "..wPPw..", "..wPPw..", "..wPPw..", "..wwww.."],
  book: [".ddddd..", ".dPPPdw.", ".dPPPdw.", ".dPPPdw.", ".dPPPdw.", ".dPPPdw.", ".dddddw.", "........"],
  wand: ["......Y.", ".....Y..", "....Y...", "...Y....", "..Y.....", ".h......", "h.......", "........"],
  staff: ["..Y.....", "..Y.....", "...h....", "...h....", "...h....", "...h....", "...h....", "...h...."],
  boots: [".dd..dd.", ".dd..dd.", ".dd..dd.", ".dd..dd.", ".dd..dd.", ".dddddd.", ".dddddd.", "..kkkk.."],
  cloak: ["..PPPP..", ".PPPPPP.", ".P3333P.", ".P3333P.", ".P3333P.", ".P3333P.", ".P3PP3P.", "........"],
  gem: ["...cc...", "..cYYc..", ".cYYYYc.", "cYYccYYc", ".cYYYYc.", "..cYYc..", "...cc...", "........"],
  coin: ["...YY...", "..YxxY..", ".YxYYxY.", ".YxYYxY.", ".YxYYxY.", "..YxxY..", "...YY...", "........"],
  key: ["..YY....", "..YY....", "..YY....", "..YYYYY.", "..YY..Y.", "..YY..Y.", "........", "........"],
  default: ["...cc...", "..c..c..", ".c.YY.c.", "..cYYc..", "..cYYc..", ".c.YY.c.", "..c..c..", "...cc..."],
};

/** Item kind words to icon keys. */
function iconKeyOf(kind: string): string {
  const k = kind.toLowerCase();
  if (/sword|dagger|blade|knife|rapier|scimitar/.test(k)) return "sword";
  if (/axe|hammer|mace|maul|pick/.test(k)) return "axe";
  if (/bow|crossbow|sling|arrow|bolt/.test(k)) return "bow";
  if (/armor|breastplate|chain|plate|leather|hide|robe|shirt/.test(k)) return "armor";
  if (/shield/.test(k)) return "shield";
  if (/potion|elixir|oil|poison|flask|vial|draught/.test(k)) return "potion";
  if (/ring/.test(k)) return "ring";
  if (/scroll|map|letter|parchment/.test(k)) return "scroll";
  if (/book|tome|manual|grimoire|spellbook/.test(k)) return "book";
  if (/wand|rod/.test(k)) return "wand";
  if (/staff|quarterstaff|pike|spear|halberd|glaive|lance|trident/.test(k)) return "staff";
  if (/boot|gauntlet|glove|bracer|helm|helmet|hat|cap|circlet|crown|mask/.test(k)) return "boots";
  if (/cloak|cape|mantle|amulet|necklace|periapt|charm|brooch|belt|bag|pack|sack|rope|lantern|torch|candle/.test(k)) return "cloak";
  if (/gem|crystal|orb|stone|pearl|diamond/.test(k)) return "gem";
  if (/coin|gold|silver|treasure|chest/.test(k)) return "coin";
  if (/key|lock/.test(k)) return "key";
  return "default";
}

/** Rarity metal: common iron, uncommon silver-blue, rare gold, very-rare violet, legendary/artifact bright ember. */
const RARITY_METAL: Readonly<Record<string, Rgb>> = {
  common: 0x757161, uncommon: 0x6dc2ca, rare: 0xd8a02c, "very rare": 0x8b4fa8, legendary: 0xffe080, artifact: 0xff9a4a, varies: 0x757161,
};

/**
 * The 8x8 pixel icon for an item: the base shape of its kind in the rarity's metal, with one seeded bright glint so same-kind items
 * still differ a little. Same inputs always give the same icon. Rarer items get brighter metal and gems.
 */
export function itemSprite(name: string, kind: string, rarity: string): PixelBuf {
  const key = iconKeyOf(kind);
  return cached(`i|${key}|${rarity}|${hashString(name.toLowerCase()) % 997}`, () => {
    const metal = RARITY_METAL[rarity] ?? (RARITY_METAL.common as Rgb);
    const bright = mix(metal, 0xffffff, 0.45);
    const dark = shade(metal, 0.55);
    const h = hashString(`${kind.toLowerCase()}|${name.toLowerCase()}`);
    const slots = { S: metal, s: dark, w: bright, Y: (h % 3 === 0 ? 0xffe080 : 0xdad45e) as Rgb };
    const b = outlined(fromRows(ITEM_ICONS[key] as SpriteRows, { ...PALETTE, ...slots }));
    // A seeded glint: one bright pixel where the name hash says, so same-kind items still differ a little.
    const gx = 1 + (h % 6), gy = 1 + ((h >>> 4) % 6);
    b.px[gy * 8 + gx] = bright;
    return b;
  });
}

