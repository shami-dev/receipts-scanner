import type { CSSProperties } from "react";

/** Custom properties, which React's style type doesn't know. */
export const vars = (
	properties: Record<`--${string}`, string | number | undefined>,
): CSSProperties => properties as CSSProperties;
