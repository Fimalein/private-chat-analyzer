/**
 * Size of an export file as a human reviewer experiences it. Used only to
 * warn that a preview is long; it never proves that anyone read the file.
 */
export const LONG_REVIEW_LINES = 500;
export const LONG_REVIEW_CHARACTERS = 40_000;

export type ReviewEffort = {
  lines: number;
  characters: number;
  long: boolean;
};

export function reviewEffort(content: string): ReviewEffort {
  const lines = content === ""
    ? 0
    : content.split("\n").length - (content.endsWith("\n") ? 1 : 0);
  // Count Unicode code points so emoji and CJK text are not over-counted.
  let characters = 0;
  for (let index = 0; index < content.length; index++) {
    const unit = content.charCodeAt(index);
    if (unit >= 0xd800 && unit <= 0xdbff && index + 1 < content.length) index++;
    characters++;
  }
  return {
    lines,
    characters,
    long: lines > LONG_REVIEW_LINES || characters > LONG_REVIEW_CHARACTERS,
  };
}
