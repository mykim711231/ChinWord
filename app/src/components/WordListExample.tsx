import { SpeakerButton } from "@/components/SpeakerButton";
import { useSettings } from "@/state/settings";
import type { ExampleSentence } from "@/types";

function highlightWord(sentence: string, word: string) {
  const index = word ? sentence.indexOf(word) : -1;
  if (index < 0 || sentence.indexOf(word, index + word.length) >= 0) return sentence;
  return <>{sentence.slice(0, index)}<mark className="rounded-sm bg-primary-soft font-semibold text-primary">{word}</mark>{sentence.slice(index + word.length)}</>;
}

export function WordListExample({ example, word }: { example: ExampleSentence; word: string }) {
  const show = useSettings((s) => s.showWordExamples);
  const expanded = useSettings((s) => s.expandWordExamples);
  if (!show) return null;
  return (
    <details key={String(expanded)} open={expanded} className="mt-3 rounded-btn border border-divider px-3 py-2">
      <summary className="cursor-pointer text-sm font-medium text-primary">예문</summary>
      <div className="mt-2 flex items-start gap-2 text-sm">
        <SpeakerButton text={example.zh} pinyin={example.pinyin} label="예문 듣기" />
        <div className="min-w-0 flex-1">
          <div lang="zh-Hans" className="hanzi-text text-base">{highlightWord(example.zh, word)}</div>
          <div lang="zh-Latn-pinyin" className="pinyin-text text-muted">{example.pinyin}</div>
          <div className="mt-1">{example.ko}</div>
        </div>
      </div>
    </details>
  );
}
