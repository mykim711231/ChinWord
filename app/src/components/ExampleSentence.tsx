import { SpeakerButton } from "@/components/SpeakerButton";
import { PinyinSentence } from "@/components/PinyinSentence";
import type { ExampleSentence as Example } from "@/types";

export function ExampleSentence({ example, word }: { example: Example; word?: string }) {
  return (
    <div className="text-sm">
      <div className="font-semibold mb-1">예문</div>
      <div>
        <div className="min-w-0 flex-1">
          <PinyinSentence zh={example.zh} pinyin={example.pinyin} word={word} />
          <div className="mt-1">{example.ko}</div>
        </div>
        <SpeakerButton text={example.zh} pinyin={example.pinyin} label="예문 듣기" visibleLabel="예문 듣기" />
      </div>
    </div>
  );
}
