import type { Loan } from "@/types/database";
import { formatPHP } from "@/services/interest/calculateInterest";
import {
  diffCalendarDays,
  getLocalDateString,
  parseLocalDate,
} from "@/services/date/dateUtils";
import { t, type TranslationKey } from "@/i18n";

const SHORT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

export function getInitials(name?: string): string {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function formatShortDate(dateStr?: string | null): string {
  if (!dateStr) return "";
  const dateOnly = dateStr.trim().split(/[T ]/)[0];
  const d = parseLocalDate(dateOnly);
  if (isNaN(d.getTime())) return dateStr;
  const currentYear = new Date().getFullYear();
  const month = SHORT_MONTHS[d.getMonth()];
  const day = d.getDate();
  return d.getFullYear() === currentYear
    ? `${month} ${day}`
    : `${month} ${day}, '${String(d.getFullYear()).slice(-2)}`;
}

export function formatReadableDate(dateStr?: string | null): string {
  if (!dateStr) return t("common.noDueDate");
  const dateOnly = dateStr.trim().split(/[T ]/)[0];
  const d = parseLocalDate(dateOnly);
  if (isNaN(d.getTime())) return dateStr;
  return `${SHORT_MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
}

export function formatInterestBadge(loan: Loan): string {
  const rate = loan.interest_rate || "0";
  switch (loan.interest_type) {
    case "percentage_monthly":
      return t("format.interestMonthly", { rate });
    case "percentage_weekly":
      return t("format.interestWeekly", { rate });
    case "percentage_daily":
      return t("format.interestDaily", { rate });
    case "percentage_flat":
      return t("format.interestFlat", { rate });
    case "fixed_amount":
      return t("format.interestFixed", {
        amount: formatPHP(loan.fixed_charge_minor),
      });
    case "none":
    default:
      return t("format.interestNone");
  }
}

const BORROWER_TAG_KEYS = new Map<string, TranslationKey>([
  ["Silingan", "format.tagNeighbor"],
  ["Suki", "format.tagRegular"],
  ["Kaila", "format.tagFriend"],
  ["Pamilya", "format.tagFamily"],
  ["Trabaho", "format.tagWork"],
  ["Classmate", "format.tagClassmate"],
]);

export function formatBorrowerTag(tag: string): string {
  const key = BORROWER_TAG_KEYS.get(tag);
  return key ? t(key) : tag;
}

export function formatOverdueDays(
  dueDateStr: string | null,
  todayStr: string = getLocalDateString(),
): string {
  if (!dueDateStr) return t("format.overdue");
  if (
    isNaN(parseLocalDate(dueDateStr).getTime()) ||
    isNaN(parseLocalDate(todayStr).getTime())
  ) {
    return t("format.overdue");
  }
  const diffDays = diffCalendarDays(dueDateStr, todayStr);
  if (diffDays <= 0) return t("format.overdue");
  return t("format.overdueDays", { days: diffDays });
}

export function formatDueStatus(
  dueDateStr: string | null,
  todayStr: string = getLocalDateString(),
  variant: "short" | "full" = "short",
): { text: string; tone: "overdue" | "due_today" | "upcoming" | "none" } {
  if (!dueDateStr) {
    return { text: t("common.noDueDate"), tone: "none" };
  }
  if (
    isNaN(parseLocalDate(dueDateStr).getTime()) ||
    isNaN(parseLocalDate(todayStr).getTime())
  ) {
    return { text: dueDateStr, tone: "none" };
  }
  const diffDays = diffCalendarDays(todayStr, dueDateStr);
  if (diffDays < 0) {
    const days = Math.abs(diffDays);
    return {
      text:
        variant === "full"
          ? t(days === 1 ? "format.overdueDayFull" : "format.overdueDaysFull", {
              days,
            })
          : t("format.overdueDays", { days }),
      tone: "overdue",
    };
  }
  if (diffDays === 0) {
    return { text: t("format.dueToday"), tone: "due_today" };
  }
  return {
    text:
      variant === "full"
        ? t(diffDays === 1 ? "format.dueInDayFull" : "format.dueInDaysFull", {
            days: diffDays,
          })
        : t("format.dueInDays", { days: diffDays }),
    tone: "upcoming",
  };
}
