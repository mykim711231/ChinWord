import test from "node:test";
import assert from "node:assert/strict";
import { alignPinyinToHanzi } from "../src/lib/alignPinyin";

test("aligns sentence readings and ignores punctuation", () => {
  assert.deepEqual(alignPinyinToHanzi("我想吃米饭。", "Wǒ xiǎng chī mǐ fàn。"),
    ["Wǒ", "xiǎng", "chī", "mǐ", "fàn"]);
  assert.deepEqual(alignPinyinToHanzi("请给我一把勺子。", "Qǐng gěi wǒ yì bǎ sháozi."),
    ["Qǐng", "gěi", "wǒ", "yì", "bǎ", "sháo", "zi"]);
});

test("falls back when readings cannot be safely aligned", () => {
  assert.equal(alignPinyinToHanzi("花儿", "huār"), null);
  assert.equal(alignPinyinToHanzi("你好", "ni3 hao3"), null);
});
