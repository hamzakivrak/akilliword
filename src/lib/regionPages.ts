import type { Region, RegionPages } from "../types";

export const REGION_PAGES: { id: RegionPages; label: string }[] = [
  { id: "all", label: "Tüm sayfalarda" },
  { id: "notFirst", label: "İlk sayfa hariç" },
  { id: "firstOnly", label: "Yalnız ilk sayfada" },
  { id: "odd", label: "Yalnız tek sayfalarda" },
  { id: "even", label: "Yalnız çift sayfalarda" },
];

/** n. sayfada (1'den) bu üst/alt bilgi görünür mü? */
export function regionOnPage(r: Region | undefined, n: number): boolean {
  switch (r?.pages || "all") {
    case "notFirst": return n > 1;
    case "firstOnly": return n === 1;
    case "odd": return n % 2 === 1;
    case "even": return n % 2 === 0;
    default: return true;
  }
}
