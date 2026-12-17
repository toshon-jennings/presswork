/** Turns import report notes into small on-page badges; they are never saved. */
import type { PubImportReport } from "./pub";

export interface ImportBadge {
  id: string;
  page: number;
  objectId?: string;
  label: string;
  detail: string;
  severity: "info" | "warning";
}

export function badgeLabel(tag: string | undefined, detail: string): string {
  switch (tag) {
    case "margins-estimated":
      return "margins estimated";
    case "picture-skipped":
      return "picture skipped";
    case "picture-note":
      return "picture approximated";
    case "table-rules-missing":
      return "table rules missing";
    case "table-rebuilt":
      return "table rebuilt";
    case "table-text":
      return "table text fitted";
    case "text-shrunk":
      return "text shrunk";
    case "text-clipped":
      return "text clipped";
    case "wrap-approximated":
      return "wrap approximated";
    default:
      if (/margin/i.test(detail)) return "margins estimated";
      if (/picture|image/i.test(detail)) return "picture skipped";
      if (/table/i.test(detail)) return "table note";
      return "import note";
  }
}

export function badgesFromReport(report: PubImportReport): ImportBadge[] {
  const badges: ImportBadge[] = [];
  report.issues.forEach((issue, index) => {
    const page = issue.page ?? 1;
    if (!issue.page && !/margin/i.test(issue.detail)) return;
    const severity: ImportBadge["severity"] =
      issue.tag === "picture-skipped" || issue.tag === "text-clipped" || issue.tag === "table-rules-missing"
        ? "warning"
        : "info";
    badges.push({
      id: `badge-${index}`,
      page,
      objectId: issue.objectId,
      label: badgeLabel(issue.tag, issue.detail),
      detail: issue.detail,
      severity,
    });
  });
  return badges;
}
