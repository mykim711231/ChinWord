import type { ReactNode } from "react";
import { scopeKey, type LearnScope, type ScopeOption } from "@/lib/scope-options";

/** Keep the large theme list navigable with native, accessible option groups. */
export function ScopeSelect({ id, options, value, onChange }: {
  id: string;
  options: ScopeOption[];
  value: LearnScope;
  onChange: (scope: LearnScope) => void;
}) {
  const groups: ReactNode[] = [];
  let group: ScopeOption[] = [];
  let label = "";
  function flush() {
    if (!group.length) return;
    const entries = group.map((o) => <option key={o.value} value={o.value}>{o.label.trimStart()}</option>);
    if (label) groups.push(<optgroup key={label} label={label}>{entries}</optgroup>);
    else groups.push(...entries);
    group = [];
  }
  for (const option of options) {
    if (option.value.startsWith("tier-")) {
      flush();
      label = option.value === "tier-idiom" ? "고사성어" : option.label.replace(/^──\s*/, "").split(" · ")[0];
    } else if (option.scope.kind !== "theme") {
      flush();
      label = "";
    }
    group.push(option);
  }
  flush();
  return (
    <select id={id} value={scopeKey(value)} onChange={(event) => {
      const option = options.find((item) => item.value === event.target.value);
      if (option) onChange(option.scope);
    }} className="w-full rounded-btn border border-divider bg-surface px-3 py-2 text-sm">
      {groups}
    </select>
  );
}
