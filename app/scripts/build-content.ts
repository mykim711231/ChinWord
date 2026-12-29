// build-content.ts
// Doc/Markdown/hsk-themes/{Basic,Mid,Adv,Idioms}/*.md -> app/src/data/*.json
import { readFileSync, writeFileSync, readdirSync, mkdirSync, statSync } from "node:fs";
import { resolve, join, basename } from "node:path";
import { createHash } from "node:crypto";
import MiniSearch from "minisearch";

const APP_ROOT = resolve(import.meta.dirname, "..");
const REPO_ROOT = resolve(APP_ROOT, "..");
const SRC_DIR = join(REPO_ROOT, "Doc", "Markdown");
const OUT_DIR = join(APP_ROOT, "src", "data");

type CharBreakdown = { char: string; pinyin: string; meaning: string };
type ExampleSentence = { zh: string; pinyin: string; ko: string };

function parseExample(block: string, word: string, filePath: string): ExampleSentence | undefined {
  const lines = block.split(/\r?\n/);
  const indices = lines.flatMap((line, i) => /^-\s*예문\s*:/.test(line) ? [i] : []);
  if (!indices.length) return undefined;
  const i = indices[0];
  const zh = lines[i].replace(/^-\s*예문\s*:\s*/, "").trim();
  const pinyin = lines[i + 1]?.match(/^\s{2,}-\s*병음\s*:\s*(.+)$/)?.[1]?.trim();
  const ko = lines[i + 2]?.match(/^\s{2,}-\s*한국어\s*:\s*(.+)$/)?.[1]?.trim();
  if (indices.length !== 1 || !zh.includes(word) || !pinyin || !ko ||
      !/\p{Script=Han}/u.test(zh) || !/[가-힣]/.test(ko)) {
    throw new Error(`Invalid example: ${filePath} / ${word}`);
  }
  return { zh, pinyin, ko };
}

type VocabEntry = {
  id: string;
  word: string;
  pinyin: string;
  pos: string;
  meaning: string;
  example?: ExampleSentence;
  hanjaBreakdown: { char: string; detail: string }[];
  hskLevel: number;
};

type IdiomEntry = {
  id: string;
  word: string;
  pinyin: string;
  pos: string;
  meaning: string;
  example?: ExampleSentence;
  sourceText: string;
  origin: string;
  charBreakdown: CharBreakdown[];
  synonyms: string[];
};

/** hsk-themes 기초 테마 이모지 */
const THEME_EMOJI: Record<string, string> = {
  t01: "👋", t02: "🍜", t03: "🕐", t04: "📍", t05: "🛒",
  t06: "💊", t07: "📚", t08: "🌤️", t09: "🎨", t10: "💗",
};

type HskThemeTier = "basic" | "mid" | "adv";

/** hsk-themes tier 기본 이모지 */
const TIER_DEFAULT_EMOJI: Record<HskThemeTier, string> = {
  basic: "📚",
  mid: "📚",
  adv: "📊",
};

type HskThemeVocabGroup = {
  id: string;
  tier: HskThemeTier;
  title: string;
  titleZh: string;
  titlePinyin: string;
  emoji: string;
  entries: VocabEntry[];
};

type HskThemeIdiomGroup = {
  id: string;
  title: string;
  titleZh: string;
  entries: IdiomEntry[];
};

type HskAdvGroup = {
  id: string;
  title: string;
  count: number;
  hskIds: string[];
};

/** hsk-themes 파일에서 <!-- id: hsk_N_NNNN --> 추출 */
function extractHskId(block: string): string {
  const m = block.match(/<!--\s*id:\s*(hsk_\d+_\d+)\s*-->/);
  return m ? m[1] : "";
}

// 학습 기록용 id는 유지하고, 별도로 기록한 HSK 출처의 표제어와 등급을 검사한다.
const hskSource = new Map(
  (JSON.parse(readFileSync(join(APP_ROOT, "src", "data", "hsk-words.json"), "utf8")) as
    { id: string; word: string; pinyin: string; hskLevel: number }[]).map((entry) => [entry.id, entry]),
);
const reviewSources = JSON.parse(readFileSync(
  join(SRC_DIR, "hsk-themes", "hsk-review-references.json"), "utf8",
)) as Record<string, Record<string, { word: string; pinyin: string; level: string }>>;

