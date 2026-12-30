import { memo, useMemo } from "react";
import { View, Text, Pressable, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { Borrower, Loan, Payment } from "@/types/database";
import { formatPHP } from "@/services/interest/calculateInterest";
import type { calculateLoanBalance } from "@/services/balance/calculateBalance";
import { parseLocalDate } from "@/services/date/dateUtils";
import {
  formatShortDate,
  formatInterestBadge,
  formatDueStatus,
} from "@/utils/formatters";
import { useLanguage } from "@/i18n";
import {
  CardActionMenu,
  type CardActionMenuItem,
} from "@/components/card-action-menu";
import { Colors } from "@/constants/theme";

export type LoanDirectoryItem = {
  type: "loan";
  id: string;
  loan: Loan;
  borrower: Borrower | undefined;
  balance: ReturnType<typeof calculateLoanBalance>;
  payments: Payment[];
  createdAt: string;
};

export type BorrowerOnlyDirectoryItem = {
  type: "borrower_only";
  id: string;
  borrower: Borrower;
  createdAt: string;
};

export type DirectoryItem = LoanDirectoryItem | BorrowerOnlyDirectoryItem;

function getLastPaymentDate(payments: Payment[]): string | null {
  let latestDate: string | null = null;
  let latestMs = -Infinity;
  for (const p of payments) {
    if (p.deleted_at || !p.payment_date) continue;
    const ms = parseLocalDate(p.payment_date).getTime();
    if (!Number.isNaN(ms) && ms > latestMs) {
      latestMs = ms;
      latestDate = p.payment_date;
    }
  }
  return latestDate;
}

export const BorrowerOnlyCard = memo(function BorrowerOnlyCard({
  item,
  onOpenDetail,
  onEdit,
  onDelete,
  onCreateLoan,
}: {
  item: BorrowerOnlyDirectoryItem;
  onOpenDetail: (borrower: Borrower) => void;
  onEdit: (borrower: Borrower) => void;
  onDelete: (borrower: Borrower) => void;
  onCreateLoan: (borrower: Borrower) => void;
}) {
  const { t } = useLanguage();
  const { borrower } = item;
  const metaParts = [borrower.phone, borrower.address].filter(Boolean);

  const menuItems = useMemo<CardActionMenuItem[]>(
    () => [
      {
        key: "details",
        label: t("borrowerCard.viewFullDetails"),
        icon: "person-outline",
        onPress: () => onOpenDetail(borrower),
      },
      {
        key: "edit",
        label: t("borrowerCard.editBorrower"),
        icon: "create-outline",
        onPress: () => onEdit(borrower),
      },
      {
        key: "delete",
        label: t("common.delete"),
        icon: "trash-outline",
        destructive: true,
        onPress: () => onDelete(borrower),
      },
    ],
    [borrower, onOpenDetail, onEdit, onDelete, t],
  );

  return (
    <Pressable
      onPress={() => onOpenDetail(borrower)}
      accessibilityRole="button"
      accessibilityLabel={t("borrowerCard.viewBorrowerA11y", {
        name: borrower.name,
      })}
      style={[cardStyles.cardShadow, { borderColor: "#95CCA7" }]}
      className="rounded-2xl bg-white border overflow-hidden active:opacity-95"
    >
      <View className="px-4 pt-3.5 pb-3 gap-2.5">
        <View className="flex-row items-center gap-3">
          <View className="flex-1 min-w-0">
            <Text
              numberOfLines={1}
              className="text-base font-extrabold text-ink"
            >
              {borrower.name}
            </Text>
            <Text
              numberOfLines={1}
              className="text-xs text-slate font-medium mt-0.5"
            >
              {metaParts.length > 0
                ? metaParts.join(" · ")
                : t("borrowerCard.registeredBorrower")}
            </Text>
          </View>

          <CardActionMenu
            items={menuItems}
            accessibilityLabel={t("borrowerCard.moreActionsA11y", {
              name: borrower.name,
            })}
          />
        </View>

        <View className="flex-row items-center">
          <View
            className="px-2.5 py-1 rounded-full flex-row items-center gap-1.5"
            style={{ backgroundColor: "#E7F6EC" }}
          >
            <Ionicons
              name="person-outline"
              size={12}
              color={Colors.light.primaryDark}
            />
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.85}
              className="text-[11px] font-bold text-forest-900"
            >
              {t("borrowerCard.noLoanYet")}
            </Text>
          </View>
        </View>
      </View>

      <View
        className="px-4 py-3 border-t"
        style={{
          backgroundColor: "#F1FAF4",
          borderTopColor: "#D5ECDD",
        }}
      >
        <Pressable
          className="min-h-[48px] py-3 px-4 rounded-xl bg-forest-900 flex-row items-center justify-center gap-2 active:opacity-85"
          onPress={(e) => {
            e.stopPropagation();
            onCreateLoan(borrower);
          }}
          accessibilityRole="button"
          accessibilityLabel={t("borrowerCard.createLoanA11y", {
            name: borrower.name,
          })}
        >
          <Ionicons
            name="add-circle-outline"
            size={18}
            color={Colors.light.card}
          />
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.8}
            className="text-white text-sm font-extrabold tracking-wide"
          >
            {t("borrowerCard.createLoan")}
          </Text>
        </Pressable>
      </View>
    </Pressable>
  );
});

