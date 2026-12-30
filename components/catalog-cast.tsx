"use client";

/* eslint-disable @next/next/no-img-element */
import { portraitImageUrl, readyCast, type Portrait } from "@/lib/catalog";
import { useI18n } from "@/components/locale";
import { cn } from "cn";

export function CatalogCast({
  selected,
  onToggle,
  max = 3,
  hint,
}: {
  selected: string[];
  onToggle: (id: string) => void;
  max?: number;
  hint?: string;
}) {
  const { t } = useI18n();
  const cast = readyCast();
  return (
    <section data-testid="catalog-cast" className="mt-8 min-w-0">
      <h2 className="text-sm font-medium">{t("catalogCast")}</h2>
      <p className="mt-1 max-w-xl text-sm text-muted-foreground">{hint ?? t("catalogCastHint")}</p>
      <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {cast.map((portrait) => (
          <li key={portrait.id} className="min-w-0">
            <CastCard
              portrait={portrait}
              selected={selected.includes(portrait.id)}
              disabled={!selected.includes(portrait.id) && selected.length >= max}
              onToggle={() => onToggle(portrait.id)}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

function CastCard({
  portrait,
  selected,
  disabled,
  onToggle,
}: {
  portrait: Portrait;
  selected: boolean;
  disabled: boolean;
  onToggle: () => void;
}) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      data-testid="catalog-card"
      data-portrait={portrait.id}
      data-generated={portrait.generated === true ? "true" : "false"}
      aria-pressed={selected}
      disabled={disabled}
      onClick={onToggle}
      className={cn(
        "flex w-full min-w-0 flex-col overflow-hidden rounded-[1.25rem] border bg-black text-left transition",
        selected ? "border-white/50" : "border-white/10 hover:border-white/25",
        disabled && "opacity-40",
      )}
    >
      <span className="flex aspect-[4/5] items-center justify-center bg-black">
        <img src={portraitImageUrl(portrait.id)} alt="" className="max-h-full max-w-full object-contain" />
      </span>
      <span className="flex min-w-0 flex-col gap-1 px-3 py-2">
        <span className="truncate text-sm font-medium">{portrait.name}</span>
        <span data-testid="not-generated" className="text-[11px] uppercase tracking-wide text-amber-200">
          {t("notGenerated")}
        </span>
      </span>
    </button>
  );
}