const normalizedPinyin = (value: string) => value.toLowerCase()
  .replace(/[\s\-'’]/g, "").replace(/u:/g, "ü").replace(/v/g, "ü");
const pinyinSyllables = (value: string) => normalizedPinyin(value).normalize("NFD")
  .replace(/[\u0300\u0301\u0304\u030c]/g, "");

/** hsk-themes/Basic, Mid 파일 파싱 → HskThemeVocabGroup */
function parseHskThemeVocabFile(
  filePath: string,
  tier: HskThemeTier,
): HskThemeVocabGroup {
  const raw = readFileSync(filePath, "utf8");
  const lines = raw.split(/\r?\n/);

  const titleLine = lines.find((l) => l.startsWith("# ")) ?? "";
  const title = parseGroupTitle(titleLine);

  const idMatch = basename(filePath).match(/^([a-z]\d{2})/);
  const fileId = idMatch ? idMatch[1] : basename(filePath, ".md");
  const id = `ht_${tier}_${fileId}`;

  const entries: VocabEntry[] = [];
  for (const block of splitEntries(raw)) {
    const blockLines = block.split(/\r?\n/);
    const header = parseEntryHeader(blockLines[0]);
    if (!header) continue;

    const hanja: { char: string; detail: string }[] = [];
    let hskLevel = 0;
    let inHanja = false;

    for (let i = 1; i < blockLines.length; i++) {
      const ln = blockLines[i];
      if (/^-\s*한자\s*풀이/.test(ln)) { inHanja = true; continue; }
      if (/^-\s*HSK(?:\s*2021)?\s*등급/.test(ln)) {
        inHanja = false;
        const m = ln.match(/(\d+)(?:~\d+)?\s*급/);
        if (m) hskLevel = parseInt(m[1], 10);
        continue;
      }
      if (/^-\s/.test(ln)) { inHanja = false; continue; }
      if (inHanja && /^\s{2,}-\s/.test(ln)) {
        const m = ln.match(/^\s{2,}-\s*(.+?):\s*(.+)$/);
        if (m) hanja.push({ char: m[1].trim(), detail: m[2].trim() });
      }
    }

    // hsk-themes 파일은 <!-- id: hsk_N_NNNN --> 을 포함
    const hskId = extractHskId(block);
    const entryId = hskId || `${id}_${String(header.num).padStart(2, "0")}`;
    const ref2021 = block.match(/<!--\s*hsk-2021-ref:\s*(\S+)\s*-->/)?.[1];
    const ref2025 = block.match(/<!--\s*hsk-2025-ref:\s*(\S+)\s*-->/)?.[1];
    const grades = [...block.matchAll(/^-\s*HSK (2021|2025) 등급:\s*(.+)$/gm)];
    const gradeByEdition = new Map(grades.map((match) => [match[1], match[2].trim()]));
    if (!grades.length || gradeByEdition.size !== grades.length || /<!--\s*hsk-ref:/.test(block) ||
        (!ref2021 && gradeByEdition.has("2021") && gradeByEdition.get("2021") !== "미확인") ||
        (!ref2025 && gradeByEdition.has("2025") && gradeByEdition.get("2025") !== "미확인")) {
      throw new Error(`HSK grade requires an edition and matching source: ${filePath} / ${header.word}`);
    }
    if (ref2021) {
      const local = hskSource.get(ref2021);
      const source = local
        ? { word: local.word, pinyin: local.pinyin, level: String(local.hskLevel) }
        : reviewSources["2021"][ref2021];
      const label = block.match(/^-\s*HSK 2021 등급:\s*(\d+)(?:~\d+)?급/m)?.[1];
      if (!source || source.word !== header.word ||
          normalizedPinyin(source.pinyin) !== normalizedPinyin(header.pinyin) ||
          Number(source.level.split("-")[0]) !== hskLevel || Number(label) !== hskLevel) {
        throw new Error(`HSK 2021 source mismatch: ${filePath} / ${header.word}`);
      }
    }
    let hsk2025Level: string | undefined;
    if (ref2025) {
      const source = reviewSources["2025"][ref2025];
      const label = block.match(/^-\s*HSK 2025 등급:\s*([\d~]+)급/m)?.[1];
      if (!source || source.word !== header.word ||
          pinyinSyllables(source.pinyin) !== pinyinSyllables(header.pinyin) ||
          source.level.replace("-", "~") !== label) {
        throw new Error(`HSK 2025 source mismatch: ${filePath} / ${header.word}`);
      }
      hsk2025Level = label;
    }

    entries.push({
      id: entryId,
      word: header.word,
      pinyin: header.pinyin,
      pos: header.pos,
      meaning: header.meaning,
      example: parseExample(block, header.word, filePath),
      hanjaBreakdown: hanja,
      hskLevel,
      ...(ref2021 ? { hsk2021Reviewed: true } : {}),
      ...(hsk2025Level ? { hsk2025Level } : {}),
      ...(!ref2021 && !ref2025 ? { hskUnverified: true } : {}),
    });
  }

  return {
    id,
    tier,
    title: title.ko,
    titleZh: title.zh,
    titlePinyin: title.pinyin,
    emoji: THEME_EMOJI[fileId] ?? TIER_DEFAULT_EMOJI[tier] ?? "📚",
    entries,
  };
}

/** hsk-themes/Adv 파일 파싱 → {hskId → hanjaBreakdown} enrichment 맵 */
function parseHskAdvEnrichment(
  filePath: string,
): Array<{ hskId: string; hanjaBreakdown: { char: string; detail: string }[] }> {
  const raw = readFileSync(filePath, "utf8");
  const results: Array<{ hskId: string; hanjaBreakdown: { char: string; detail: string }[] }> = [];

  for (const block of splitEntries(raw)) {
    const blockLines = block.split(/\r?\n/);
    const header = parseEntryHeader(blockLines[0]);
    if (!header) continue;

    const hskId = extractHskId(block);
    if (!hskId) continue;

    const hanja: { char: string; detail: string }[] = [];
    let inHanja = false;

    for (let i = 1; i < blockLines.length; i++) {
      const ln = blockLines[i];
      if (/^-\s*한자\s*풀이/.test(ln)) { inHanja = true; continue; }
      if (/^-\s/.test(ln)) { inHanja = false; continue; }
      if (inHanja && /^\s{2,}-\s/.test(ln)) {
        const m = ln.match(/^\s{2,}-\s*(.+?):\s*(.+)$/);
        if (m) hanja.push({ char: m[1].trim(), detail: m[2].trim() });
      }
    }

    if (hanja.length > 0) {
      results.push({ hskId, hanjaBreakdown: hanja });
    }
  }

  return results;
}

/** hsk-themes/Adv 파일에서 그룹 메타데이터 (제목 + hskId 목록) 추출 */
function parseHskAdvGroup(filePath: string): HskAdvGroup {
  const raw = readFileSync(filePath, "utf8");
  const lines = raw.split(/\r?\n/);

  // 제목: "# 상위 1–100위 (HSK 6-7급)" 등
  const titleLine = lines.find((l) => l.startsWith("# ")) ?? "";
  const title = titleLine.replace(/^#\s*/, "").trim();

  // 파일 ID: d01, d02, ...
  const idMatch = basename(filePath).match(/^(d\d{2})/);
  const fileId = idMatch ? idMatch[1] : basename(filePath, ".md");
  const id = `ht_adv_${fileId}`;

  // hskId 목록 추출
  const hskIds: string[] = [];
  for (const block of splitEntries(raw)) {
    const hskId = extractHskId(block);
    if (hskId) hskIds.push(hskId);
  }

  return { id, title, count: hskIds.length, hskIds };
}

/** hsk-themes/Idioms 파일 파싱 → HskThemeIdiomGroup */
function parseHskThemeIdiomFile(filePath: string): HskThemeIdiomGroup {
  const raw = readFileSync(filePath, "utf8");
  const lines = raw.split(/\r?\n/);

  const titleLine = lines.find((l) => l.startsWith("# ")) ?? "";
  const title = parseGroupTitle(titleLine);

  const idMatch = basename(filePath).match(/^(i\d{2})/);
  const fileId = idMatch ? idMatch[1] : basename(filePath, ".md");
  const id = `ht_idiom_${fileId}`;

  const entries: IdiomEntry[] = [];
  for (const block of splitEntries(raw)) {
    const blockLines = block.split(/\r?\n/);
    const header = parseEntryHeader(blockLines[0]);
    if (!header) continue;

    let description = "";   // 의미
    const charBreakdown: CharBreakdown[] = [];
    const synonyms: string[] = [];
    let inChar = false;
    let inSyn = false;

    for (let i = 1; i < blockLines.length; i++) {
      const ln = blockLines[i];
      if (/^-\s*의미\s*:/.test(ln)) {
        description = ln.replace(/^-\s*의미\s*:\s*/, "").trim();
        inChar = false; inSyn = false; continue;
      }
      if (/^-\s*글자별\s*풀이\s*:/.test(ln)) { inChar = true; inSyn = false; continue; }
      if (/^-\s*유의어\s*:/.test(ln)) { inChar = false; inSyn = true; continue; }
      if (/^-\s/.test(ln)) { inChar = false; inSyn = false; continue; }

      if (inChar && /^\s{2,}-\s/.test(ln)) {
        const m = ln.match(/^\s{2,}-\s*(\S+?)\s*\(([^)]+)\)\s*:\s*(.+)$/);
        if (m) {
          charBreakdown.push({
            char: m[1].trim(),
            pinyin: m[2].trim(),
            meaning: m[3].trim(),
          });
        }
      } else if (inSyn && /^\s{2,}-\s/.test(ln)) {
        synonyms.push(ln.replace(/^\s{2,}-\s*/, "").trim());
      }
    }

    entries.push({
      id: `${id}_${String(header.num).padStart(2, "0")}`,
      word: header.word,
      pinyin: header.pinyin,
      pos: header.pos,
      meaning: header.meaning,
      example: parseExample(block, header.word, filePath),
      sourceText: "",      // hsk-themes idioms 는 "원문" 없음
      origin: description, // "의미" → origin 필드에 저장 (UI에서 "의미"로 표시)
      charBreakdown,
      synonyms,
    });
  }

  return {
    id,
    title: title.ko || `4자성어 ${fileId.replace("i", "")}`,
    titleZh: title.zh,
    entries,
  };
}

function listFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const s = statSync(p);
    if (s.isDirectory()) out.push(...listFiles(p));
    else if (name.endsWith(".md")) out.push(p);
  }
  return out;
}

