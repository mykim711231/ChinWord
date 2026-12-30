import { SpeakerButton } from "@/components/SpeakerButton";
import { ChevronDown } from "lucide-react";
import { PinyinSentence } from "@/components/PinyinSentence";
import { useSettings } from "@/state/settings";
import type { ExampleSentence } from "@/types";

export function WordListExample({ example, word, playing = false }: { example: ExampleSentence; word: string; playing?: boolean }) {
  const show = useSettings((s) => s.showWordExamples);
  const expanded = useSettings((s) => s.expandWordExamples);
  if (!show) return null;
  return (
    <details key={`${expanded}:${playing}`} open={expanded || playing} className="group mt-3 rounded-btn border border-divider px-3">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-medium text-primary [&::-webkit-details-marker]:hidden">
        <span>{playing ? "예문 재생 중" : <><span className="group-open:hidden">예문 보기</span><span className="hidden group-open:inline">예문 접기</span></>}</span>
        <ChevronDown size={17} aria-hidden className="transition-transform group-open:rotate-180" />
      </summary>
      <div className="pb-2 text-sm">
        <div className="min-w-0">
          <PinyinSentence zh={example.zh} pinyin={example.pinyin} word={word} />
          <div className="mt-1 text-fg">{example.ko}</div>
        </div>
        <SpeakerButton text={example.zh} pinyin={example.pinyin} label="예문 듣기" visibleLabel="예문 듣기" />
      </div>
    </details>
  );
}
