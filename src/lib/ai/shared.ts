/** Constants and types shared by the AI fill route and the capture form (no zod, keeps the browser bundle small). */
import type { Karat } from "@/lib/pricing";

export const CATEGORIES = ["Bangle", "Ring", "Chain", "Necklace", "Earrings", "Pendant", "Bracelet", "Set", "Other"] as const;
export type Category = (typeof CATEGORIES)[number];
export const DESC_LANGS = ["en", "ar", "hi", "ml"] as const;
export type DescLang = (typeof DESC_LANGS)[number];
export type Descriptions = Partial<Record<DescLang, string>>;

/** Whether the main photo shows the piece's clasp: "none" when this kind of piece has no clasp. */
export const CLASP = ["visible", "hidden", "none"] as const;
export type Clasp = (typeof CLASP)[number];

/** Where the piece itself is in the photo, as fractions of the width and height (0 to 1). */
export type PieceBox = { x0: number; y0: number; x1: number; y1: number };

export type AiSuggestions = {
  name: string | null;
  category: Category;
  karat: Karat | null;
  weight_g: string | null;
  descriptions: Descriptions;
  clasp: Clasp;
  box: PieceBox | null;
};

/** Close-up photos staff can add after the main photo. */
export const CLOSEUP_PARTS = ["clasp", "back", "hallmark", "stones", "detail"] as const;
export type CloseUpPart = (typeof CLOSEUP_PARTS)[number];
export type Part = "main" | CloseUpPart;
export const MAX_CLOSEUPS = 6;

/** Usually fastened with a clasp: when the AI can't see one, staff are asked for a close-up. */
export const CLASP_CATEGORIES: readonly Category[] = ["Chain", "Necklace", "Bracelet", "Set", "Pendant"];
/** On the piece page, these get a "No clasp photo" note until a clasp close-up is added. */
export const CLASP_NOTE_CATEGORIES: readonly Category[] = ["Chain", "Necklace", "Bracelet", "Set"];

/** Ask for a clasp close-up? Only when the AI says it's hidden on a piece that has one, and none was added yet. */
export function needsClaspPhoto(category: Category | null, clasp: Clasp | null | undefined, hasClaspCloseUp: boolean): boolean {
  return !!category && clasp === "hidden" && CLASP_CATEGORIES.includes(category) && !hasClaspCloseUp;
}
