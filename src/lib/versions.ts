import { kvGet, kvSet } from "./storage";
import type { DocTab } from "../types";

export interface DocVersion {
  id: string;
  at: number;
  label: string;
  auto: boolean;
  doc: any;
  page: DocTab["page"];
  baseFont: string;
  baseSize: number;
}

const keyOf = (title: string) => "versions:" + title.replace(/\.[^.]+$/, "").toLowerCase();
const MAX = 30;

export async function listVersions(title: string): Promise<DocVersion[]> {
  return ((await kvGet<DocVersion[]>(keyOf(title))) || []).slice().sort((a, b) => b.at - a.at);
}

export async function saveVersion(tab: DocTab, doc: any, label: string, auto: boolean): Promise<void> {
  const list = (await kvGet<DocVersion[]>(keyOf(tab.title))) || [];
  const json = JSON.stringify(doc);
  // aynı içerik üst üste kaydedilmez
  if (list.length && JSON.stringify(list[list.length - 1].doc) === json && auto) return;
  list.push({ id: "v" + Date.now().toString(36), at: Date.now(), label, auto, doc, page: tab.page, baseFont: tab.baseFont, baseSize: tab.baseSize });
  // otomatikleri sınırla; elle kaydedilenler korunur
  while (list.length > MAX) {
    const i = list.findIndex((v) => v.auto);
    list.splice(i >= 0 ? i : 0, 1);
  }
  await kvSet(keyOf(tab.title), list);
}

export async function deleteVersion(title: string, id: string): Promise<void> {
  const list = (await kvGet<DocVersion[]>(keyOf(title))) || [];
  await kvSet(keyOf(title), list.filter((v) => v.id !== id));
}
