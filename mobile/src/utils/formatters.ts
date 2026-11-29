import type { Loan } from "@/types/database";
import { formatPHP } from "@/services/interest/calculateInterest";
import { parseLocalDate } from "@/services/date/dateUtils";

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
  const d = parseLocalDate(dateStr);
  if (isNaN(d.getTime())) return dateStr;
  const currentYear = new Date().getFullYear();
  const month = SHORT_MONTHS[d.getMonth()];
  const day = d.getDate();
  return d.getFullYear() === currentYear
    ? `${month} ${day}`
    : `${month} ${day}, '${String(d.getFullYear()).slice(-2)}`;
}

export function formatReadableDate(dateStr?: string | null): string {
  if (!dateStr) return "Open Ended";
  const d = parseLocalDate(dateStr);
  if (isNaN(d.getTime())) return dateStr;
  return `${SHORT_MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
}

export function formatInterestBadge(loan: Loan): string {
  const rate = loan.interest_rate || "0";
  switch (loan.interest_type) {
    case "percentage_monthly":
      return `${rate}% / mo`;
    case "percentage_weekly":
      return `${rate}% / wk`;
    case "percentage_daily":
      return `${rate}% / day`;
    case "percentage_flat":
      return `${rate}% flat`;
    case "fixed_amount":
      return `+${formatPHP(loan.fixed_charge_minor)} fee`;
    case "none":
    default:
      return "0% interest";
  }
}
