import { Link } from "react-router-dom";
import { ArrowRight, BookOpen, GraduationCap, Headphones, Search, ScrollText } from "lucide-react";
import { ShareQr } from "@/components/ShareQr";
import VoiceSetupBanner from "@/components/VoiceSetupBanner";
import { findThemeMeta, idiomTotalCount, themeTierSummary } from "@/lib/vocab-meta";
import { useThemeDone } from "@/state/themeDone";
import { useStoreHydrated } from "@/lib/useHydrated";

const TIERS = [
  { id: "basic", title: "기초", level: "HSK 1–4급" },
  { id: "mid", title: "중급", level: "HSK 5급" },
  { id: "adv", title: "고급", level: "HSK 6–9급" },
] as const;

export default function Home() {
  const ready = useStoreHydrated(useThemeDone);
  const lastId = useThemeDone((s) => s.lastThemeId);
  const recent = ready ? findThemeMeta(lastId) : undefined;
  return (
    <>
      <VoiceSetupBanner locale="zh-CN" languageLabel="중국어" settingsTo="/settings" variant="token" />
      <section className="mb-4 mt-1 rounded-card bg-primary p-5 text-white shadow-card">
        <div className="text-xs opacity-80">중국어 어휘 학습</div>
        <h1 className="mt-0.5 text-2xl font-bold leading-tight">HSK 어휘 따라하기</h1>
        <p className="mt-1.5 text-sm leading-snug opacity-90">테마를 골라 단어와 예문을 익히고 듣기로 복습하세요.</p>
        {recent ? (
          <Link to={`/vocab/theme/${recent.id}`} className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-semibold text-primary">
            최근 본 테마 · {recent.title} <ArrowRight size={16} aria-hidden />
          </Link>
        ) : (
          <Link to="/vocab" className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-semibold text-primary">
            <BookOpen size={16} aria-hidden /> 단어장 고르기 <ArrowRight size={16} aria-hidden />
          </Link>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Link to="/listen" className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-white/60 px-4 py-2 text-sm">
            <Headphones size={16} aria-hidden /> 이어듣기
          </Link>
          <ShareQr variant="hero" />
        </div>
      </section>
      <h2 className="mb-2 text-base font-semibold">수준별 단어장</h2>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {TIERS.map((tier) => {
          const summary = themeTierSummary(tier.id);
          return (
            <Link key={tier.id} to={`/vocab/${tier.id}`} className="card flex items-center justify-between gap-2 hover:shadow-lg">
              <div>
                <div className="font-semibold">{tier.title} · {tier.level}</div>
                <div className="mt-0.5 text-xs text-muted">{summary.groups.length}개 테마 · {summary.count.toLocaleString()}개 단어</div>
              </div>
              <ArrowRight size={16} aria-hidden className="shrink-0 text-primary" />
            </Link>
          );
        })}
      </div>
      <h2 className="mb-2 mt-5 text-base font-semibold">학습 도구</h2>
      <div className="grid grid-cols-2 gap-2">
        {[
          { to: "/vocab/idioms", title: "고사성어", sub: `${idiomTotalCount()}개`, icon: ScrollText },
          { to: "/learn", title: "학습", sub: "듣기 · 필순 · 카드", icon: GraduationCap },
          { to: "/search", title: "검색", sub: "한자 · 병음 · 뜻", icon: Search },
        ].map(({ to, title, sub, icon: Icon }) => (
          <Link key={to} to={to} className="card flex flex-col items-start gap-1 hover:shadow-lg">
            <Icon size={20} aria-hidden className="text-primary" />
            <span className="text-sm font-semibold">{title}</span>
            <span className="text-xs text-muted">{sub}</span>
          </Link>
        ))}
      </div>
    </>
  );
}
