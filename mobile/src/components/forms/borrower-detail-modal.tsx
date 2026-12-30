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
import { Borrower, Loan, Payment } from "@/types/database";
import { formatPHP } from "@/services/interest/calculateInterest";
import { calculateLoanBalance } from "@/services/balance/calculateBalance";
import { enforceImmersiveSystemBars } from "@/utils/system-bars";
import { formatBorrowerTag, formatReadableDate } from "@/utils/formatters";
import { useLanguage } from "@/i18n";
import { Colors } from "@/constants/theme";
import DashboardBg from "@/assets/images/DASHBOARD_BG.svg";

interface BorrowerDetailModalProps {
  visible: boolean;
  onClose: () => void;
  borrower: Borrower | null;
  loans: Loan[];
  payments: Payment[];
  onEditBorrower?: (borrower: Borrower) => void;
  onCreateLoan?: (borrower: Borrower) => void;
  onSelectLoan?: (loan: Loan) => void;
}

export function BorrowerDetailModal({
  visible,
  onClose,
  borrower,
  loans,
  payments,
  onEditBorrower,
  onCreateLoan,
  onSelectLoan,
}: BorrowerDetailModalProps) {
  const { t } = useLanguage();

  if (!borrower) return null;

  const borrowerLoans = loans
    .filter((l) => l.borrower_id === borrower.id && l.status !== "cancelled")
    .sort(
      (a, b) =>
        new Date(b.created_at || b.loan_date).getTime() -
        new Date(a.created_at || a.loan_date).getTime(),
    );

  const loanSummaries = borrowerLoans.map((loan) => {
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
    return { loan, balance, percentPaid };
  });

  const totalRemainingMinor = loanSummaries.reduce(
    (sum, s) => sum + s.balance.remainingBalanceMinor,
    0,
  );
  const totalOwedMinor = loanSummaries.reduce(
    (sum, s) => sum + s.balance.totalOwedMinor,
    0,
  );
  const totalPaidMinor = loanSummaries.reduce(
    (sum, s) => sum + s.balance.totalPaidMinor,
    0,
  );
  const activeCount = loanSummaries.filter((s) => !s.balance.isPaid).length;
  const overdueCount = loanSummaries.filter((s) => s.balance.isOverdue).length;
  const settledCount = loanSummaries.filter((s) => s.balance.isPaid).length;

  const tagMatch = borrower.notes?.match(/^\[(.*?)\]/);
  const tag = tagMatch ? tagMatch[1] : null;
  const cleanNotes = borrower.notes
    ? borrower.notes.replace(/^\[.*?\]\s*/, "").trim()
    : "";

  const handleCall = () => {
    if (borrower.phone) {
      Linking.openURL(`tel:${borrower.phone}`);
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle={Platform.OS === "ios" ? "pageSheet" : "fullScreen"}
      statusBarTranslucent
      navigationBarTranslucent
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
          {/* Header */}
          <View className="flex-row items-center justify-between gap-2 px-4 py-3">
            <Pressable
              onPress={onClose}
              hitSlop={10}
              className="w-10 h-10 rounded-full bg-white border border-border items-center justify-center active:opacity-75 shrink-0"
              accessibilityRole="button"
              accessibilityLabel={t("borrowerDetail.closeA11y")}
            >
              <Ionicons name="close" size={20} color="#173D35" />
            </Pressable>

            <Text
              numberOfLines={1}
              className="flex-1 text-center text-base font-extrabold text-forest-900"
            >
              {t("borrowerDetail.title")}
            </Text>

            {onEditBorrower ? (
              <Pressable
                onPress={() => onEditBorrower(borrower)}
                hitSlop={10}
                className="h-10 px-3.5 rounded-full bg-white border border-border flex-row items-center gap-1.5 active:opacity-75 shrink-0"
                accessibilityRole="button"
                accessibilityLabel={t("borrowerDetail.editA11y", {
                  name: borrower.name,
                })}
              >
                <Ionicons name="create-outline" size={16} color="#173D35" />
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.78}
                  className="text-xs font-extrabold text-forest-900"
                >
                  {t("common.edit")}
                </Text>
              </Pressable>
            ) : (
              <View className="w-10 shrink-0" />
            )}
          </View>

          <ScrollView
            className="flex-1"
            contentContainerStyle={{
              paddingHorizontal: 16,
              paddingBottom: 32,
              gap: 14,
            }}
            showsVerticalScrollIndicator={false}
          >
            {/* Identity Card */}
            <View
              style={[borrowerDetailStyles.cardShadow, { borderColor: "#95CCA7" }]}
              className="rounded-2xl bg-white border overflow-hidden"
            >
              <View className="px-4 pt-4 pb-3.5 bg-white">
                <View className="flex-row items-center gap-2 flex-wrap">
                  <Text className="text-xl font-black text-ink">
                    {borrower.name}
                  </Text>
                  {tag && (
                    <View className="px-2 py-0.5 rounded-md bg-mint/40 border border-border">
                      <Text className="text-[11px] font-bold text-forest-900">
                        {formatBorrowerTag(tag)}
                      </Text>
                    </View>
                  )}
                </View>
                <Text className="text-xs text-slate font-medium mt-1">
                  {t("borrowerDetail.addedDate", {
                    date: formatReadableDate(borrower.created_at),
                  })}
                </Text>
              </View>

              {/* Contact & Info Band */}
              <View
                className="px-4 py-3.5 border-t gap-2.5"
                style={{
                  backgroundColor: "#F1FAF4",
                  borderTopColor: "#D5ECDD",
                }}
              >
                <View className="flex-row items-center justify-between gap-2">
                  <View className="flex-row items-center gap-2.5 flex-1 min-w-0">
                    <Ionicons name="call-outline" size={16} color={Colors.light.primary} />
                    <Text
                      numberOfLines={1}
                      className="flex-1 text-sm font-semibold text-ink"
                    >
                      {borrower.phone || t("borrowerDetail.noPhone")}
                    </Text>
                  </View>
                  {borrower.phone ? (
                    <Pressable
                      onPress={handleCall}
                      className="min-h-[36px] px-3.5 py-1.5 rounded-full bg-forest-900 active:opacity-85 flex-row items-center gap-1.5 shrink-0"
                      accessibilityRole="button"
                      accessibilityLabel={t("borrowerDetail.callA11y", {
                        name: borrower.name,
                      })}
                    >
                      <Ionicons name="call" size={12} color="#FFFFFF" />
                      <Text
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.78}
                        className="text-xs font-extrabold text-white"
                      >
                        {t("borrowerDetail.call")}
                      </Text>
                    </Pressable>
                  ) : null}
                </View>

                {borrower.email ? (
                  <View
                    className="flex-row items-center gap-2.5 pt-2 border-t"
                    style={{ borderTopColor: "#D5ECDD" }}
                  >
                    <Ionicons name="mail-outline" size={16} color={Colors.light.primary} />
                    <Text className="text-sm font-medium text-ink flex-1">
                      {borrower.email}
                    </Text>
                  </View>
                ) : null}

                {borrower.address ? (
                  <View
                    className="flex-row items-start gap-2.5 pt-2 border-t"
                    style={{ borderTopColor: "#D5ECDD" }}
                  >
                    <Ionicons
                      name="location-outline"
                      size={16}
                      color={Colors.light.primary}
                      style={{ marginTop: 2 }}
                    />
                    <Text className="text-sm font-medium text-ink flex-1">
                      {borrower.address}
                    </Text>
                  </View>
                ) : null}

                {cleanNotes ? (
                  <View
                    className="flex-row items-start gap-2.5 pt-2 border-t"
                    style={{ borderTopColor: "#D5ECDD" }}
                  >
                    <Ionicons
                      name="document-text-outline"
                      size={16}
                      color={Colors.light.primary}
                      style={{ marginTop: 2 }}
                    />
                    <Text
                      className="text-xs font-medium flex-1 leading-5"
                      style={{ color: "#4A6157" }}
                    >
                      {cleanNotes}
                    </Text>
                  </View>
                ) : null}
              </View>
            </View>

            {/* Aggregate Financial Summary */}
            <View className="rounded-3xl p-5 bg-forest-900 shadow-xs gap-3.5">
              <View className="gap-1">
                <View className="flex-row items-center justify-between gap-2">
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.75}
                    className="flex-1 min-w-0 text-mint/80 text-xs font-semibold uppercase tracking-wider"
                  >
                    {t("borrowerDetail.remainingBalance")}
                  </Text>
                  <View className="px-2.5 py-0.5 rounded-full bg-white/10 border border-white/15 shrink-0">
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.78}
                      style={{ fontVariant: ["tabular-nums"] }}
                      className="text-[11px] font-bold text-mint"
                    >
                      {t("borrowerDetail.statusCounts", {
                        active: activeCount,
                        paid: settledCount,
                      })}
                    </Text>
                  </View>
                </View>
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.72}
                  style={{ fontVariant: ["tabular-nums"] }}
                  className="text-emerald-400 text-2xl font-black mt-0.5"
                >
                  {formatPHP(totalRemainingMinor)}
                </Text>
              </View>

              <View className="flex-row items-center pt-3 border-t border-white/15">
                <View className="flex-1 min-w-0">
                  <Text
                    numberOfLines={1}
                    className="text-mint/80 text-[11px] font-semibold"
                  >
                    {t("borrowerDetail.totalBorrowed")}
                  </Text>
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.75}
                    style={{ fontVariant: ["tabular-nums"] }}
                    className="text-white text-base font-extrabold mt-0.5"
                  >
                    {formatPHP(totalOwedMinor)}
                  </Text>
                </View>
                <View className="w-px h-8 bg-white/15 mx-3" />
                <View className="flex-1 min-w-0">
                  <Text
                    numberOfLines={1}
                    className="text-mint/80 text-[11px] font-semibold"
                  >
                    {t("borrowerDetail.totalPaid")}
                  </Text>
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.75}
                    style={{ fontVariant: ["tabular-nums"] }}
                    className="text-white text-base font-extrabold mt-0.5"
                  >
                    {formatPHP(totalPaidMinor)}
                  </Text>
                </View>
              </View>

              {overdueCount > 0 && (
                <View className="px-3 py-2 rounded-xl bg-red-500/20 border border-red-400/30 flex-row items-center gap-2">
                  <Ionicons name="alert-circle" size={15} color="#FCA5A5" />
                  <Text className="flex-1 text-xs font-bold text-red-100">
                    {t(
                      overdueCount === 1
                        ? "borrowerDetail.overdueOne"
                        : "borrowerDetail.overdueMany",
                      { count: overdueCount },
                    )}
                  </Text>
                </View>
              )}
            </View>

            {/* Loan History */}
            <View className="gap-2.5">
              <View className="flex-row items-center justify-between px-1">
                <Text className="text-sm font-extrabold text-forest-900">
                  {t("borrowerDetail.loanHistoryTitle", {
                    count: loanSummaries.length,
                  })}
                </Text>
              </View>

              {loanSummaries.length === 0 ? (
                <View
                  style={[borrowerDetailStyles.cardShadow, { borderColor: "#95CCA7" }]}
                  className="rounded-2xl p-6 bg-white border items-center gap-2"
                >
                  <Ionicons name="wallet-outline" size={28} color="#66716D" />
                  <Text className="text-sm font-bold text-forest-900">
                    {t("borrowerDetail.emptyLoansTitle")}
                  </Text>
                  <Text className="text-xs text-slate text-center">
                    {t("borrowerDetail.emptyLoansBody", {
                      name: borrower.name,
                    })}
                  </Text>
                </View>
              ) : (
                loanSummaries.map(({ loan, balance, percentPaid }) => (
                  <Pressable
                    key={loan.id}
                    onPress={() => onSelectLoan?.(loan)}
                    style={[
                      borrowerDetailStyles.cardShadow,
                      {
                        borderColor: balance.isPaid
                          ? "#B8DFC5"
                          : balance.isOverdue
                            ? "#E5A8A8"
                            : "#95CCA7",
                      },
                    ]}
                    className={`rounded-2xl p-4 border gap-2.5 active:opacity-90 ${
                      balance.isPaid ? "bg-[#F3FAF6]" : "bg-white"
                    }`}
                  >
                    <View className="flex-row items-center justify-between gap-2">
                      <Text
                        numberOfLines={1}
                        className="flex-1 min-w-0 text-xs font-semibold text-slate"
                      >
                        {t("borrowerDetail.lentDate", {
                          date: formatReadableDate(loan.loan_date),
                        })}
                      </Text>
                      <View
                        className={`px-2.5 py-0.5 rounded-full shrink-0 ${
                          balance.isPaid
                            ? "bg-emerald-100"
                            : balance.isOverdue
                              ? "bg-red-100"
                              : "bg-mint/50"
                        }`}
                      >
                        <Text
                          numberOfLines={1}
                          className={`text-[10px] font-black uppercase tracking-wide ${
                            balance.isPaid
                              ? "text-emerald-900"
                              : balance.isOverdue
                                ? "text-red-900"
                                : "text-forest-900"
                          }`}
                        >
                          {balance.isPaid
                            ? t("borrowerDetail.statusSettled")
                            : balance.isOverdue
                              ? t("borrowerDetail.statusOverdue")
                              : t("borrowerDetail.statusActive")}
                        </Text>
                      </View>
                    </View>

                    <View className="flex-row items-baseline justify-between gap-2">
                      <Text
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.75}
                        style={{ fontVariant: ["tabular-nums"] }}
                        className={`flex-1 min-w-0 text-lg font-black ${
                          balance.isPaid
                            ? "text-emerald-700"
                            : balance.isOverdue
                              ? "text-danger"
                              : "text-forest-900"
                        }`}
                      >
                        {formatPHP(
                          balance.isPaid
                            ? balance.totalOwedMinor
                            : balance.remainingBalanceMinor,
                        )}
                      </Text>
                      <Text
                        style={{ fontVariant: ["tabular-nums"] }}
                        className="text-xs font-bold text-slate shrink-0"
                      >
                        {t("borrowerDetail.percentRepaid", {
                          percent: percentPaid,
                        })}
                      </Text>
                    </View>

                    <View className="h-1.5 rounded-full bg-slate-200 overflow-hidden">
                      <View
                        className={`h-full rounded-full ${
                          balance.isPaid
                            ? "bg-emerald-600"
                            : balance.isOverdue
                              ? "bg-amber-500"
                              : "bg-bai"
                        }`}
                        style={{ width: `${percentPaid}%` }}
                      />
                    </View>
                  </Pressable>
                ))
              )}
            </View>
          </ScrollView>

          {/* Bottom CTA */}
          {onCreateLoan && (
            <View className="px-4 pt-2 pb-3">
              <Pressable
                onPress={() => onCreateLoan(borrower)}
                className="min-h-[52px] py-3.5 rounded-2xl bg-forest-900 flex-row items-center justify-center gap-2 active:opacity-85"
                accessibilityRole="button"
                accessibilityLabel={t("borrowerDetail.newLoanA11y", {
                  name: borrower.name,
                })}
              >
                <Ionicons name="add-circle-outline" size={18} color="#FFFFFF" />
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.78}
                  className="text-white text-sm font-extrabold tracking-wide"
                >
                  {t("borrowerDetail.newLoan")}
                </Text>
              </Pressable>
            </View>
          )}
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const borrowerDetailStyles = StyleSheet.create({
  cardShadow: {
    shadowColor: Colors.light.primaryDark,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.08,
    shadowRadius: 10,
    elevation: 3,
  },
});
