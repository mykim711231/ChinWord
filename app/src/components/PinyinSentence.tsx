import { alignPinyinToHanzi } from "@/lib/alignPinyin";

const HAN = /\p{Script=Han}/u;

export function PinyinSentence({
  zh, pinyin, word, showHanzi = true, showPinyin = true,
}: {
  zh: string;
  pinyin: string;
  word?: string;
  showHanzi?: boolean;
  showPinyin?: boolean;
}) {
  const readings = showHanzi && showPinyin ? alignPinyinToHanzi(zh, pinyin) : null;
  const start = word ? zh.indexOf(word) : -1;
  const highlight = start >= 0 && word && zh.indexOf(word, start + word.length) < 0;
  if (!showHanzi) return showPinyin ? <div lang="zh-Latn-pinyin" className="pinyin-text text-muted">{pinyin}</div> : null;
  if (!showPinyin) return <div lang="zh-Hans" className="hanzi-text">{zh}</div>;

  // Keep the original reading together if alignment is uncertain.
  if (!readings) return (
    <div>
      <div lang="zh-Latn-pinyin" className="pinyin-text text-muted">{pinyin}</div>
      <div lang="zh-Hans" className="hanzi-text">{zh}</div>
    </div>
  );

  let readingIndex = 0;
  let offset = 0;
  return (
    <div lang="zh-Hans" className="hanzi-text leading-[2.6]">
      {Array.from(zh).map((ch) => {
        const pos = offset;
        offset += ch.length;
        if (!HAN.test(ch)) return <span key={pos}>{ch}</span>;
        const reading = readings[readingIndex++];
        const marked = highlight && pos >= start && pos < start + word!.length;
        return (
          <ruby key={pos} style={{ rubyPosition: "over" }}>
            <span className={marked ? "rounded-sm bg-primary-soft font-semibold text-primary" : undefined}>{ch}</span>
            <rt lang="zh-Latn-pinyin" className="pinyin-text text-muted font-normal" style={{ fontSize: "0.65em" }}>{reading}</rt>
          </ruby>
        );
      })}
    </div>
  );
}