export const LoanCard = memo(function LoanCard({
  item,
  onOpenDetail,
  onOpenBorrowerDetail,
  onEditBorrower,
  onDeleteLoan,
  onOpenPay,
}: {
  item: LoanDirectoryItem;
  onOpenDetail: (loan: Loan) => void;
  onOpenBorrowerDetail: (borrower: Borrower) => void;
  onEditBorrower: (borrower: Borrower) => void;
  onDeleteLoan: (loan: Loan, borrowerName: string) => void;
  onOpenPay: (loan: Loan) => void;
}) {
  const { t } = useLanguage();
  const { loan, borrower, balance, payments } = item;
  const isPaid = balance.isPaid;
  const percentPaid =
    balance.totalOwedMinor > 0
      ? Math.min(
          100,
          Math.round((balance.totalPaidMinor / balance.totalOwedMinor) * 100),
        )
      : 100;
  const dueInfo = formatDueStatus(loan.due_date);
  const isDueToday = !isPaid && dueInfo.tone === "due_today";
  const isOverdue = !isPaid && balance.isOverdue;
  const borrowerName = borrower?.name || t("common.unknownBorrower");
  const interestBadge = formatInterestBadge(loan);
  const lastPaymentDate = useMemo(
    () => getLastPaymentDate(payments),
    [payments],
  );
  const paymentCount = payments.length;
  const loanNote = loan.notes?.trim() || "";

  const paymentSummaryText = useMemo(() => {
    if (paymentCount === 0) return t("borrowerCard.noPaymentsYet");
    const countLabel =
      paymentCount === 1
        ? t("borrowerCard.paymentCountOne")
        : t("borrowerCard.paymentCountMany", { count: paymentCount });
    return lastPaymentDate
      ? t("borrowerCard.lastPaymentSummary", {
          countLabel,
          date: formatShortDate(lastPaymentDate),
        })
      : countLabel;
  }, [paymentCount, lastPaymentDate, t]);

  const cardTheme = useMemo(() => {
    if (isPaid) {
      return {
        border: "#B8DFC5",
        pillBg: "#DCFCE7",
        pillText: "#14532D",
        pillIcon: "checkmark-circle" as const,
        pillIconColor: Colors.light.success,
        pillLabel: lastPaymentDate
          ? t("borrowerCard.settledWithDate", {
              date: formatShortDate(lastPaymentDate),
            })
          : t("borrowerCard.settled"),
        bandBg: "#F3FAF6",
        bandBorder: "#D7ECE0",
        bandMuted: "#476054",
        trackBg: "#D5ECDD",
        amountColor: Colors.light.success,
        percentColor: Colors.light.success,
      };
    }
    if (isOverdue) {
      return {
        border: "#E5A8A8",
        pillBg: "#FEE2E2",
        pillText: "#991B1B",
        pillIcon: "alert-circle" as const,
        pillIconColor: Colors.light.danger,
        pillLabel: dueInfo.text,
        bandBg: "#FFF7F7",
        bandBorder: "#F3D5D5",
        bandMuted: "#6E4B4B",
        trackBg: "#F6D5D5",
        amountColor: Colors.light.danger,
        percentColor: Colors.light.warning,
      };
    }
    if (isDueToday) {
      return {
        border: "#E5C381",
        pillBg: "#FEF3C7",
        pillText: "#78350F",
        pillIcon: "alarm-outline" as const,
        pillIconColor: Colors.light.warning,
        pillLabel: dueInfo.text,
        bandBg: "#FFFBF2",
        bandBorder: "#F2E1BC",
        bandMuted: "#6B5836",
        trackBg: "#F2E2BD",
        amountColor: Colors.light.primaryDark,
        percentColor: Colors.light.warning,
      };
    }
    return {
      border: "#95CCA7",
      pillBg: "#E7F6EC",
      pillText: Colors.light.primaryDark,
      pillIcon: "time-outline" as const,
      pillIconColor: Colors.light.primaryDark,
      pillLabel: dueInfo.text,
      bandBg: "#F1FAF4",
      bandBorder: "#D5ECDD",
      bandMuted: "#4A6157",
      trackBg: "#D5ECDD",
      amountColor: Colors.light.primaryDark,
      percentColor: Colors.light.primary,
    };
  }, [isPaid, isOverdue, isDueToday, dueInfo.text, lastPaymentDate, t]);

  const menuItems = useMemo<CardActionMenuItem[]>(
    () => [
      ...(borrower
        ? [
            {
              key: "details",
              label: t("borrowerCard.viewFullDetails"),
              icon: "person-outline" as const,
              onPress: () => onOpenBorrowerDetail(borrower),
            },
            {
              key: "edit",
              label: t("borrowerCard.editBorrower"),
              icon: "create-outline" as const,
              onPress: () => onEditBorrower(borrower),
            },
          ]
        : []),
      {
        key: "delete",
        label: t("borrowerCard.deleteLoan"),
        icon: "trash-outline",
        destructive: true,
        onPress: () => onDeleteLoan(loan, borrowerName),
      },
    ],
    [
      borrower,
      borrowerName,
      loan,
      onOpenBorrowerDetail,
      onEditBorrower,
      onDeleteLoan,
      t,
    ],
  );

  return (
    <Pressable
      onPress={() => onOpenDetail(loan)}
      accessibilityRole="button"
      accessibilityLabel={t("borrowerCard.viewLoanA11y", {
        name: borrowerName,
      })}
      style={[cardStyles.cardShadow, { borderColor: cardTheme.border }]}
      className="rounded-2xl bg-white border overflow-hidden active:opacity-95"
    >
      {/* Top Section: Borrower Identity + Inline Status & Menu */}
      <View className="px-4 pt-3.5 pb-3 gap-2.5 bg-white">
        <View className="flex-row items-center gap-3">
          <View className="flex-1 min-w-0">
            <Text
              numberOfLines={1}
              className="text-base font-extrabold text-ink"
            >
              {borrowerName}
            </Text>

            <Text
              numberOfLines={1}
              className="text-xs text-slate font-medium mt-0.5"
            >
              {t("borrowerCard.lentDate", {
                date: formatShortDate(loan.loan_date),
              })}
              {loan.due_date
                ? ` · ${t("borrowerCard.dueDate", {
                    date: formatShortDate(loan.due_date),
                  })}`
                : ""}
            </Text>
          </View>

          <CardActionMenu
            items={menuItems}
            accessibilityLabel={t("borrowerCard.moreActionsA11y", {
              name: borrowerName,
            })}
          />
        </View>

        <View className="flex-row items-center justify-between gap-2">
          <View
            className="px-2.5 py-1 rounded-full flex-row items-center gap-1.5 shrink-0 max-w-[65%]"
            style={{ backgroundColor: cardTheme.pillBg }}
          >
            <Ionicons
              name={cardTheme.pillIcon}
              size={13}
              color={cardTheme.pillIconColor}
            />
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}
              className="text-[11px] font-extrabold"
              style={{ color: cardTheme.pillText }}
            >
              {cardTheme.pillLabel}
            </Text>
          </View>

          {!isPaid && (
            <Text
              numberOfLines={1}
              className="text-[11px] font-medium text-slate flex-1 text-right"
            >
              {paymentSummaryText}
            </Text>
          )}
        </View>

        {loanNote.length > 0 && (
          <View className="flex-row items-center gap-1.5">
            <Ionicons
              name="document-text-outline"
              size={13}
              color={Colors.light.textSecondary}
            />
            <Text
              numberOfLines={1}
              className="text-xs text-slate font-medium flex-1"
            >
              {loanNote}
            </Text>
          </View>
        )}
      </View>

      {/* Bottom Ledger Band: Tinted Financial Summary + Primary Action */}
      <View
        className="px-4 py-3.5 border-t gap-3"
        style={{
          backgroundColor: cardTheme.bandBg,
          borderTopColor: cardTheme.bandBorder,
        }}
      >
        <View className="flex-row items-end justify-between gap-3">
          <View className="flex-1 min-w-0">
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.82}
              className="text-xs font-semibold"
              style={{ color: cardTheme.bandMuted }}
            >
              {isPaid
                ? t("borrowerCard.totalPaid")
                : t("borrowerCard.remainingBalance")}{" "}
              ·{" "}
              <Text className="font-bold text-forest-900">{interestBadge}</Text>
            </Text>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.78}
              style={{
                fontVariant: ["tabular-nums"],
                color: cardTheme.amountColor,
              }}
              className="text-[26px] font-black tracking-tight mt-0.5"
            >
              {formatPHP(
                isPaid ? balance.totalOwedMinor : balance.remainingBalanceMinor,
              )}
            </Text>
          </View>

          {isPaid ? (
            <View
              pointerEvents="none"
              style={cardStyles.paidStampBox}
              className="shrink-0"
            >
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.8}
                style={cardStyles.paidStampTitle}
              >
                {t("borrowerCard.paidStampTitle")}
              </Text>
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.75}
                style={cardStyles.paidStampSub}
              >
                {t("borrowerCard.paidStampSub")}
              </Text>
            </View>
          ) : (
            <View className="items-end shrink-0">
              <Text
                numberOfLines={1}
                className="text-[11px] font-semibold"
                style={{ color: cardTheme.bandMuted }}
              >
                {t("borrowerCard.totalOwed")}
              </Text>
              <Text
                style={{ fontVariant: ["tabular-nums"] }}
                className="text-sm font-extrabold text-ink mt-0.5"
              >
                {formatPHP(balance.totalOwedMinor)}
              </Text>
            </View>
          )}
        </View>

        {/* Principal + Interest/Fee Split (only when interest/fee exists) */}
        {balance.interestMinor > 0 && (
          <View className="flex-row items-center justify-between gap-2">
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.82}
              style={{
                fontVariant: ["tabular-nums"],
                color: cardTheme.bandMuted,
              }}
              className="text-xs font-medium"
            >
              {t("borrowerCard.principal")}{" "}
              <Text className="font-bold text-ink">
                {formatPHP(balance.principalMinor)}
              </Text>
              {"  +  "}
              {loan.interest_type === "fixed_amount"
                ? `${t("borrowerCard.fee")} `
                : `${t("borrowerCard.interest")} `}
              <Text className="font-bold text-ink">
                {formatPHP(balance.interestMinor)}
              </Text>
            </Text>
          </View>
        )}

        {/* Repayment Progress (active loans only) */}
        {!isPaid && (
          <View className="gap-1.5">
            <View
              className="h-2 rounded-full overflow-hidden"
              style={{ backgroundColor: cardTheme.trackBg }}
            >
              <View
                className={`h-full rounded-full ${
                  isOverdue || isDueToday ? "bg-amber-500" : "bg-bai"
                }`}
                style={{ width: `${percentPaid}%` }}
              />
            </View>
            <View className="flex-row justify-between items-center gap-2">
              <Text
                numberOfLines={1}
                style={{
                  fontVariant: ["tabular-nums"],
                  color: cardTheme.bandMuted,
                }}
                className="text-xs font-medium flex-1"
              >
                {t("borrowerCard.paid")}{" "}
                <Text className="font-bold text-ink">
                  {formatPHP(balance.totalPaidMinor)}
                </Text>
              </Text>
              <Text
                numberOfLines={1}
                style={{
                  fontVariant: ["tabular-nums"],
                  color: cardTheme.percentColor,
                }}
                className="text-xs font-extrabold shrink-0"
              >
                {t("borrowerCard.percentPaid", { percent: percentPaid })}
              </Text>
            </View>
          </View>
        )}

        {/* Primary Action (unpaid loans only; 48px touch target) */}
        {!isPaid && (
          <Pressable
            className="min-h-[48px] py-3 px-4 rounded-xl bg-forest-900 flex-row items-center justify-center gap-2 active:opacity-85"
            onPress={(e) => {
              e.stopPropagation();
              onOpenPay(loan);
            }}
            accessibilityRole="button"
            accessibilityLabel={t("borrowerCard.recordPaymentA11y", {
              name: borrowerName,
            })}
          >
            <Ionicons name="cash-outline" size={18} color={Colors.light.card} />
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}
              className="text-sm font-extrabold text-white tracking-wide"
            >
              {t("borrowerCard.recordPayment")}
            </Text>
          </Pressable>
        )}
      </View>
    </Pressable>
  );
});

const cardStyles = StyleSheet.create({
  cardShadow: {
    shadowColor: Colors.light.primaryDark,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.08,
    shadowRadius: 10,
    elevation: 3,
  },
  paidStampBox: {
    transform: [{ rotate: "-8deg" }],
    borderWidth: 2,
    borderStyle: "dashed",
    borderColor: Colors.light.success,
    backgroundColor: "rgba(236, 253, 245, 0.72)",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  paidStampTitle: {
    fontSize: 20,
    fontWeight: "900",
    letterSpacing: 3.5,
    color: Colors.light.success,
    lineHeight: 22,
  },
  paidStampSub: {
    fontSize: 8,
    fontWeight: "900",
    letterSpacing: 1.5,
    color: Colors.light.success,
    marginTop: 1,
  },
});
