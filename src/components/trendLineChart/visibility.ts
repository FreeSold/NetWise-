import type { AssetClass } from "../../domain/types";

type ClassSeries = { assetClass: AssetClass };

/** Keep chart paths and point tooltips in sync with the same per-class visibility state. */
export function filterVisibleClassSeries<T extends ClassSeries>(
  series: readonly T[] | undefined,
  hiddenClasses?: ReadonlySet<AssetClass>
): T[] {
  if (!series?.length) return [];
  if (!hiddenClasses?.size) return [...series];
  return series.filter((item) => !hiddenClasses.has(item.assetClass));
}
