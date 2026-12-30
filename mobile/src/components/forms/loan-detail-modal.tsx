import React from "react";
import {
  View,
  Text,
  ScrollView,
  Pressable,
  Modal,
  Linking,
  StyleSheet,
  Platform,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { Loan, Borrower, Payment } from "@/types/database";
import { formatPHP } from "@/services/interest/calculateInterest";
import { calculateLoanBalance } from "@/services/balance/calculateBalance";
import { getLocalDateString } from "@/services/date/dateUtils";
import {
  formatBorrowerTag,
  formatDueStatus,
  formatReadableDate,
} from "@/utils/formatters";
import { useLanguage } from "@/i18n";
import { Colors } from "@/constants/theme";
import { Frog } from "@/components/frog";
import { ConfirmModal } from "@/components/confirm-modal";
import { enforceImmersiveSystemBars } from "@/utils/system-bars";
import DashboardBg from "@/assets/images/DASHBOARD_BG.svg";

interface LoanDetailModalProps {
  visible: boolean;
  onClose: () => void;
  loan: Loan | null;
  borrower: Borrower | null;
  payments: Payment[];
  onRecordPayment?: (loan: Loan) => void;
  onDeleteLoan?: (loan: Loan) => void;
  onEditBorrower?: (borrower: Borrower) => void;
}

export function LoanDetailModal({
  visible,
  onClose,
  loan,
  borrower,
  payments,
  onRecordPayment,
  onDeleteLoan,
  onEditBorrower,
}: LoanDetailModalProps) {
  const { t } = useLanguage();
  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = React.useState(false);

  if (!loan) return null;

  const confirmDelete = () => {
    setIsDeleteConfirmOpen(true);
  };

  const loanPayments = payments.filter(
    (p) => p.loan_id === loan.id && !p.deleted_at,
  );
  const balance = calculateLoanBalance(loan, loanPayments);

  const percentPaid =
    balance.totalOwedMinor > 0
      ? Math.min(
          100,
          Math.round((balance.totalPaidMinor / balance.totalOwedMinor) * 100),
        )
      : 100;

  // Due date calculation
  const dueInfo = formatDueStatus(loan.due_date, getLocalDateString(), "full");
  const isDueToday = !balance.isPaid && dueInfo.tone === "due_today";

  // Extract tag from notes if any
  let tagMatch = borrower?.notes?.match(/^\[(.*?)\]/);
  const tag = tagMatch ? tagMatch[1] : null;

  const handleCall = () => {
    if (borrower?.phone) {
      Linking.openURL(`tel:${borrower.phone}`);
    }
  };

  const formatInterestTypeLabel = (type: string, rate: string | null) => {
    switch (type) {
      case "percentage_monthly":
        return t("loanDetail.interestMonthly", { rate: rate || "0" });
      case "percentage_daily":
        return t("loanDetail.interestDaily", { rate: rate || "0" });
      case "percentage_weekly":
        return t("loanDetail.interestWeekly", { rate: rate || "0" });
      case "percentage_flat":
        return t("loanDetail.interestFlat", { rate: rate || "0" });
      case "fixed_amount":
        return t("loanDetail.interestFixed");
      case "none":
      default:
        return t("loanDetail.interestNone");
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle={Platform.OS === "ios" ? "pageSheet" : "fullScreen"}
      statusBarTranslucent
      onShow={enforceImmersiveSystemBars}
      onRequestClose={onClose}
    >
      <View className="flex-1 bg-paper">
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          <DashboardBg
            width="100%"
            height="100%"
            preserveAspectRatio="xMidYMid slice"
          />
        </View>

        <SafeAreaView className="flex-1" edges={["top", "bottom"]}>
          {/* Top Bar */}
          <View className="px-5 pt-5 pb-2 flex-row items-center justify-between gap-2">
            <Pressable
              onPress={onClose}
              hitSlop={12}
              className="flex-row items-center gap-1.5 py-2 px-3 rounded-full bg-white/80 active:bg-white border border-border shadow-xs shrink-0"
              accessibilityLabel={t("common.back")}
            >
              <Ionicons name="arrow-back" size={18} color="#173D35" />
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.78}
                className="text-forest-900 font-extrabold text-xs"
              >
                {t("common.back")}
              </Text>
            </Pressable>

            <View className="flex-row items-center gap-2 shrink">
              {borrower && onEditBorrower && (
                <Pressable
                  onPress={() => onEditBorrower(borrower)}
                  hitSlop={8}
                  className="flex-row items-center gap-1 py-2 px-3 rounded-full bg-white/80 border border-border active:bg-white shadow-xs"
                  accessibilityLabel={t("loanDetail.editBorrowerA11y")}
                >
                  <Ionicons name="create-outline" size={14} color="#173D35" />
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.78}
                    className="text-xs font-extrabold text-forest-900"
                  >
                    {t("common.edit")}
                  </Text>
                </Pressable>
              )}
              {onDeleteLoan && (
                <Pressable
                  onPress={confirmDelete}
                  hitSlop={8}
                  className="flex-row items-center gap-1 py-2 px-3 rounded-full bg-red-50 border border-red-200 active:bg-red-100 shrink-0"
                  accessibilityLabel={t("loanDetail.deleteLoanA11y")}
                >
                  <Ionicons name="trash-outline" size={14} color="#DC2626" />
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.78}
                    className="text-xs font-bold text-danger"
                  >
                    {t("common.delete")}
                  </Text>
                </Pressable>
              )}
            </View>
          </View>

          <ScrollView
            contentContainerStyle={{
              paddingHorizontal: 16,
              paddingTop: 8,
              paddingBottom: 32,
              gap: 12,
            }}
          >
            {/* 1. Borrower Identity Card */}
            <View
              style={[detailStyles.cardShadow, { borderColor: "#95CCA7" }]}
              className="rounded-2xl p-4 bg-white border flex-row items-center justify-between gap-3"
            >
              <View className="flex-1 min-w-0">
                <View className="flex-row items-center gap-1.5 flex-wrap">
                  <Text
                    numberOfLines={1}
                    className="text-base font-black text-ink shrink"
                  >
                    {borrower?.name || t("common.unknownBorrower")}
                  </Text>
                  {tag && (
                    <View className="px-1.5 py-0.5 rounded bg-mint/40 border border-border">
                      <Text className="text-[10px] font-bold text-forest-900">
                        {formatBorrowerTag(tag)}
                      </Text>
                    </View>
                  )}
                </View>
                <Text
                  numberOfLines={1}
                  className="text-xs text-slate font-medium mt-0.5"
                >
                  {[borrower?.phone, borrower?.address]
                    .filter(Boolean)
                    .join(" · ") || t("loanDetail.borrowerFallback")}
                </Text>
              </View>

              {borrower?.phone && (
                <Pressable
                  onPress={handleCall}
                  hitSlop={8}
                  className="min-h-[40px] py-2 px-3.5 rounded-xl bg-forest-900/10 border border-forest-900/20 flex-row items-center gap-1.5 active:bg-forest-900/20 shrink-0"
                  accessibilityLabel={t("loanDetail.callA11y", {
                    phone: borrower.phone,
                  })}
                >
                  <Ionicons name="call" size={14} color={Colors.light.primaryDark} />
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.78}
                    className="text-xs font-extrabold text-forest-900"
                  >
                    {t("loanDetail.call")}
                  </Text>
                </Pressable>
              )}
            </View>

            {/* 2. Balance & Repayment Card */}
            <View
              style={[
                detailStyles.cardShadow,
                {
                  borderColor: balance.isOverdue
                    ? "#E5A8A8"
                    : isDueToday
                      ? "#E5C381"
                      : "#95CCA7",
                },
              ]}
              className="rounded-2xl bg-white border overflow-hidden"
            >
              <View className="px-4 pt-4 pb-3 flex-row items-center justify-between gap-2 bg-white">
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.85}
                  className="flex-1 min-w-0 text-xs font-bold text-slate uppercase tracking-wider"
                >
                  {balance.isPaid
                    ? t("loanDetail.totalSettled")
                    : t("loanDetail.remainingBalance")}
                </Text>
                {balance.isPaid ? (
                  <View
                    className="px-2.5 py-1 rounded-full flex-row items-center gap-1 shrink-0"
                    style={{ backgroundColor: "#DCFCE7" }}
                  >
                    <Ionicons
                      name="checkmark-circle"
                      size={12}
                      color={Colors.light.success}
                    />
                    <Text
                      numberOfLines={1}
                      className="text-[11px] font-extrabold"
                      style={{ color: "#14532D" }}
                    >
                      {t("loanDetail.settled")}
                    </Text>
                  </View>
                ) : balance.isOverdue ? (
                  <View
                    className="px-2.5 py-1 rounded-full flex-row items-center gap-1 shrink max-w-[50%]"
                    style={{ backgroundColor: "#FEE2E2" }}
                  >
                    <Ionicons
                      name="alert-circle"
                      size={12}
                      color={Colors.light.danger}
                      style={{ flexShrink: 0 }}
                    />
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.75}
                      className="text-[11px] font-extrabold shrink"
                      style={{ color: "#991B1B" }}
                    >
                      {dueInfo.text}
                    </Text>
                  </View>
                ) : isDueToday ? (
                  <View
                    className="px-2.5 py-1 rounded-full flex-row items-center gap-1 shrink max-w-[50%]"
                    style={{ backgroundColor: "#FEF3C7" }}
                  >
                    <Ionicons
                      name="alarm-outline"
                      size={12}
                      color={Colors.light.warning}
                      style={{ flexShrink: 0 }}
                    />
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.75}
                      className="text-[11px] font-extrabold shrink"
                      style={{ color: "#78350F" }}
                    >
                      {dueInfo.text}
                    </Text>
                  </View>
                ) : (
                  <View
                    className="px-2.5 py-1 rounded-full flex-row items-center gap-1 shrink max-w-[50%]"
                    style={{ backgroundColor: "#E7F6EC" }}
                  >
                    <Ionicons
                      name="time-outline"
                      size={12}
                      color={Colors.light.primaryDark}
                      style={{ flexShrink: 0 }}
                    />
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.75}
                      className="text-[11px] font-extrabold text-forest-900 shrink"
                    >
                      {dueInfo.text}
                    </Text>
                  </View>
                )}
              </View>

              <View
                className="px-4 py-3.5 border-t gap-3"
                style={{
                  backgroundColor: balance.isOverdue
                    ? "#FFF7F7"
                    : isDueToday
                      ? "#FFFBF2"
                      : "#F1FAF4",
                  borderTopColor: balance.isOverdue
                    ? "#F3D5D5"
                    : isDueToday
                      ? "#F2E1BC"
                      : "#D5ECDD",
                }}
              >
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.72}
                  style={{ fontVariant: ["tabular-nums"] }}
                  className={`text-3xl font-black tracking-tight ${
                    balance.isOverdue
                      ? "text-danger"
                      : balance.isPaid
                        ? "text-emerald-700"
                        : "text-forest-900"
                  }`}
                >
                  {formatPHP(
                    balance.isPaid
                      ? balance.totalOwedMinor
                      : balance.remainingBalanceMinor,
                  )}
                </Text>

                {/* Progress Bar & Stats */}
                <View className="gap-1.5">
                  <View
                    className="h-2 rounded-full overflow-hidden"
                    style={{
                      backgroundColor: balance.isOverdue
                        ? "#F6D5D5"
                        : isDueToday
                          ? "#F2E2BD"
                          : "#D5ECDD",
                    }}
                  >
                    <View
                      className={`h-full rounded-full ${
                        balance.isOverdue || isDueToday
                          ? "bg-amber-500"
                          : "bg-bai"
                      }`}
                      style={{ width: `${percentPaid}%` }}
                    />
                  </View>
                  <View className="flex-row justify-between items-center gap-2">
                    <View className="flex-1 min-w-0 flex-row items-baseline gap-1">
                      <Text
                        style={{
                          color: balance.isOverdue
                            ? "#6E4B4B"
                            : isDueToday
                              ? "#6B5836"
                              : "#4A6157",
                        }}
                        className="text-xs font-semibold shrink-0"
                      >
                        {t("loanDetail.paidLabel")}
                      </Text>
                      <Text
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.78}
                        style={{ fontVariant: ["tabular-nums"] }}
                        className="flex-1 min-w-0 text-xs font-bold text-ink"
                      >
                        {formatPHP(balance.totalPaidMinor)}
                      </Text>
                    </View>
                    <Text
                      style={{
                        fontVariant: ["tabular-nums"],
                        color:
                          balance.isOverdue || isDueToday
                            ? Colors.light.warning
                            : Colors.light.primary,
                      }}
                      className="text-xs font-extrabold shrink-0"
                    >
                      {t("loanDetail.percentRepaid", { percent: percentPaid })}
                    </Text>
                  </View>
                </View>
              </View>
            </View>

            {/* 3. Loan Information Card */}
            <View
              style={[detailStyles.cardShadow, { borderColor: "#95CCA7" }]}
              className="rounded-2xl p-4 bg-white border"
            >
              <Text className="text-xs font-black text-forest-900 uppercase tracking-widest mb-3">
                {t("loanDetail.termsTitle")}
              </Text>

              <View className="gap-2.5">
                <View className="flex-row justify-between items-center gap-3">
                  <Text className="text-xs text-slate font-medium shrink-0">
                    {t("loanDetail.principal")}
                  </Text>
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.8}
                    style={{ fontVariant: ["tabular-nums"] }}
                    className="flex-1 min-w-0 text-right text-xs font-bold text-ink"
                  >
                    {formatPHP(balance.principalMinor)}
                  </Text>
                </View>

                <View className="flex-row justify-between items-center gap-3">
                  <Text className="text-xs text-slate font-medium shrink-0">
                    {t("loanDetail.interest")}
                  </Text>
                  <Text
                    numberOfLines={2}
                    className="flex-1 min-w-0 text-right text-xs font-bold text-ink"
                  >
                    {formatInterestTypeLabel(
                      loan.interest_type,
                      loan.interest_rate,
                    )}
                    {balance.interestMinor > 0 &&
                      ` (+${formatPHP(balance.interestMinor)})`}
                  </Text>
                </View>

                <View className="flex-row justify-between items-center gap-3">
                  <Text className="text-xs text-slate font-medium shrink-0">
                    {t("loanDetail.totalDue")}
                  </Text>
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.8}
                    style={{ fontVariant: ["tabular-nums"] }}
                    className="flex-1 min-w-0 text-right text-xs font-black text-forest-900"
                  >
                    {formatPHP(balance.totalOwedMinor)}
                  </Text>
                </View>

                <View className="h-px bg-slate-100 my-1" />

                <View className="flex-row justify-between items-center gap-3">
                  <Text className="text-xs text-slate font-medium shrink-0">
                    {t("loanDetail.dateLent")}
                  </Text>
                  <Text className="flex-1 min-w-0 text-right text-xs font-bold text-ink">
                    {formatReadableDate(loan.loan_date)}
                  </Text>
                </View>

                <View className="flex-row justify-between items-center gap-3">
                  <Text className="text-xs text-slate font-medium shrink-0">
                    {t("loanDetail.dueDate")}
                  </Text>
                  <Text
                    className={`flex-1 min-w-0 text-right text-xs font-bold ${
                      dueInfo.tone === "overdue" && !balance.isPaid
                        ? "text-danger"
                        : "text-ink"
                    }`}
                  >
                    {formatReadableDate(loan.due_date)}
                  </Text>
                </View>

                {loan.notes && (
                  <>
                    <View className="h-px bg-slate-100 my-1" />
                    <View className="flex-row items-start gap-2 pt-0.5">
                      <Ionicons
                        name="document-text-outline"
                        size={14}
                        color="#66716D"
                        style={{ marginTop: 1 }}
                      />
                      <Text className="flex-1 text-xs text-slate font-medium leading-4">
                        {loan.notes}
                      </Text>
                    </View>
                  </>
                )}
              </View>
            </View>

            {/* Payment History Section */}
            <View className="gap-2.5">
              <View className="flex-row items-center justify-between gap-2 px-1">
                <Text
                  numberOfLines={1}
                  className="flex-1 min-w-0 text-xs font-black text-forest-900 uppercase tracking-wider"
                >
                  {t("loanDetail.paymentHistoryTitle", {
                    count: loanPayments.length,
                  })}
                </Text>
                {loanPayments.length > 0 && (
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.8}
                    style={{ fontVariant: ["tabular-nums"] }}
                    className="text-xs font-bold text-emerald-800 shrink max-w-[55%] text-right"
                  >
                    {t("loanDetail.paymentHistoryTotal", {
                      amount: formatPHP(balance.totalPaidMinor),
                    })}
                  </Text>
                )}
              </View>

              {loanPayments.length === 0 ? (
                <View
                  style={[detailStyles.cardShadow, { borderColor: "#95CCA7" }]}
                  className="rounded-2xl p-6 bg-white border items-center justify-center gap-2"
                >
                  <Frog
                    mood={balance.isOverdue ? "overdue" : "empty"}
                    size={52}
                  />
                  <Text className="text-sm font-bold text-forest-900">
                    {t("loanDetail.emptyPaymentsTitle")}
                  </Text>
                  <Text className="text-xs text-slate text-center max-w-[240px]">
                    {t("loanDetail.emptyPaymentsBody")}
                  </Text>
                </View>
              ) : (
                <View
                  style={[detailStyles.cardShadow, { borderColor: "#95CCA7" }]}
                  className="rounded-2xl bg-white border overflow-hidden"
                >
                  {loanPayments.map((p, index) => (
                    <View
                      key={p.id}
                      className={`p-4 flex-row items-center justify-between ${
                        index < loanPayments.length - 1
                          ? "border-b border-slate-100"
                          : ""
                      }`}
                    >
                      <View className="flex-row items-center gap-3 flex-1 min-w-0 pr-2">
                        <View className="w-10 h-10 rounded-full bg-emerald-50 border border-emerald-200 items-center justify-center shrink-0">
                          <Ionicons
                            name="checkmark"
                            size={18}
                            color="#16A34A"
                          />
                        </View>
                        <View className="flex-1 min-w-0">
                          <Text
                            numberOfLines={1}
                            adjustsFontSizeToFit
                            minimumFontScale={0.78}
                            style={{ fontVariant: ["tabular-nums"] }}
                            className="text-base font-black text-ink"
                          >
                            +{formatPHP(p.amount_minor)}
                          </Text>
                          <Text className="text-xs text-slate font-medium mt-0.5">
                            {formatReadableDate(p.payment_date)} •{" "}
                            {p.payment_method
                              ? p.payment_method.toUpperCase()
                              : "CASH"}
                          </Text>
                          {p.notes && (
                            <Text className="text-xs text-slate-500 mt-0.5 italic">
                              "{p.notes}"
                            </Text>
                          )}
                        </View>
                      </View>

                      <View className="px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 shrink-0">
                        <Text className="text-[10px] font-extrabold text-emerald-800">
                          {p.sync_status === "synced"
                            ? t("loanDetail.synced")
                            : t("common.saved")}
                        </Text>
                      </View>
                    </View>
                  ))}
                </View>
              )}
            </View>
          </ScrollView>

          {/* Sticky Bottom Action Bar */}
          <View className="px-4 pt-3 pb-3 bg-paper/95 border-t border-border/70">
            {!balance.isPaid ? (
              <Pressable
                className="min-h-[52px] rounded-2xl bg-forest-900 active:opacity-85 items-center justify-center flex-row gap-2"
                onPress={() => {
                  onClose();
                  onRecordPayment?.(loan);
                }}
              >
                <Ionicons name="cash-outline" size={20} color="#FFFFFF" />
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.78}
                  className="text-white font-extrabold text-sm tracking-wide"
                >
                  {t("loanDetail.recordPayment")}
                </Text>
              </Pressable>
            ) : (
              <View className="p-3.5 rounded-2xl bg-emerald-100 border border-emerald-300 flex-row items-center justify-center gap-2">
                <Frog mood="celebrate" size={28} />
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                  className="shrink text-emerald-900 font-extrabold text-xs"
                >
                  {t("loanDetail.loanFullyPaid")}
                </Text>
              </View>
            )}
          </View>

          {/* Delete Confirmation Modal */}
          <ConfirmModal
            visible={isDeleteConfirmOpen}
            title={t("loanDetail.deleteTitle")}
            message={t("loanDetail.deleteMessage", {
              amount: formatPHP(loan.principal_minor),
              name: borrower?.name || t("loanDetail.thisBorrower"),
            })}
            cancelText={t("common.cancel")}
            confirmText={t("loanDetail.deleteConfirm")}
            onCancel={() => setIsDeleteConfirmOpen(false)}
            onConfirm={() => {
              setIsDeleteConfirmOpen(false);
              onClose();
              onDeleteLoan?.(loan);
            }}
          />
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const detailStyles = StyleSheet.create({
  cardShadow: {
    shadowColor: Colors.light.primaryDark,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.08,
    shadowRadius: 10,
    elevation: 3,
  },
});
