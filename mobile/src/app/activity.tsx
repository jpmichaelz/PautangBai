import { useState, useEffect, useCallback } from "react";
import {
  View,
  Text,
  FlatList,
  ScrollView,
  Pressable,
  Modal,
  RefreshControl,
  StyleSheet,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useSQLiteContext } from "expo-sqlite";
import { Ionicons } from "@expo/vector-icons";
import { borrowerHelper } from "@/db-helpers/borrowers";
import { loanHelper } from "@/db-helpers/loans";
import { paymentHelper } from "@/db-helpers/payments";
import { Borrower, Loan, Payment } from "@/types/database";
import { formatPHP } from "@/services/interest/calculateInterest";
import {
  formatReadableDate,
  formatInterestBadge,
} from "@/utils/formatters";
import { Colors } from "@/constants/theme";
import { Frog } from "@/components/frog";
import { LoanDetailModal, PaymentFormModal } from "@/components/forms";
import { useLanguage } from "@/i18n";
import { enforceImmersiveSystemBars } from "@/utils/system-bars";
import { useFocusEffect, useRouter, useNavigation } from "expo-router";
import DashboardBg from "@/assets/images/DASHBOARD_BG.svg";
import PautangBaiLogo from "@/assets/images/PAUTANGBAI_LOGO.svg";

type ActivityFilter = "all" | "payment" | "loan";

interface ActivityItem {
  id: string;
  type: "loan" | "payment";
  date: string;
  borrowerName: string | null;
  borrower?: Borrower;
  amountMinor: number;
  rawPayment?: Payment;
  rawLoan?: Loan;
}

