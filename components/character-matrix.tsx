"use client";

import type { CharacterMatrix, MatrixColumn, MatrixViewId } from "@/lib/character-matrix";
import { MatrixFace } from "@/components/matrix-face";
import { useI18n } from "@/components/locale";
import type { MessageKey } from "@/lib/i18n";

const EMOTION_LABEL: Record<string, { en: string; pt: string }> = {
  happy: { en: "Happy", pt: "Feliz" },
  angry: { en: "Angry", pt: "Bravo" },
  sad: { en: "Sad", pt: "Triste" },
  smug_smile: { en: "Smile", pt: "Sorriso" },
  ironic: { en: "Ironic", pt: "Irônico" },
  stressed_grimace: { en: "Tense", pt: "Tenso" },
  surprised: { en: "Surprised", pt: "Surpreso" },
  thoughtful: { en: "Thoughtful", pt: "Pensativo" },
};

function emotionLabel(name: string, locale: string): string {
  const row = EMOTION_LABEL[name];
  if (!row) return name;
  return locale === "pt-BR" ? row.pt : row.en;
}

const VIEW_LABEL: Record<MatrixViewId, MessageKey> = {
  front: "front",
  three_quarter_left: "left",
  three_quarter_right: "right",
  profile: "profile",
};

const GROUP_LABEL: Record<MatrixColumn["group"], MessageKey> = {
  mouth: "matrixMouths",
  eyes: "matrixEyes",
  brows: "matrixBrows",
  expression: "matrixExpressions",
};

function columnLabel(column: MatrixColumn, locale: string, t: (key: MessageKey) => string): string {
  if (column.group === "mouth") return column.label === "smile" ? t("smile") : column.label;
  if (column.group === "eyes") {
    if (column.label === "open") return t("eyesOpen");
    if (column.label === "half") return t("eyesHalf");
    if (column.label === "closed") return t("eyesBlink");
    if (column.label === "gaze_left") return t("gazeLeft");
    if (column.label === "gaze_right") return t("gazeRight");
    return t("gazeCamera");
  }
  if (column.group === "brows") {
    if (column.label === "raised_max") return t("browsRaised");
    if (column.label === "frown") return t("browsFrown");
    return t("neutral");
  }
  if (column.label === "neutral") return t("neutral");
  return emotionLabel(column.label, locale);
}

export function CharacterMatrixBoard({ matrix }: { matrix: CharacterMatrix }) {
  const { t, locale } = useI18n();
  const groups = (["mouth", "eyes", "brows", "expression"] as const).map((group) => ({
    group,
    span: matrix.columns.filter((column) => column.group === group).length,
  }));

  return (
    <section className="mt-8 bg-black" data-testid="character-matrix" data-ground="black">
      <h2 className="text-sm font-medium">{t("matrixTitle")}</h2>
      <p className="mt-1 text-sm text-white/70">{t("matrixLead")}</p>
      <p className="mt-1 text-xs text-white/60" data-testid="matrix-contract">
        {t("matrixContract")}: {matrix.contract}. {t("matrixParityWait")}
      </p>
      <p className="mt-1 text-xs text-white/60" data-testid="matrix-signoff">
        {t("matrixSignOff")}: {matrix.signOff ?? "—"} · {t("matrixSignOffNote")}
      </p>
      <div className="mt-3 grid gap-2 text-sm text-white/80 sm:grid-cols-2" data-testid="matrix-summary">
        <p data-testid="matrix-counts">
          {t("matrixPresent")}: {matrix.summary.present} · {t("matrixMissing")}: {matrix.summary.missing} · {matrix.summary.total}
        </p>
        <p>
          {t("matrixMouths")}: {matrix.summary.byGroup.mouth.present}/{matrix.summary.byGroup.mouth.total}
          {" · "}
          {t("matrixEyes")}: {matrix.summary.byGroup.eyes.present}/{matrix.summary.byGroup.eyes.total}
          {" · "}
          {t("matrixBrows")}: {matrix.summary.byGroup.brows.present}/{matrix.summary.byGroup.brows.total}
          {" · "}
          {t("matrixExpressions")}: {matrix.summary.byGroup.expression.present}/{matrix.summary.byGroup.expression.total}
        </p>
      </div>
      {matrix.summary.gates.length ? (
        <ul className="mt-2 flex flex-wrap gap-2 text-xs text-white/60" data-testid="matrix-gates">
          {matrix.summary.gates.map((gate) => (
            <li key={`${gate.view}-${gate.name}`} className="rounded-full border border-white/15 px-2 py-1">
              {gate.view} {gate.name}: {gate.value}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-xs text-white/50" data-testid="matrix-gates-empty">
          {t("matrixNoGates")}
        </p>
      )}
      <div className="mt-4 overflow-x-auto">
        <table className="min-w-max border-separate border-spacing-1 text-left">
          <thead>
            <tr>
              <th className="sticky left-0 z-10 bg-black px-2 py-1 text-xs text-white/50">{t("matrixView")}</th>
              {groups.map((group) => (
                <th key={group.group} colSpan={group.span} className="px-2 py-1 text-xs uppercase tracking-wide text-white/50">
                  {t(GROUP_LABEL[group.group])}
                </th>
              ))}
            </tr>
            <tr>
              <th className="sticky left-0 z-10 bg-black" />
              {matrix.columns.map((column) => (
                <th key={column.id} className="w-20 px-1 py-1 text-center text-[10px] font-normal text-white/60">
                  {columnLabel(column, locale, t)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {matrix.rows.map((row) => (
              <tr key={row.id} data-testid={`matrix-row-${row.id}`}>
                <th className="sticky left-0 z-10 bg-black px-2 py-1 text-xs font-medium text-white/80">{t(VIEW_LABEL[row.id])}</th>
                {row.cells.map((cell) => (
                  <td
                    key={`${row.id}-${cell.column}`}
                    data-testid={`matrix-${row.id}-${cell.column}`}
                    data-state={cell.status}
                    className="w-20 align-top"
                  >
                    {cell.status === "present" && cell.pose && row.view ? (
                      <div className="overflow-hidden rounded-md bg-black">
                        <MatrixFace view={row.view} pose={cell.pose} />
                        <p className="sr-only">{columnLabel(matrix.columns.find((column) => column.id === cell.column)!, locale, t)}</p>
                      </div>
                    ) : (
                      <div
                        data-testid="matrix-missing"
                        className="flex aspect-[4/5] w-full items-center justify-center rounded-md bg-red-700 px-1 text-center text-[10px] font-medium uppercase tracking-wide text-white"
                      >
                        {t("missingView")}
                      </div>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
