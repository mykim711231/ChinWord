import { SpeakerButton } from "@/components/SpeakerButton";
import type { ExampleSentence as Example } from "@/types";

export function ExampleSentence({ example }: { example: Example }) {
  return (
    <div className="mt-4 text-sm">
      <div className="font-semibold mb-1">예문</div>
      <div className="flex items-start gap-2">
        <SpeakerButton text={example.zh} pinyin={example.pinyin} label="예문 듣기" />
        <div className="min-w-0 flex-1">
          <div lang="zh-Hans" className="hanzi-text text-base">{example.zh}</div>
          <div lang="zh-Latn-pinyin" className="pinyin-text text-muted">{example.pinyin}</div>
          <div className="mt-1">{example.ko}</div>
        </div>
      </div>
    </div>
  );
}