export default function ActivityScreen() {
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<any>();
  const router = useRouter();
  const db = useSQLiteContext();
  const [activities, setActivities] = useState<ActivityItem[]>([]);
  const [allPayments, setAllPayments] = useState<Payment[]>([]);
  const [filterType, setFilterType] = useState<ActivityFilter>("all");
  const [selectedActivity, setSelectedActivity] = useState<ActivityItem | null>(
    null,
  );
  const [refreshing, setRefreshing] = useState(false);

  // Full Loan Detail & Payment Modals
  const [selectedLoanForDetail, setSelectedLoanForDetail] =
    useState<Loan | null>(null);
  const [selectedBorrowerForDetail, setSelectedBorrowerForDetail] =
    useState<Borrower | null>(null);
  const [isDetailModalVisible, setIsDetailModalVisible] = useState(false);
  const [selectedLoanForPay, setSelectedLoanForPay] = useState<Loan | null>(
    null,
  );
  const [isPayModalVisible, setIsPayModalVisible] = useState(false);

  const loadActivities = useCallback(async () => {
    try {
      const [borrowers, loans, payments] = await Promise.all([
        borrowerHelper.getAll(db),
        loanHelper.getAll(db),
        paymentHelper.getAll(db),
      ]);

      setAllPayments(payments);

      const borrowerMap = new Map<string, Borrower>();
      borrowers.forEach((b) => borrowerMap.set(b.id, b));

      const loanMap = new Map<string, Loan>();
      loans.forEach((l) => loanMap.set(l.id, l));

      const items: ActivityItem[] = [];

      loans.forEach((l) => {
        const borrower = borrowerMap.get(l.borrower_id);

        items.push({
          id: "act_l_" + l.id,
          type: "loan",
          date: l.loan_date,
          borrowerName: borrower?.name || null,
          borrower,
          amountMinor: l.principal_minor,
          rawLoan: l,
        });
      });

      payments.forEach((p) => {
        const loan = loanMap.get(p.loan_id);
        const borrower = loan ? borrowerMap.get(loan.borrower_id) : undefined;

        items.push({
          id: "act_p_" + p.id,
          type: "payment",
          date: p.payment_date,
          borrowerName: borrower?.name || null,
          borrower,
          amountMinor: p.amount_minor,
          rawPayment: p,
          rawLoan: loan,
        });
      });

      items.sort((a, b) => b.date.localeCompare(a.date));
      setActivities(items);
    } catch (err) {
      console.error("Failed to load activity:", err);
    }
  }, [db]);

  useEffect(() => {
    loadActivities();
  }, [loadActivities]);

  useFocusEffect(
    useCallback(() => {
      loadActivities();
      return () => {
        setSelectedActivity(null);
        setIsDetailModalVisible(false);
        setIsPayModalVisible(false);
      };
    }, [loadActivities]),
  );

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    await loadActivities();
    setRefreshing(false);
  }, [loadActivities]);

  const handleDeleteLoan = async (loan: Loan) => {
    try {
      await loanHelper.softDelete(db, loan.id);
      await loadActivities();
    } catch (err) {
      console.error("Failed to delete loan:", err);
    }
  };

  const getDisplayBorrowerName = (item: ActivityItem) =>
    item.borrowerName || t("common.unknownBorrower");

  const getDisplaySubtitle = (item: ActivityItem) => {
    if (item.type === "loan") {
      return item.rawLoan
        ? t("activity.newLoanSubtitle", {
            fee: formatInterestBadge(item.rawLoan),
          })
        : t("activity.loanReleased");
    }
    return item.rawPayment?.payment_method
      ? t("activity.paymentReceivedMethod", {
          method: item.rawPayment.payment_method,
        })
      : t("activity.paymentReceived");
  };

  const renderAllocationDetails = (payment?: Payment) => {
    if (!payment?.allocation_json) return null;
    try {
      const parsed = JSON.parse(payment.allocation_json);
      return (
        <View className="pt-3 border-t border-slate-200/80 flex-row">
          <View className="flex-1 min-w-0">
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}
              className="text-[10px] font-bold text-slate uppercase tracking-wider"
            >
              {t("activity.appliedToPrincipal")}
            </Text>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.78}
              style={{ fontVariant: ["tabular-nums"] }}
              className="text-sm font-extrabold text-ink mt-0.5"
            >
              {formatPHP(parsed.appliedToPrincipalMinor || 0)}
            </Text>
          </View>
          <View className="w-px bg-slate-200 mx-3" />
          <View className="flex-1 min-w-0 items-end">
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}
              className="text-[10px] font-bold text-slate uppercase tracking-wider"
            >
              {t("activity.appliedToInterest")}
            </Text>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.78}
              style={{ fontVariant: ["tabular-nums"] }}
              className="text-sm font-extrabold text-amber-700 mt-0.5"
            >
              {formatPHP(parsed.appliedToInterestMinor || 0)}
            </Text>
          </View>
        </View>
      );
    } catch {
      return null;
    }
  };

  const paymentsCount = activities.filter((a) => a.type === "payment").length;
  const loansCount = activities.filter((a) => a.type === "loan").length;
  const totalCollectedMinor = activities
    .filter((a) => a.type === "payment")
    .reduce((sum, a) => sum + a.amountMinor, 0);

  const filteredActivities = activities.filter((a) =>
    filterType === "all" ? true : a.type === filterType,
  );

  return (
    <View className="flex-1 bg-paper">
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        <DashboardBg
          width="100%"
          height="100%"
          preserveAspectRatio="xMidYMid slice"
        />
      </View>
      <SafeAreaView className="flex-1" edges={["top"]}>
        {/* Top Header */}
        <View className="flex-row justify-between items-center px-4 pt-3 pb-2">
          <View className="justify-center">
            <PautangBaiLogo width={135} height={42} />
          </View>

          <View className="flex-row items-center gap-2">
            <Pressable
              onPress={() => {
                try {
                  navigation.navigate("settings");
                } catch {
                  router.navigate("/settings");
                }
              }}
              hitSlop={{ top: 14, bottom: 14, left: 14, right: 14 }}
              className="w-10 h-10 rounded-full bg-white border border-border items-center justify-center active:opacity-75 shadow-xs"
              accessibilityRole="button"
              accessibilityLabel={t("common.settings")}
            >
              <Ionicons name="settings-outline" size={19} color="#173D35" />
            </Pressable>

            <View className="flex-row items-center px-2.5 py-1 rounded-full bg-emerald-100 gap-1.5 shrink max-w-[44%]">
              <Ionicons name="receipt-outline" size={14} color="#065F46" />
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.8}
                className="shrink text-xs font-bold text-emerald-800"
              >
                {t(
                  activities.length === 1
                    ? "activity.recordOne"
                    : "activity.recordMany",
                  { count: activities.length },
                )}
              </Text>
            </View>
          </View>
        </View>

        <FlatList
          data={filteredActivities}
          keyExtractor={(item) => item.id}
          ListHeaderComponent={
            <View className="mb-2 gap-3.5">
              {/* Page Container Banner */}
              <View className="rounded-3xl p-5 bg-forest-900 shadow-xs">
                <View className="flex-row items-center justify-between mb-3.5">
                  <View className="flex-1">
                    <Text className="text-white text-2xl font-black tracking-tight">
                      {t("activity.title")}
                    </Text>
                    <Text className="text-mint/80 text-xs font-medium mt-1">
                      {t("activity.subtitle")}
                    </Text>
                  </View>
                  <Frog mood="payment" size={56} />
                </View>

                <View className="flex-row items-center pt-3.5 border-t border-white/15">
                  <View className="flex-1 min-w-0">
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.75}
                      className="text-mint/80 text-xs font-semibold"
                    >
                      {t("activity.totalCollected")}
                    </Text>
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.72}
                      style={{ fontVariant: ["tabular-nums"] }}
                      className="text-emerald-400 text-xl font-black mt-0.5"
                    >
                      {formatPHP(totalCollectedMinor)}
                    </Text>
                  </View>
                  <View className="w-px h-8 bg-white/15 mx-2.5" />
                  <View className="shrink-0">
                    <Text className="text-mint/80 text-xs font-semibold">
                      {t("activity.payments")}
                    </Text>
                    <Text
                      style={{ fontVariant: ["tabular-nums"] }}
                      className="text-white text-lg font-bold mt-0.5"
                    >
                      {paymentsCount}
                    </Text>
                  </View>
                  <View className="w-px h-8 bg-white/15 mx-2.5" />
                  <View className="shrink-0">
                    <Text className="text-mint/80 text-xs font-semibold">
                      {t("activity.loans")}
                    </Text>
                    <Text
                      style={{ fontVariant: ["tabular-nums"] }}
                      className="text-white text-lg font-bold mt-0.5"
                    >
                      {loansCount}
                    </Text>
                  </View>
                </View>
              </View>

              {/* Filter Chips */}
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 8 }}
              >
                {(
                  [
                    {
                      key: "all",
                      label: t("activity.filterAll", {
                        count: activities.length,
                      }),
                    },
                    {
                      key: "payment",
                      label: t("activity.filterPayments", {
                        count: paymentsCount,
                      }),
                    },
                    {
                      key: "loan",
                      label: t("activity.filterLoans", { count: loansCount }),
                    },
                  ] as const
                ).map((chip) => {
                  const isSelected = filterType === chip.key;
                  return (
                    <Pressable
                      key={chip.key}
                      onPress={() => setFilterType(chip.key)}
                      style={{
                        minHeight: 40,
                        paddingVertical: 9,
                        paddingHorizontal: 14,
                        borderRadius: 12,
                        borderWidth: 1,
                        justifyContent: "center",
                        backgroundColor: isSelected
                          ? Colors.light.primaryDark
                          : Colors.light.card,
                        borderColor: isSelected
                          ? Colors.light.primaryDark
                          : "#95CCA7",
                      }}
                    >
                      <Text
                        numberOfLines={1}
                        style={{
                          fontSize: 12,
                          fontWeight: "800",
                          color: isSelected
                            ? Colors.light.card
                            : Colors.light.primaryDark,
                        }}
                      >
                        {chip.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>
          }
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              tintColor="#287A63"
              colors={["#287A63"]}
              enabled={
                !selectedActivity && !isDetailModalVisible && !isPayModalVisible
              }
            />
          }
          contentContainerStyle={{
            paddingHorizontal: 16,
            paddingTop: 4,
            paddingBottom: Math.max(insets.bottom, 12) + 108,
            gap: 10,
          }}
          ListEmptyComponent={
            <View className="items-center justify-center py-16 px-4">
              <View className="mb-2">
                <Frog mood="empty" size={120} />
              </View>
              <Text className="text-base font-bold text-forest-900 mb-1">
                {t("activity.emptyTitle")}
              </Text>
              <Text className="text-xs text-slate text-center leading-5 max-w-[260px]">
                {t("activity.emptyBody")}
              </Text>
            </View>
          }
          renderItem={({ item }) => {
            const isLoan = item.type === "loan";

            return (
              <Pressable
                onPress={() => setSelectedActivity(item)}
                style={[activityStyles.cardShadow, { borderColor: "#95CCA7" }]}
                className="flex-row items-center p-4 rounded-2xl bg-white border gap-3.5 active:opacity-95"
              >
                <View
                  className={`w-11 h-11 rounded-full items-center justify-center border shrink-0 ${
                    isLoan
                      ? "bg-amber-50 border-amber-200"
                      : "bg-emerald-50 border-emerald-200"
                  }`}
                >
                  <Ionicons
                    name={isLoan ? "arrow-up-outline" : "arrow-down-outline"}
                    size={20}
                    color={isLoan ? "#D97706" : "#16A34A"}
                  />
                </View>

                <View className="flex-1 min-w-0 overflow-hidden">
                  <Text
                    numberOfLines={1}
                    className="text-base font-extrabold text-ink"
                  >
                    {getDisplayBorrowerName(item)}
                  </Text>
                  <Text
                    numberOfLines={1}
                    className="text-xs text-slate font-medium mt-0.5"
                  >
                    {getDisplaySubtitle(item)}
                  </Text>
                  <Text className="text-[11px] text-slate/80 font-medium mt-0.5">
                    {formatReadableDate(item.date)}
                  </Text>
                </View>

                <View className="items-end shrink-0 max-w-[44%]">
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.78}
                    style={{ fontVariant: ["tabular-nums"] }}
                    className={`text-base font-black ${
                      isLoan ? "text-ink" : "text-emerald-700"
                    }`}
                  >
                    {isLoan ? "-" : "+"}
                    {formatPHP(item.amountMinor)}
                  </Text>
                  <View className="flex-row items-center gap-0.5 mt-1">
                    <Text className="text-[11px] font-bold text-slate">
                      {t("activity.receipt")}
                    </Text>
                    <Ionicons
                      name="chevron-forward"
                      size={12}
                      color="#66716D"
                    />
                  </View>
                </View>
              </Pressable>
            );
          }}
        />

        {/* Transaction Receipt Bottom Sheet Modal */}
        <Modal
          visible={!!selectedActivity}
          transparent
          statusBarTranslucent
          onShow={enforceImmersiveSystemBars}
          animationType="fade"
          onRequestClose={() => setSelectedActivity(null)}
        >
          <Pressable
            className="flex-1 bg-black/45 justify-end"
            onPress={() => setSelectedActivity(null)}
          >
            <Pressable
              style={{ paddingBottom: Math.max(insets.bottom, 20) + 12 }}
              className="bg-white rounded-t-3xl pt-3 px-5 border-t border-border relative overflow-hidden"
              onPress={() => {}}
            >
              {/* Drag Handle */}
              <View className="w-10 h-1 rounded-full bg-slate-200 self-center mb-4" />

              {selectedActivity && (
                <View className="gap-4">
                  {/* Zone 1: Borrower Identity + Inline Status Pill */}
                  <View className="flex-row items-start justify-between gap-3">
                    <View className="flex-1 min-w-0">
                      <Text
                        numberOfLines={1}
                        className="text-lg font-extrabold text-ink"
                      >
                        {getDisplayBorrowerName(selectedActivity)}
                      </Text>
                      <Text className="text-xs text-slate font-medium mt-0.5">
                        {formatReadableDate(selectedActivity.date)}
                        {selectedActivity.rawPayment?.payment_method
                          ? ` · ${t("activity.viaMethod", {
                              method:
                                selectedActivity.rawPayment.payment_method,
                            })}`
                          : ""}
                      </Text>
                    </View>

                    {selectedActivity.type === "payment" ? (
                      <View
                        className="px-2.5 py-1 rounded-full flex-row items-center gap-1.5 shrink-0"
                        style={{ backgroundColor: "#DCFCE7" }}
                      >
                        <Ionicons
                          name="checkmark-circle"
                          size={13}
                          color={Colors.light.success}
                        />
                        <Text
                          className="text-[11px] font-extrabold"
                          style={{ color: "#14532D" }}
                        >
                          {t("activity.payment")}
                        </Text>
                      </View>
                    ) : (
                      <View
                        className="px-2.5 py-1 rounded-full flex-row items-center gap-1.5 shrink-0"
                        style={{ backgroundColor: "#FEF3C7" }}
                      >
                        <Ionicons
                          name="arrow-up-circle"
                          size={13}
                          color={Colors.light.warning}
                        />
                        <Text
                          className="text-[11px] font-extrabold"
                          style={{ color: "#78350F" }}
                        >
                          {t("activity.loanReleased")}
                        </Text>
                      </View>
                    )}
                  </View>

                  {/* Zone 2: Financial Receipt Band */}
                  <View
                    className="rounded-2xl p-4 border gap-3"
                    style={{
                      backgroundColor: "#F1FAF4",
                      borderColor: "#D5ECDD",
                    }}
                  >
                    <View className="gap-1.5">
                      <View className="flex-row items-center justify-between gap-2">
                        <Text
                          numberOfLines={1}
                          adjustsFontSizeToFit
                          minimumFontScale={0.82}
                          className="flex-1 min-w-0 text-[11px] font-bold uppercase tracking-wider"
                          style={{ color: "#4A6157" }}
                        >
                          {selectedActivity.type === "payment"
                            ? t("activity.amountReceived")
                            : t("activity.principalReleased")}
                        </Text>

                        {/* Sync or Interest Badge */}
                        {selectedActivity.type === "payment" ? (
                          <View className="px-2.5 py-1 rounded-full bg-white border border-border flex-row items-center gap-1 shrink max-w-[52%]">
                            <Ionicons
                              name={
                                selectedActivity.rawPayment?.sync_status ===
                                "synced"
                                  ? "cloud-done-outline"
                                  : "phone-portrait-outline"
                              }
                              size={12}
                              color={Colors.light.primaryDark}
                            />
                            <Text
                              numberOfLines={1}
                              className="shrink text-[10px] font-extrabold text-forest-900"
                            >
                              {selectedActivity.rawPayment?.sync_status ===
                              "synced"
                                ? t("activity.synced")
                                : t("activity.savedOnDevice")}
                            </Text>
                          </View>
                        ) : selectedActivity.rawLoan ? (
                          <View className="px-2.5 py-1 rounded-full bg-white border border-border shrink max-w-[52%]">
                            <Text
                              numberOfLines={1}
                              className="text-[10px] font-extrabold text-forest-900"
                            >
                              {formatInterestBadge(selectedActivity.rawLoan)}
                            </Text>
                          </View>
                        ) : null}
                      </View>

                      <Text
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.72}
                        style={{ fontVariant: ["tabular-nums"] }}
                        className={`text-3xl font-black tracking-tight ${
                          selectedActivity.type === "payment"
                            ? "text-emerald-700"
                            : "text-forest-900"
                        }`}
                      >
                        {selectedActivity.type === "payment" ? "+" : "-"}
                        {formatPHP(selectedActivity.amountMinor)}
                      </Text>
                    </View>

                    {/* Payment Allocation Breakdown OR Loan Due Date Breakdown */}
                    {selectedActivity.type === "payment" ? (
                      renderAllocationDetails(selectedActivity.rawPayment)
                    ) : selectedActivity.rawLoan ? (
                      <View
                        className="pt-3 border-t flex-row"
                        style={{ borderTopColor: "#D5ECDD" }}
                      >
                        <View className="flex-1 min-w-0">
                          <Text
                            numberOfLines={1}
                            className="text-[10px] font-bold uppercase tracking-wider"
                            style={{ color: "#4A6157" }}
                          >
                            {t("activity.interestFee")}
                          </Text>
                          <Text
                            numberOfLines={1}
                            adjustsFontSizeToFit
                            minimumFontScale={0.78}
                            style={{ fontVariant: ["tabular-nums"] }}
                            className="text-sm font-extrabold text-amber-700 mt-0.5"
                          >
                            {formatPHP(
                              selectedActivity.rawLoan.fixed_charge_minor || 0,
                            )}
                          </Text>
                        </View>
                        <View
                          className="w-px mx-3"
                          style={{ backgroundColor: "#D5ECDD" }}
                        />
                        <View className="flex-1 min-w-0 items-end">
                          <Text
                            numberOfLines={1}
                            className="text-[10px] font-bold uppercase tracking-wider"
                            style={{ color: "#4A6157" }}
                          >
                            {t("activity.dueDate")}
                          </Text>
                          <Text
                            numberOfLines={1}
                            adjustsFontSizeToFit
                            minimumFontScale={0.8}
                            className="text-sm font-extrabold text-ink mt-0.5"
                          >
                            {formatReadableDate(
                              selectedActivity.rawLoan.due_date,
                            )}
                          </Text>
                        </View>
                      </View>
                    ) : null}
                  </View>

                  {/* Notes if present */}
                  {(selectedActivity.rawPayment?.notes ||
                    selectedActivity.rawLoan?.notes) && (
                    <View className="p-3 rounded-2xl bg-mint/20 border border-border/80 flex-row items-start gap-2">
                      <Ionicons
                        name="document-text-outline"
                        size={15}
                        color={Colors.light.primaryDark}
                        style={{ marginTop: 1 }}
                      />
                      <Text className="flex-1 text-xs text-forest-900 font-medium leading-4">
                        {selectedActivity.rawPayment?.notes ||
                          selectedActivity.rawLoan?.notes}
                      </Text>
                    </View>
                  )}

                  {/* Footer Actions (48px targets) */}
                  <View className="flex-row items-center gap-2.5 pt-1">
                    <Pressable
                      onPress={() => setSelectedActivity(null)}
                      style={{ borderColor: "#95CCA7" }}
                      className="flex-1 min-h-[48px] py-3 rounded-xl border bg-white items-center justify-center active:bg-slate-50"
                    >
                      <Text className="text-sm font-extrabold text-forest-900">
                        {t("common.close")}
                      </Text>
                    </Pressable>

                    {selectedActivity.rawLoan && (
                      <Pressable
                        onPress={() => {
                          const loan = selectedActivity.rawLoan!;
                          const borrower = selectedActivity.borrower || null;
                          setSelectedActivity(null);
                          setSelectedLoanForDetail(loan);
                          setSelectedBorrowerForDetail(borrower);
                          setIsDetailModalVisible(true);
                        }}
                        className="flex-1 min-h-[48px] py-3 px-3 rounded-xl bg-forest-900 flex-row items-center justify-center gap-1.5 active:opacity-85"
                      >
                        <Text
                          numberOfLines={1}
                          adjustsFontSizeToFit
                          minimumFontScale={0.75}
                          className="shrink text-sm font-extrabold text-white"
                        >
                          {t("activity.viewFullLoan")}
                        </Text>
                        <Ionicons
                          name="arrow-forward"
                          size={16}
                          color={Colors.light.card}
                        />
                      </Pressable>
                    )}
                  </View>
                </View>
              )}
            </Pressable>
          </Pressable>
        </Modal>

        {/* Full Loan Detail Modal */}
        <LoanDetailModal
          visible={isDetailModalVisible}
          onClose={() => {
            setIsDetailModalVisible(false);
            loadActivities();
          }}
          loan={selectedLoanForDetail}
          borrower={selectedBorrowerForDetail}
          payments={allPayments}
          onRecordPayment={(loan) => {
            setSelectedLoanForPay(loan);
            setIsPayModalVisible(true);
          }}
          onDeleteLoan={handleDeleteLoan}
        />

        {/* Record Payment Modal */}
        <PaymentFormModal
          visible={isPayModalVisible}
          loan={selectedLoanForPay}
          borrowerName={selectedBorrowerForDetail?.name}
          allPayments={allPayments}
          onClose={() => {
            setIsPayModalVisible(false);
            loadActivities();
          }}
          onSuccess={() => loadActivities()}
        />
      </SafeAreaView>
    </View>
  );
}

const activityStyles = StyleSheet.create({
  cardShadow: {
    shadowColor: Colors.light.primaryDark,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.08,
    shadowRadius: 10,
    elevation: 3,
  },
});
