import { splitPinyin } from "@/lib/pinyin";

const HAN = /\p{Script=Han}/u;

/** Return one reading per Han character only when the counts agree. */
export function alignPinyinToHanzi(zh: string, pinyin: string): string[] | null {
  const chars = Array.from(zh).filter((ch) => HAN.test(ch));
  if (!chars.length || !pinyin.trim() || /\d/.test(pinyin)) return null;
  const runs = pinyin.normalize("NFC").match(/[\p{Script=Latin}\p{M}]+/gu) ?? [];
  const readings = runs.flatMap((run) => splitPinyin(run) ?? []);
  return readings.length === chars.length ? readings : null;
}
