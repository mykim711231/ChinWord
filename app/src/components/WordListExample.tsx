import { SpeakerButton } from "@/components/SpeakerButton";
import { PinyinSentence } from "@/components/PinyinSentence";
import { useSettings } from "@/state/settings";
import type { ExampleSentence } from "@/types";

export function WordListExample({ example, word, playing = false }: { example: ExampleSentence; word: string; playing?: boolean }) {
  const show = useSettings((s) => s.showWordExamples);
  const expanded = useSettings((s) => s.expandWordExamples);
  if (!show) return null;
  return (
    <details key={`${expanded}:${playing}`} open={expanded || playing} className="mt-3 rounded-btn border border-divider px-3 py-2">
      <summary className="cursor-pointer text-sm font-medium text-primary">{playing ? "예문 재생 중" : "예문"}</summary>
      <div className="mt-2 flex items-start gap-2 text-sm">
        <SpeakerButton text={example.zh} pinyin={example.pinyin} label="예문 듣기" />
        <div className="min-w-0 flex-1">
          <PinyinSentence zh={example.zh} pinyin={example.pinyin} word={word} />
          <div className="mt-1">{example.ko}</div>
        </div>
      </div>
    </details>
  );
}
