import { Link, useNavigate } from "react-router-dom";
import { ChevronRight, Headphones } from "lucide-react";
import { TopBar } from "@/components/TopBar";
import { PageShell } from "@/components/PageShell";
import { themeTierSummary } from "@/lib/vocab-meta";
import { useThemeDone } from "@/state/themeDone";
import { useStoreHydrated } from "@/lib/useHydrated";
import { useListen } from "@/state/listen";
import { unlock } from "@/lib/tts";

const TIERS = [
  { id: "basic", title: "기초", subtitle: "HSK 1–4급", description: "일상 회화의 기초" },
  { id: "mid", title: "중급", subtitle: "HSK 5급", description: "주제별 어휘 확장" },
  { id: "adv", title: "고급", subtitle: "HSK 6–9급", description: "빈도별 심화 어휘" },
] as const;

export default function VocabHub() {
  const navigate = useNavigate();
  const done = useThemeDone((s) => s.doneIds);
  const ready = useStoreHydrated(useThemeDone);
  const tiers = TIERS.map((tier) => ({ ...tier, ...themeTierSummary(tier.id) }));
  const total = tiers.reduce((sum, tier) => sum + tier.count, 0);

  function startAllListen() {
    const s = useListen.getState();
    s.setScope({ kind: "all" });
    s.setArea({ vocab: true, idiom: false });
    s.setDeckFilter("all");
    s.setContentMode("word");
    s.setShuffle(false);
    s.setLoop(false);
    s.setRepeats(1);
    unlock();
    navigate("/listen/play");
  }

  return (
    <PageShell>
      <TopBar title="단어장" subtitle={`테마 단어 ${total.toLocaleString()}개`} />
      <p className="mt-2 text-sm text-muted">수준을 고른 다음 원하는 테마를 열어 학습하세요.</p>
      <ul className="mt-4 space-y-3">
        {tiers.map((tier) => {
          const completed = tier.groups.filter((g) => done[g.id]).length;
          return (
            <li key={tier.id}>
              <Link to={`/vocab/${tier.id}`} className="card flex items-center gap-3 hover:shadow-lg">
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">{tier.title} · {tier.subtitle}</div>
                  <div className="mt-0.5 text-sm text-muted">{tier.description}</div>
                  <div className="mt-2 text-xs text-muted">
                    {tier.groups.length}개 테마 · {tier.count.toLocaleString()}개 단어
                    {ready ? ` · 완료 ${completed}/${tier.groups.length} 테마` : ""}
                  </div>
                </div>
                <ChevronRight size={19} aria-hidden className="shrink-0 text-primary" />
              </Link>
            </li>
          );
        })}
      </ul>
      <button type="button" onClick={startAllListen} disabled={!total}
        className="card mt-4 flex w-full items-center gap-3 text-left hover:shadow-lg disabled:opacity-50">
        <Headphones size={21} aria-hidden className="shrink-0 text-primary" />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">전체 단어 듣기</span>
          <span className="mt-0.5 block text-xs text-muted">{total.toLocaleString()}개 단어를 순서대로 한 번 들어요.</span>
        </span>
        <ChevronRight size={18} aria-hidden className="shrink-0 text-primary" />
      </button>
    </PageShell>
  );
}
