"use client";

import type { ReactNode } from "react";
import { createPortal } from "react-dom";

/**
 * Render a modal at the top of <body> so it is never trapped inside the
 * stacking context of the floating action dock that opened it.
 */
export function BodyPortal({ children }: { children: ReactNode }) {
  if (typeof document === "undefined") return null;
  return createPortal(children, document.body);
}