/** "# 인사와 소개 (问候与介绍, Wènhòu yǔ jièshào)" → {ko, zh, pinyin} */
function parseGroupTitle(line: string): { ko: string; zh: string; pinyin: string } {
  const stripped = line.replace(/^#\s*/, "").trim();
  const m = stripped.match(/^(.+?)\s*\((.+?),\s*(.+?)\)\s*$/);
  if (m) return { ko: m[1].trim(), zh: m[2].trim(), pinyin: m[3].trim() };
  return { ko: stripped, zh: "", pinyin: "" };
}

/**
 * "### 1. 你好 / Nǐ hǎo / [인사말] / 안녕하세요" → 4-tuple
 *
 * 필드 구분자는 ` / ` (공백-슬래시-공백, 양쪽 공백 필수). 이렇게 명시적으로 매칭해야
 * `/` 가 필드 내부에 등장하는 두 케이스가 안전하게 처리된다:
 *   - POS 다품사 표기 `[명사/동사]` — `/` 양쪽에 공백 없음
 *   - 의미 내 분수/대안 `마오(1/10위안)`, `배치/스케줄(하다)` — `/` 양쪽에 공백 없음
 *
 * 이전 구현(`m[2].split("/")`)은 모든 `/` 를 잘라 POS=`[명사`, meaning=`동사]` 처럼
 * 잘못 파싱했으며 vocab-groups.json 의 31+ 엔트리가 손상되어 있었음.
 */
function parseEntryHeader(line: string): {
  num: number; word: string; pinyin: string; pos: string; meaning: string;
} | null {
  const m = line.match(/^###\s*(\d+)\.\s*(.+)$/);
  if (!m) return null;
  const num = parseInt(m[1], 10);
  // 1: word, 2: pinyin, 3: POS (브라켓 내부, `/` 허용), 4: meaning (남은 전체, `/` 허용)
  const m2 = m[2].match(/^(.+?)\s+\/\s+(.+?)\s+\/\s+\[([^\]]*)\]\s+\/\s+(.+)$/);
  if (!m2) return null;
  return {
    num,
    word: m2[1].trim(),
    pinyin: m2[2].trim(),
    pos: m2[3].trim(),
    meaning: m2[4].trim(),
  };
}

/** Split a markdown file into entry blocks separated by "---" */
function splitEntries(content: string): string[] {
  return content
    .split(/^---\s*$/m)
    .map((s) => s.trim())
    .filter((s) => /^###\s*\d+\./m.test(s));
}

function safeListFiles(dir: string): string[] {
  try { return listFiles(dir); } catch { return []; }
}

// ─── TTS 급수별 파일 맵 (zh-tts-tiers.json) ───
// "중국어 음성 미리 받기" 가 급수(기초/중급/고급/성어)별로 받을 mp3 파일 목록을
// 미리 계산한다. 런타임(ttsBulkDownload.ts)이 1.7MB 테마 JSON·527KB 매니페스트를
// Settings 청크로 끌어오지 않도록, 여기서 작은 {tier: filename[]} 맵으로 굳힌다.
//
// 규칙은 tts-texts.ts#collectAllTtsTexts 의 tier 별 부분집합과 동일해야 매니페스트
// 키와 일치한다 — 통용규범한자 8,105 베이스(콘텐츠 밖 단음절)는 제외한다(학습
// 콘텐츠가 아니고 필순 단음절은 재생 시점 on-demand 캐시로 충분).
const TTS_HANZI_RE = /[一-鿿]/;

/** sourceText·synonyms 의 표시용 주석 제거, 한자 본문만. tts-texts.ts 와 동일 규칙. */
function ttsExtractZhPrefix(s: string): string {
  if (!s) return "";
  const m = s.match(
    /^[\s　-〿一-鿿，。、；：！？（）「」『』《》〈〉【】〔〕…]+/u,
  );
  const head = m ? m[0].trim() : "";
  return head || s.trim();
}

function ttsAddCharsOf(word: string, set: Set<string>): void {
  for (const ch of word) if (TTS_HANZI_RE.test(ch)) set.add(ch);
}

function ttsTierTextSet(
  tier: "basic" | "mid" | "adv" | "idioms",
  vocab: HskThemeVocabGroup[],
  idioms: HskThemeIdiomGroup[],
): Set<string> {
  const set = new Set<string>();
  if (tier === "idioms") {
    for (const g of idioms) {
      for (const e of g.entries) {
        const w = e.word?.trim();
        if (w) { set.add(w); ttsAddCharsOf(w, set); }
        if (e.example?.zh) set.add(e.example.zh);
        const src = ttsExtractZhPrefix(e.sourceText ?? "");
        if (src) { set.add(src); ttsAddCharsOf(src, set); }
        for (const cb of e.charBreakdown ?? []) {
          const c = cb.char?.trim();
          if (c && TTS_HANZI_RE.test(c)) set.add(c);
        }
        for (const sy of e.synonyms ?? []) {
          const s = ttsExtractZhPrefix(sy);
          if (s) { set.add(s); ttsAddCharsOf(s, set); }
        }
      }
    }
  } else {
    for (const g of vocab) {
      if (g.tier !== tier) continue;
      for (const e of g.entries) {
        const w = e.word?.trim();
        if (!w) continue;
        set.add(w);
        ttsAddCharsOf(w, set);
        if (e.example?.zh) set.add(e.example.zh);
      }
    }
  }
  set.delete("");
  return set;
}

/**
 * 급수별 고유 mp3 파일명 맵. 매니페스트(zh-tts-manifest.json)가 아직 없으면
 * (build:tts 미실행) 빈 배열 — build:tts 후 다음 build-content 가 채운다.
 */
function buildTtsTierFiles(
  vocab: HskThemeVocabGroup[],
  idioms: HskThemeIdiomGroup[],
): Record<string, string[]> {
  let manifest: Record<string, string> = {};
  try {
    manifest = JSON.parse(
      readFileSync(join(OUT_DIR, "zh-tts-manifest.json"), "utf8"),
    ) as Record<string, string>;
  } catch {
    // eslint-disable-next-line no-console
    console.warn(
      "[build-content] zh-tts-manifest.json 없음 → zh-tts-tiers.json 빈 배열로 출력",
    );
  }
  const out: Record<string, string[]> = {};
  for (const tier of ["basic", "mid", "adv", "idioms"] as const) {
    const files = new Set<string>();
    for (const t of ttsTierTextSet(tier, vocab, idioms)) {
      const f = manifest[t];
      if (f) files.add(f);
    }
    out[tier] = Array.from(files);
  }
  return out;
}

function main() {
  mkdirSync(OUT_DIR, { recursive: true });

  // ─── 1) hsk-themes 파싱 (Basic / Mid / Adv / Idioms) ───
  const hskThemeRoot = join(SRC_DIR, "hsk-themes");

  // 2-a) Basic + Mid → HskThemeVocabGroup[]
  const hskThemeVocab: HskThemeVocabGroup[] = [];
  for (const f of safeListFiles(join(hskThemeRoot, "Basic"))) {
    hskThemeVocab.push(parseHskThemeVocabFile(f, "basic"));
  }
  for (const f of safeListFiles(join(hskThemeRoot, "Mid"))) {
    hskThemeVocab.push(parseHskThemeVocabFile(f, "mid"));
  }
  hskThemeVocab.sort((a, b) => a.id.localeCompare(b.id));

  // 2-b) Adv → enrichment map + group metadata + VocabEntry format
  const hskEnrichment: Record<string, { char: string; detail: string }[]> = {};
  const hskAdvGroups: HskAdvGroup[] = [];
  for (const f of safeListFiles(join(hskThemeRoot, "Adv"))) {
    // enrichment (한자풀이 맵) — "전체 보기" HskRow 에서 계속 사용
    for (const item of parseHskAdvEnrichment(f)) {
      hskEnrichment[item.hskId] = item.hanjaBreakdown;
    }
    // group metadata (hskIds) — "전체 보기" 에서 HskEntry 필터 용
    const group = parseHskAdvGroup(f);
    if (group.count > 0) hskAdvGroups.push(group);
    // VocabEntry format — 그룹 상세 VocabEntrySection 뷰용
    hskThemeVocab.push(parseHskThemeVocabFile(f, "adv"));
  }
  hskAdvGroups.sort((a, b) => a.id.localeCompare(b.id));

  // 2-c) Idioms → HskThemeIdiomGroup[]
  const hskThemeIdioms: HskThemeIdiomGroup[] = [];
  for (const f of safeListFiles(join(hskThemeRoot, "Idioms"))) {
    hskThemeIdioms.push(parseHskThemeIdiomFile(f));
  }
  hskThemeIdioms.sort((a, b) => a.id.localeCompare(b.id));

  // ─── 3) JSON 출력 ───
  const buildHash = createHash("sha256")
    .update(JSON.stringify({ hskThemeVocab, hskThemeIdioms, hskEnrichment, hskAdvGroups }))
    .digest("hex")
    .slice(0, 12);

  // hsk-themes 출력
  writeFileSync(
    join(OUT_DIR, "hsk-theme-vocab.json"),
    JSON.stringify(hskThemeVocab, null, 0),
    "utf8",
  );
  writeFileSync(
    join(OUT_DIR, "hsk-theme-idioms.json"),
    JSON.stringify(hskThemeIdioms, null, 0),
    "utf8",
  );
  writeFileSync(
    join(OUT_DIR, "hsk-enrichment.json"),
    JSON.stringify(hskEnrichment, null, 0),
    "utf8",
  );
  writeFileSync(
    join(OUT_DIR, "hsk-adv-groups.json"),
    JSON.stringify(hskAdvGroups, null, 0),
    "utf8",
  );

  // vocab-meta.json — hsk-themes 메타
  const meta = {
    buildHash,
    hskThemes: {
      basic: hskThemeVocab
        .filter((g) => g.tier === "basic")
        .map((g) => ({
          id: g.id, tier: g.tier, title: g.title, titleZh: g.titleZh,
          emoji: g.emoji, count: g.entries.length,
        })),
      mid: hskThemeVocab
        .filter((g) => g.tier === "mid")
        .map((g) => ({
          id: g.id, tier: g.tier, title: g.title, titleZh: g.titleZh,
          emoji: g.emoji, count: g.entries.length,
        })),
      adv: hskThemeVocab
        .filter((g) => g.tier === "adv")
        .map((g) => ({
          id: g.id, tier: g.tier, title: g.title, count: g.entries.length,
        })),
      advEnrichmentCount: Object.keys(hskEnrichment).length,
      advGroups: hskAdvGroups.map((g) => ({
        id: g.id, title: g.title, count: g.count,
      })),
      idioms: hskThemeIdioms.map((g) => ({
        id: g.id, title: g.title, count: g.entries.length,
      })),
    },
  };
  writeFileSync(join(OUT_DIR, "vocab-meta.json"), JSON.stringify(meta, null, 0), "utf8");

  // Search index — 기존 + hsk-themes 통합
  const ms = new MiniSearch({
    fields: ["word", "pinyin", "meaning"],
    storeFields: ["id", "kind", "word", "pinyin", "meaning", "groupId", "groupTitle"],
    searchOptions: { fuzzy: 0.2, prefix: true },
  });

  const docs: Array<{
    id: string; kind: "vocab" | "idiom"; word: string; pinyin: string;
    meaning: string; groupId: string; groupTitle: string;
  }> = [];
  const seenIds = new Set<string>();
  for (const g of hskThemeVocab) {
    for (const e of g.entries) {
      // 검색 docId 는 반드시 실제 엔트리 id 와 동일해야 한다.
      // (검색 결과 → /vocab/:id → findVocabEntry(id) 가 같은 id 로 조회)
      if (seenIds.has(e.id)) continue;
      seenIds.add(e.id);
      docs.push({
        id: e.id, kind: "vocab", word: e.word, pinyin: e.pinyin,
        meaning: e.meaning, groupId: g.id, groupTitle: g.title,
      });
    }
  }
  for (const g of hskThemeIdioms) {
    for (const e of g.entries) {
      if (seenIds.has(e.id)) continue;
      seenIds.add(e.id);
      docs.push({
        id: e.id, kind: "idiom", word: e.word, pinyin: e.pinyin,
        meaning: e.meaning, groupId: g.id, groupTitle: g.title,
      });
    }
  }
  ms.addAll(docs);
  writeFileSync(join(OUT_DIR, "search-index.json"), JSON.stringify(ms.toJSON()), "utf8");

  // TTS 급수별 파일 맵 — "중국어 음성 미리 받기"(급수별 분할 다운로드)용
  const ttsTierFiles = buildTtsTierFiles(hskThemeVocab, hskThemeIdioms);
  writeFileSync(
    join(OUT_DIR, "zh-tts-tiers.json"),
    JSON.stringify(ttsTierFiles, null, 0),
    "utf8",
  );

  // Summary
  const htVocabCount = hskThemeVocab.reduce((s, g) => s + g.entries.length, 0);
  const htIdiomCount = hskThemeIdioms.reduce((s, g) => s + g.entries.length, 0);
  const enrichCount = Object.keys(hskEnrichment).length;
  // eslint-disable-next-line no-console
  console.log(
    `[build-content] hash=${buildHash}\n` +
    `  hsk-themes Vocab (Basic+Mid+Adv): ${hskThemeVocab.length} groups / ${htVocabCount} entries\n` +
    `  hsk-themes Idioms: ${hskThemeIdioms.length} groups / ${htIdiomCount} entries\n` +
    `  hsk-themes Adv enrichment: ${hskAdvGroups.length} groups / ${enrichCount} entries with 한자풀이\n` +
    `  search index: ${docs.length} documents\n` +
    `  tts tiers: ` +
    (["basic", "mid", "adv", "idioms"] as const)
      .map((t) => `${t}=${ttsTierFiles[t].length}`)
      .join(" / "),
  );
}

main();
