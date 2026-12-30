import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  View,
  Text,
  ScrollView,
  Pressable,
  RefreshControl,
  Modal,
  StyleSheet,
  Platform,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle, Path } from "react-native-svg";
import { useSQLiteContext } from "expo-sqlite";
import { Ionicons } from "@expo/vector-icons";
import { borrowerHelper } from "@/db-helpers/borrowers";
import { loanHelper } from "@/db-helpers/loans";
import { paymentHelper } from "@/db-helpers/payments";
import {
  useLocalSearchParams,
  useRouter,
  useFocusEffect,
  useNavigation,
} from "expo-router";
import { Borrower, Loan, Payment } from "@/types/database";
import { formatPHP } from "@/services/interest/calculateInterest";
import { calculateLoanBalance } from "@/services/balance/calculateBalance";
import {
  getLocalDateString,
  getDueDateBucket,
  diffCalendarDays,
  parseLocalDate,
} from "@/services/date/dateUtils";
import { useLanguage } from "@/i18n";
import { Frog } from "@/components/frog";
import { RollingNumber } from "@/components/rolling-number";
import { useIsOnline } from "@/hooks/use-network-state";
import { enforceImmersiveSystemBars } from "@/utils/system-bars";
import {
  LoanFormModal,
  PaymentFormModal,
  BorrowerFormModal,
  LoanDetailModal,
} from "@/components/forms";
import { Colors } from "@/constants/theme";
import DashboardBg from "@/assets/images/DASHBOARD_BG.svg";
import PautangBaiLogo from "@/assets/images/PAUTANGBAI_LOGO.svg";
import { formatShortDate, formatOverdueDays } from "@/utils/formatters";

type ScheduleFilter = "all" | "due_today" | "due_this_week" | "overdue";

function formatOverdueDaysEn(dueDateStr: string | null, todayStr: string): string {
  if (!dueDateStr) return "Overdue";
  if (
    isNaN(parseLocalDate(dueDateStr).getTime()) ||
    isNaN(parseLocalDate(todayStr).getTime())
  ) {
    return "Overdue";
  }
  const diffDays = diffCalendarDays(dueDateStr, todayStr);
  return diffDays > 0 ? `${diffDays}d overdue` : "Overdue";
}

export default function HomeScreen() {
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();
  const isOnline = useIsOnline();
  const navigation = useNavigation<any>();
  const router = useRouter();
  const db = useSQLiteContext();
  const params = useLocalSearchParams<{ action?: string; t?: string }>();

  const [borrowers, setBorrowers] = useState<Borrower[]>([]);
  const [loans, setLoans] = useState<Loan[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Modal states
  const [isLoanModalVisible, setIsLoanModalVisible] = useState(false);
  const [selectedBorrowerForLoan, setSelectedBorrowerForLoan] =
    useState<Borrower | null>(null);
  const [isPayModalVisible, setIsPayModalVisible] = useState(false);
  const [isBorrowerModalVisible, setIsBorrowerModalVisible] = useState(false);
  const [editingBorrower, setEditingBorrower] = useState<Borrower | null>(null);
  const [isNotifModalVisible, setIsNotifModalVisible] = useState(false);
  const [selectedLoanForPay, setSelectedLoanForPay] = useState<Loan | null>(
    null,
  );

  // Detail Modal
  const [isDetailModalVisible, setIsDetailModalVisible] = useState(false);
  const [selectedLoanForDetail, setSelectedLoanForDetail] =
    useState<Loan | null>(null);

  // Collection Schedule filter
  const [scheduleFilter, setScheduleFilter] = useState<ScheduleFilter>("all");

  const lastHandledActionRef = useRef<string | null>(null);

  useEffect(() => {
    if (params.action !== "new_loan") return;
    const actionKey = `${params.action}:${params.t ?? ""}`;
    if (lastHandledActionRef.current === actionKey) return;
    lastHandledActionRef.current = actionKey;
    setIsLoanModalVisible(true);
    navigation?.setParams?.({ action: undefined, t: undefined });
  }, [navigation, params.action, params.t]);

  const loadAllData = useCallback(async () => {
    try {
      const [bList, lList, pList] = await Promise.all([
        borrowerHelper.getAll(db),
        loanHelper.getAll(db),
        paymentHelper.getAll(db),
      ]);
      setBorrowers(bList);
      setLoans(lList);
      setPayments(pList);
    } catch (err) {
      console.error("Failed to load dashboard data:", err);
    } finally {
      setIsLoading(false);
    }
  }, [db]);

  useEffect(() => {
    loadAllData();
  }, [loadAllData]);

  useFocusEffect(
    useCallback(() => {
      loadAllData();
      return () => {
        setIsNotifModalVisible(false);
        setIsDetailModalVisible(false);
        setIsPayModalVisible(false);
        setIsLoanModalVisible(false);
        setIsBorrowerModalVisible(false);
      };
    }, [loadAllData]),
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await loadAllData();
    setRefreshing(false);
  }, [loadAllData]);

  const borrowerMap = useMemo(
    () => new Map(borrowers.map((b) => [b.id, b])),
    [borrowers],
  );

  const loanMap = useMemo(() => new Map(loans.map((l) => [l.id, l])), [loans]);

  const paymentsByLoanId = useMemo(() => {
    const map = new Map<string, Payment[]>();
    for (const p of payments) {
      if (p.deleted_at) continue;
      const list = map.get(p.loan_id);
      if (list) {
        list.push(p);
      } else {
        map.set(p.loan_id, [p]);
      }
    }
    return map;
  }, [payments]);

  const todayStr = getLocalDateString();

  const {
    totalLentMinor,
    totalOutstandingMinor,
    totalCollectedMinor,
    overdueLoansCount,
    activeLoansWithBuckets,
    dueTodayCount,
    dueThisWeekCount,
    overdueCount,
    overdueLoans,
  } = useMemo(() => {
    let lent = 0;
    let outstanding = 0;
    let overdueBalanceCount = 0;
    let todayCount = 0;
    let weekCount = 0;
    let bucketOverdueCount = 0;

    const activeItems: {
      loan: Loan;
      borrower: Borrower | undefined;
      balance: ReturnType<typeof calculateLoanBalance>;
      bucket: ReturnType<typeof getDueDateBucket>;
    }[] = [];

    for (const l of loans) {
      if (l.status === "cancelled") continue;
      const loanPayments = paymentsByLoanId.get(l.id) ?? [];
      const balance = calculateLoanBalance(l, loanPayments);
      lent += l.principal_minor;
      outstanding += balance.remainingBalanceMinor;
      if (balance.isOverdue) overdueBalanceCount++;

      if (balance.remainingBalanceMinor > 0) {
        const bucket = getDueDateBucket(l.due_date, todayStr);
        if (bucket === "due_today") todayCount++;
        else if (bucket === "due_this_week") weekCount++;
        else if (bucket === "overdue") bucketOverdueCount++;

        activeItems.push({
          loan: l,
          borrower: borrowerMap.get(l.borrower_id),
          balance,
          bucket,
        });
      }
    }

    let collected = 0;
    for (const p of payments) {
      if (!p.deleted_at) collected += p.amount_minor;
    }

    const overdueOnly = activeItems
      .filter((item) => item.balance.isOverdue)
      .sort((a, b) => {
        if (!a.loan.due_date && !b.loan.due_date) return 0;
        if (!a.loan.due_date) return 1;
        if (!b.loan.due_date) return -1;
        return a.loan.due_date.localeCompare(b.loan.due_date);
      });

    return {
      totalLentMinor: lent,
      totalOutstandingMinor: outstanding,
      totalCollectedMinor: collected,
      overdueLoansCount: overdueBalanceCount,
      activeLoansWithBuckets: activeItems,
      dueTodayCount: todayCount,
      dueThisWeekCount: weekCount,
      overdueCount: bucketOverdueCount,
      overdueLoans: overdueOnly,
    };
  }, [loans, payments, paymentsByLoanId, borrowerMap, todayStr]);

  const filteredScheduleLoans = useMemo(() => {
    const filtered =
      scheduleFilter === "all"
        ? activeLoansWithBuckets
        : activeLoansWithBuckets.filter((item) => item.bucket === scheduleFilter);

    return [...filtered].sort((a, b) => {
      if (!a.loan.due_date && !b.loan.due_date) return 0;
      if (!a.loan.due_date) return 1;
      if (!b.loan.due_date) return -1;
      return a.loan.due_date.localeCompare(b.loan.due_date);
    });
  }, [activeLoansWithBuckets, scheduleFilter]);

  const recentActivities = useMemo(() => {
    const items = [
      ...loans.map((l) => ({
        id: `loan_${l.id}`,
        type: "loan" as const,
        date: l.loan_date,
        borrowerName:
          borrowerMap.get(l.borrower_id)?.name || t("common.unknownBorrower"),
        amountMinor: l.principal_minor,
        subtitle: t("home.loanReleased"),
        createdAt: l.created_at || l.loan_date,
      })),
      ...payments
        .filter((p) => !p.deleted_at)
        .map((p) => {
          const loan = loanMap.get(p.loan_id);
          const borrower = loan ? borrowerMap.get(loan.borrower_id) : null;
          return {
            id: `pay_${p.id}`,
            type: "payment" as const,
            date: p.payment_date,
            borrowerName: borrower?.name || t("common.unknownBorrower"),
            amountMinor: p.amount_minor,
            subtitle: `${t("home.payment")}${p.payment_method ? ` • ${p.payment_method}` : ""}`,
            createdAt: p.created_at || p.payment_date,
          };
        }),
    ];

    return items
      .sort((a, b) => {
        const dateCmp = b.date.localeCompare(a.date);
        if (dateCmp !== 0) return dateCmp;
        return b.createdAt.localeCompare(a.createdAt);
      })
      .slice(0, 5);
  }, [loans, payments, loanMap, borrowerMap, t]);

  const handleOpenDetailModal = useCallback((loan: Loan) => {
    setSelectedLoanForDetail(loan);
    setIsDetailModalVisible(true);
  }, []);

  const handleDeleteLoan = useCallback(
    async (loan: Loan) => {
      try {
        await loanHelper.softDelete(db, loan.id);
        await loadAllData();
      } catch (err) {
        console.error("Failed to delete loan:", err);
      }
    },
    [db, loadAllData],
  );

  const scheduleFilters: {
    key: ScheduleFilter;
    label: string;
    count: number;
    isAlert?: boolean;
  }[] = [
    {
      key: "all",
      label: t("home.filterAllActive"),
      count: activeLoansWithBuckets.length,
    },
    { key: "due_today", label: t("home.filterDueToday"), count: dueTodayCount },
    {
      key: "due_this_week",
      label: t("home.filterThisWeek"),
      count: dueThisWeekCount,
    },
    {
      key: "overdue",
      label: t("home.filterOverdue"),
      count: overdueCount,
      isAlert: overdueCount > 0,
    },
  ];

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
          <View className="flex-row items-center gap-2">
            <PautangBaiLogo width={132} height={40} />
            {!isOnline && (
              <View className="flex-row items-center px-2 py-0.5 rounded-full bg-amber-100 border border-amber-300 gap-1">
                <View className="w-1.5 h-1.5 rounded-full bg-amber-600" />
                <Text className="text-[10px] font-extrabold text-amber-900">
                  {t("common.offline")}
                </Text>
              </View>
            )}
          </View>

          <View className="flex-row items-center gap-2">
            {/* Notification Bell */}
            <Pressable
              onPress={() => setIsNotifModalVisible(true)}
              hitSlop={6}
              className="w-10 h-10 rounded-full bg-white border border-border items-center justify-center relative active:opacity-75 shadow-xs"
              accessibilityRole="button"
              accessibilityLabel="Notifications"
            >
              <Ionicons
                name="notifications-outline"
                size={19}
                color={Colors.light.primaryDark}
              />
              {overdueLoansCount > 0 && (
                <View className="absolute -top-1 -right-1 bg-amber min-w-[18px] h-[18px] rounded-full items-center justify-center px-1 border-2 border-white">
                  <Text className="text-[9px] font-extrabold text-forest-900">
                    {overdueLoansCount > 9 ? "9+" : overdueLoansCount}
                  </Text>
                </View>
              )}
            </Pressable>

            {/* Settings Icon */}
            <Pressable
              onPress={() => {
                try {
                  navigation.navigate("settings");
                } catch {
                  router.navigate("/settings");
                }
              }}
              hitSlop={6}
              className="w-10 h-10 rounded-full bg-white border border-border items-center justify-center active:opacity-75 shadow-xs"
              accessibilityRole="button"
              accessibilityLabel={t("common.settings")}
            >
              <Ionicons
                name="settings-outline"
                size={19}
                color={Colors.light.primaryDark}
              />
            </Pressable>
          </View>
        </View>

        <ScrollView
          contentContainerStyle={{
            paddingHorizontal: 16,
            paddingTop: 6,
            paddingBottom: Math.max(insets.bottom, 12) + 108,
            gap: 14,
          }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={Colors.light.primary}
              colors={[Colors.light.primary]}
              enabled={
                !isLoanModalVisible &&
                !isPayModalVisible &&
                !isBorrowerModalVisible &&
                !isNotifModalVisible &&
                !isDetailModalVisible
              }
            />
          }
        >
          {/* Passbook Hero Financial Summary Card */}
          <View
            style={styles.heroCard}
            className="rounded-3xl bg-forest-900 overflow-hidden relative"
          >
            {/* Crisp Passbook Geometric Backdrop */}
            <View style={StyleSheet.absoluteFill} pointerEvents="none">
              <Svg
                width="100%"
                height="100%"
                viewBox="0 0 360 180"
                preserveAspectRatio="xMaxYMid slice"
              >
                <Path
                  d="M224 -20 C268 34, 304 66, 374 88 L374 -20 Z"
                  fill="#287A63"
                  fillOpacity={0.36}
                />
                <Circle
                  cx="320"
                  cy="32"
                  r="82"
                  fill="none"
                  stroke="#A8DCC5"
                  strokeWidth="1"
                  strokeOpacity={0.14}
                />
                <Circle
                  cx="320"
                  cy="32"
                  r="118"
                  fill="none"
                  stroke="#A8DCC5"
                  strokeWidth="1"
                  strokeOpacity={0.08}
                />
              </Svg>
            </View>

            <View className="p-4 gap-3.5">
              {/* Top Row: Label + Tappable Status/Overdue Pill */}
              <View className="flex-row items-center justify-between gap-2">
                <Text
                  numberOfLines={1}
                  className="flex-1 min-w-0 text-mint/85 text-xs font-semibold"
                >
                  {t("home.outstandingBalance")}
                </Text>

                {overdueLoansCount > 0 ? (
                  <Pressable
                    onPress={() => setScheduleFilter("overdue")}
                    hitSlop={6}
                    accessibilityRole="button"
                    accessibilityLabel={t("home.filterOverdueA11y", {
                      count: overdueLoansCount,
                    })}
                    className="px-2.5 py-1 rounded-full bg-amber-500/20 border border-amber-400/40 flex-row items-center gap-1.5 active:opacity-80 shrink max-w-[56%]"
                  >
                    <View className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" />
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.75}
                      style={{ fontVariant: ["tabular-nums"] }}
                      className="shrink text-[11px] font-bold text-amber-300"
                    >
                      {t("home.overdueCount", { count: overdueLoansCount })}
                    </Text>
                    <Ionicons
                      name="chevron-forward"
                      size={12}
                      color="#FCD34D"
                      style={{ flexShrink: 0 }}
                    />
                  </Pressable>
                ) : (
                  <View className="px-2.5 py-1 rounded-full bg-white/10 border border-white/15 flex-row items-center gap-1.5 shrink max-w-[56%]">
                    <View className="w-1.5 h-1.5 rounded-full bg-frog shrink-0" />
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.75}
                      style={{ fontVariant: ["tabular-nums"] }}
                      className="shrink text-[11px] font-bold text-mint"
                    >
                      {t(
                        activeLoansWithBuckets.length === 1
                          ? "home.activeLoanOne"
                          : "home.activeLoanMany",
                        { count: activeLoansWithBuckets.length },
                      )}
                    </Text>
                  </View>
                )}
              </View>

              {/* Middle Row: Balance Figure + Compact Mascot */}
              <View className="flex-row items-center justify-between gap-2">
                <View className="flex-1 min-w-0">
                  <RollingNumber
                    value={totalOutstandingMinor}
                    className="text-white text-3xl font-black tracking-tight"
                  />
                  {overdueLoansCount > 0 && (
                    <Text className="text-mint/75 text-xs font-medium mt-0.5">
                      {t(
                        activeLoansWithBuckets.length === 1
                          ? "home.acrossActiveOne"
                          : "home.acrossActiveMany",
                        { count: activeLoansWithBuckets.length },
                      )}
                    </Text>
                  )}
                </View>
                <View className="shrink-0">
                  <Frog mood="happy" size={56} />
                </View>
              </View>

              {/* Bottom Strip: Total Lent vs Total Collected */}
              <View className="flex-row pt-3 border-t border-white/15">
                <View className="flex-1 min-w-0">
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.78}
                    className="text-mint/80 text-[11px] font-semibold mb-0.5"
                  >
                    {t("home.totalLent")}
                  </Text>
                  <RollingNumber
                    value={totalLentMinor}
                    className="text-white text-base font-bold"
                  />
                </View>
                <View className="w-px bg-white/15 mx-3" />
                <View className="flex-1 min-w-0">
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.78}
                    className="text-mint/80 text-[11px] font-semibold mb-0.5"
                  >
                    {t("home.totalCollected")}
                  </Text>
                  <RollingNumber
                    value={totalCollectedMinor}
                    className="text-frog text-base font-bold"
                  />
                </View>
              </View>
            </View>
          </View>

          {/* Quick Action Buttons */}
          <View className="flex-row gap-2.5">
            <Pressable
              style={styles.cardShadow}
              className="flex-1 min-h-[48px] flex-row items-center justify-center gap-2 py-3 px-3 rounded-xl bg-bai active:opacity-90"
              onPress={() => {
                if (borrowers.length === 0) {
                  setEditingBorrower(null);
                  setIsBorrowerModalVisible(true);
                  return;
                }
                setIsLoanModalVisible(true);
              }}
              accessibilityRole="button"
              accessibilityLabel={t("home.newLoan")}
            >
              <Ionicons
                name="add-circle"
                size={18}
                color={Colors.light.card}
              />
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.75}
                className="shrink text-white font-extrabold text-sm"
              >
                {t("home.newLoan")}
              </Text>
            </Pressable>

            <Pressable
              style={[styles.cardShadow, { borderColor: "#95CCA7" }]}
              className="flex-1 min-h-[48px] flex-row items-center justify-center gap-2 py-3 px-3 rounded-xl bg-white border active:bg-slate-50"
              onPress={() => {
                setEditingBorrower(null);
                setIsBorrowerModalVisible(true);
              }}
              accessibilityRole="button"
              accessibilityLabel={t("home.newBorrower")}
            >
              <Ionicons
                name="person-add"
                size={17}
                color={Colors.light.primaryDark}
              />
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.75}
                className="shrink text-forest-900 font-extrabold text-sm"
              >
                {t("home.newBorrower")}
              </Text>
            </Pressable>
          </View>

          {/* Collection Schedule */}
          <View className="gap-2.5">
            <View className="flex-row justify-between items-center gap-2">
              <View className="flex-1 min-w-0">
                <Text className="text-lg font-black text-forest-900">
                  {t("home.scheduleTitle")}
                </Text>
                <Text className="text-xs text-slate font-medium">
                  {t("home.scheduleSubtitle")}
                </Text>
              </View>

              {scheduleFilter !== "all" && (
                <Pressable
                  onPress={() => setScheduleFilter("all")}
                  hitSlop={8}
                  className="py-1 px-2.5 rounded-full bg-white border border-border active:opacity-75 shrink-0"
                >
                  <Text
                    numberOfLines={1}
                    className="text-[11px] font-bold text-forest-900"
                  >
                    {t("home.showAll")}
                  </Text>
                </Pressable>
              )}
            </View>

            {/* Consistent Filter Pills */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 8, paddingVertical: 2 }}
            >
              {scheduleFilters.map((chip) => {
                const isSelected = scheduleFilter === chip.key;
                const isAlert = Boolean(chip.isAlert && !isSelected);
                return (
                  <Pressable
                    key={chip.key}
                    onPress={() => setScheduleFilter(chip.key)}
                    style={[
                      styles.filterChip,
                      isSelected
                        ? styles.chipSelected
                        : isAlert
                          ? styles.chipAlert
                          : styles.chipDefault,
                    ]}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        isSelected
                          ? styles.chipTextSelected
                          : isAlert
                            ? styles.chipTextAlert
                            : styles.chipTextDefault,
                      ]}
                    >
                      {chip.label}
                    </Text>
                    {chip.count > 0 && (
                      <View
                        style={[
                          styles.badge,
                          isSelected
                            ? styles.badgeSelected
                            : isAlert
                              ? styles.badgeAlert
                              : styles.badgeDefault,
                        ]}
                      >
                        <Text
                          style={[
                            styles.badgeText,
                            isSelected
                              ? styles.badgeTextSelected
                              : isAlert
                                ? styles.badgeTextAlert
                                : styles.badgeTextDefault,
                          ]}
                        >
                          {chip.count}
                        </Text>
                      </View>
                    )}
                  </Pressable>
                );
              })}
            </ScrollView>

            {/* List of Scheduled Collections */}
            {isLoading ? (
              <View key="schedule-loading" className="gap-3">
                {[0, 1].map((idx) => (
                  <View
                    key={idx}
                    className="rounded-2xl bg-white border overflow-hidden"
                    style={{ borderColor: "#B8DFC5" }}
                  >
                    <View className="px-4 pt-3.5 pb-3 gap-2">
                      <View className="h-4 w-36 rounded-md bg-mint/50" />
                      <View className="h-3 w-44 rounded-md bg-slate-200/80" />
                    </View>
                    <View
                      className="px-4 py-3.5 border-t gap-3"
                      style={{
                        backgroundColor: "#F1FAF4",
                        borderTopColor: "#D5ECDD",
                      }}
                    >
                      <View className="h-6 w-32 rounded-md bg-mint/50" />
                      <View className="h-2 w-full rounded-full bg-mint/40" />
                      <View className="h-12 w-full rounded-xl bg-mint/55" />
                    </View>
                  </View>
                ))}
              </View>
            ) : filteredScheduleLoans.length === 0 ? (
              <View
                key="schedule-empty"
                style={[styles.cardShadow, { borderColor: "#95CCA7" }]}
                className="rounded-2xl p-6 bg-white border items-center justify-center gap-1.5"
              >
                <Ionicons
                  name="checkmark-circle-outline"
                  size={30}
                  color={Colors.light.primary}
                />
                <Text className="text-sm font-extrabold text-forest-900">
                  {scheduleFilter === "overdue"
                    ? t("home.emptyOverdueTitle")
                    : scheduleFilter === "due_today"
                      ? t("home.emptyDueTodayTitle")
                      : scheduleFilter === "due_this_week"
                        ? t("home.emptyDueWeekTitle")
                        : t("home.emptyAllTitle")}
                </Text>
                <Text className="text-xs text-slate text-center">
                  {scheduleFilter === "all"
                    ? t("home.emptyAllBody")
                    : t("home.emptyFilterBody")}
                </Text>
              </View>
            ) : (
              <View key="schedule-list" className="gap-3">
                {filteredScheduleLoans.map((item) => {
                  const percentPaid = Math.min(
                    100,
                    Math.round(
                      (item.balance.totalPaidMinor /
                        (item.balance.totalOwedMinor || 1)) *
                        100,
                    ),
                  );
                  const borrowerName =
                    item.borrower?.name || t("common.unknownBorrower");
                  const isOverdue = item.bucket === "overdue";
                  const isDueToday = item.bucket === "due_today";

                  const borderColor = isOverdue
                    ? "#E5A8A8"
                    : isDueToday
                      ? "#E5C381"
                      : "#95CCA7";
                  const bandBg = isOverdue
                    ? "#FFF7F7"
                    : isDueToday
                      ? "#FFFBF2"
                      : "#F1FAF4";
                  const bandBorder = isOverdue
                    ? "#F3D5D5"
                    : isDueToday
                      ? "#F2E1BC"
                      : "#D5ECDD";
                  const bandMuted = isOverdue
                    ? "#6E4B4B"
                    : isDueToday
                      ? "#6B5836"
                      : "#4A6157";
                  const trackBg = isOverdue
                    ? "#F6D5D5"
                    : isDueToday
                      ? "#F2E2BD"
                      : "#D5ECDD";

                  return (
                    <Pressable
                      key={item.loan.id}
                      onPress={() => handleOpenDetailModal(item.loan)}
                      accessibilityRole="button"
                      accessibilityLabel={t("home.viewLoanA11y", {
                        name: borrowerName,
                      })}
                      style={[styles.cardShadow, { borderColor }]}
                      className="rounded-2xl bg-white border overflow-hidden active:opacity-95"
                    >
                      {/* Top White Header: Borrower + Inline Status Pill */}
                      <View className="px-4 pt-3.5 pb-3 gap-2 bg-white">
                        <View className="flex-row items-start justify-between gap-2">
                          <View className="flex-1 min-w-0">
                            <Text
                              className="text-base font-extrabold text-ink"
                              numberOfLines={1}
                            >
                              {borrowerName}
                            </Text>
                            <Text
                              numberOfLines={1}
                              className="text-xs text-slate font-medium mt-0.5"
                            >
                              {item.loan.due_date
                                ? t("home.dueDate", {
                                    date: formatShortDate(item.loan.due_date),
                                  })
                                : t("home.lentDate", {
                                    date: formatShortDate(item.loan.loan_date),
                                  })}
                              {item.borrower?.phone
                                ? ` · ${item.borrower.phone}`
                                : ""}
                            </Text>
                          </View>

                          {isOverdue ? (
                            <View
                              className="px-2.5 py-1 rounded-full flex-row items-center gap-1 shrink max-w-[46%]"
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
                                minimumFontScale={0.78}
                                className="shrink text-[11px] font-extrabold"
                                style={{ color: "#991B1B" }}
                              >
                                {formatOverdueDays(item.loan.due_date, todayStr)}
                              </Text>
                            </View>
                          ) : isDueToday ? (
                            <View
                              className="px-2.5 py-1 rounded-full flex-row items-center gap-1 shrink-0"
                              style={{ backgroundColor: "#FEF3C7" }}
                            >
                              <Ionicons
                                name="alarm-outline"
                                size={12}
                                color={Colors.light.warning}
                              />
                              <Text
                                className="text-[11px] font-extrabold"
                                style={{ color: "#78350F" }}
                              >
                                {t("home.dueToday")}
                              </Text>
                            </View>
                          ) : (
                            <View
                              className="px-2.5 py-1 rounded-full flex-row items-center gap-1 shrink-0"
                              style={{ backgroundColor: "#E7F6EC" }}
                            >
                              <Ionicons
                                name="time-outline"
                                size={12}
                                color={Colors.light.primaryDark}
                              />
                              <Text className="text-[11px] font-extrabold text-forest-900">
                                {item.loan.due_date
                                  ? t("home.dueDate", {
                                      date: formatShortDate(item.loan.due_date),
                                    })
                                  : t("common.noDueDate")}
                              </Text>
                            </View>
                          )}
                        </View>
                      </View>

                      {/* Bottom Tinted Ledger Band */}
                      <View
                        className="px-4 py-3.5 border-t gap-3"
                        style={{
                          backgroundColor: bandBg,
                          borderTopColor: bandBorder,
                        }}
                      >
                        <View className="flex-row justify-between items-end gap-2">
                          <View className="flex-1 min-w-0">
                            <Text
                              className="text-xs font-semibold"
                              style={{ color: bandMuted }}
                            >
                              {t("home.remainingBalance")}
                            </Text>
                            <Text
                              numberOfLines={1}
                              adjustsFontSizeToFit
                              minimumFontScale={0.78}
                              style={{
                                fontVariant: ["tabular-nums"],
                                color: isOverdue
                                  ? Colors.light.danger
                                  : Colors.light.primaryDark,
                              }}
                              className="text-2xl font-black tracking-tight mt-0.5"
                            >
                              {formatPHP(item.balance.remainingBalanceMinor)}
                            </Text>
                          </View>

                          <View className="items-end shrink-0">
                            <Text
                              className="text-[11px] font-semibold"
                              style={{ color: bandMuted }}
                            >
                              {t("home.totalOwed")}
                            </Text>
                            <Text
                              style={{ fontVariant: ["tabular-nums"] }}
                              className="text-sm font-extrabold text-ink mt-0.5"
                            >
                              {formatPHP(item.balance.totalOwedMinor)}
                            </Text>
                          </View>
                        </View>

                        {/* Progress Bar */}
                        <View className="gap-1.5">
                          <View
                            className="h-2 rounded-full overflow-hidden"
                            style={{ backgroundColor: trackBg }}
                          >
                            <View
                              className={`h-full rounded-full ${
                                isOverdue || isDueToday
                                  ? "bg-amber-500"
                                  : "bg-bai"
                              }`}
                              style={{ width: `${percentPaid}%` }}
                            />
                          </View>
                          <View className="flex-row justify-between items-center gap-2">
                            <View className="flex-1 min-w-0 flex-row items-baseline gap-1">
                              <Text
                                style={{ color: bandMuted }}
                                className="text-xs font-medium shrink-0"
                              >
                                {t("home.paid")}
                              </Text>
                              <Text
                                numberOfLines={1}
                                adjustsFontSizeToFit
                                minimumFontScale={0.8}
                                style={{ fontVariant: ["tabular-nums"] }}
                                className="flex-1 min-w-0 text-xs font-bold text-ink"
                              >
                                {formatPHP(item.balance.totalPaidMinor)}
                              </Text>
                            </View>
                            <Text
                              style={{
                                fontVariant: ["tabular-nums"],
                                color:
                                  isOverdue || isDueToday
                                    ? Colors.light.warning
                                    : Colors.light.primary,
                              }}
                              className="text-xs font-extrabold shrink-0"
                            >
                              {t("home.percentPaid", { percent: percentPaid })}
                            </Text>
                          </View>
                        </View>

                        {/* Primary Action (48px target) */}
                        <Pressable
                          onPress={(e) => {
                            e.stopPropagation();
                            setSelectedLoanForPay(item.loan);
                            setIsPayModalVisible(true);
                          }}
                          className="min-h-[48px] py-3 px-4 rounded-xl bg-forest-900 flex-row items-center justify-center gap-2 active:opacity-85"
                          accessibilityRole="button"
                          accessibilityLabel={t("home.recordPaymentA11y", {
                            name: borrowerName,
                          })}
                        >
                          <Ionicons
                            name="cash-outline"
                            size={18}
                            color={Colors.light.card}
                          />
                          <Text className="text-sm font-extrabold text-white tracking-wide">
                            {t("home.recordPayment")}
                          </Text>
                        </Pressable>
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            )}
          </View>

          {/* Recent Activity Section */}
          <View className="gap-2.5">
            <View className="flex-row justify-between items-center gap-2">
              <View className="flex-1 min-w-0">
                <Text className="text-lg font-black text-forest-900">
                  {t("home.recentActivityTitle")}
                </Text>
                <Text className="text-xs text-slate font-medium">
                  {t("home.recentActivitySubtitle")}
                </Text>
              </View>
              <Pressable
                onPress={() => router.push("/activity")}
                hitSlop={8}
                className="py-1.5 px-3 rounded-full bg-white border border-border active:opacity-80 shrink-0"
              >
                <Text
                  numberOfLines={1}
                  className="text-xs font-extrabold text-forest-900"
                >
                  {t("home.viewAll")}
                </Text>
              </Pressable>
            </View>

            {/* Grouped Ledger Activity Card */}
            {isLoading ? (
              <View
                key="activity-loading"
                className="rounded-2xl p-4 bg-white/80 border border-border/70 gap-3"
              >
                {[0, 1, 2].map((idx) => (
                  <View key={idx} className="flex-row items-center gap-3">
                    <View className="w-9 h-9 rounded-full bg-mint/40" />
                    <View className="flex-1 gap-1.5">
                      <View className="h-3.5 w-28 rounded-md bg-mint/45" />
                      <View className="h-3 w-36 rounded-md bg-slate-200/80" />
                    </View>
                    <View className="h-4 w-16 rounded-md bg-mint/40" />
                  </View>
                ))}
              </View>
            ) : recentActivities.length === 0 ? (
              <View
                key="activity-empty"
                style={[styles.cardShadow, { borderColor: "#95CCA7" }]}
                className="rounded-2xl p-6 bg-white border items-center justify-center gap-1.5"
              >
                <Ionicons
                  name="receipt-outline"
                  size={28}
                  color={Colors.light.primary}
                />
                <Text className="text-sm font-extrabold text-forest-900">
                  {t("home.noTransactionsTitle")}
                </Text>
                <Text className="text-xs text-slate text-center max-w-[260px] leading-4">
                  {t("home.noTransactionsBody")}
                </Text>
              </View>
            ) : (
              <View
                key="activity-list"
                style={[styles.cardShadow, { borderColor: "#95CCA7" }]}
                className="rounded-2xl bg-white border overflow-hidden"
              >
                {recentActivities.map((item, idx) => {
                  const isLoan = item.type === "loan";
                  const isLast = idx === recentActivities.length - 1;
                  return (
                    <Pressable
                      key={item.id}
                      onPress={() => router.push("/activity")}
                      className={`flex-row items-center px-4 py-3 gap-3 active:bg-slate-50 ${
                        !isLast ? "border-b border-slate-100" : ""
                      }`}
                    >
                      <View
                        className={`w-9 h-9 rounded-full items-center justify-center shrink-0 ${
                          isLoan ? "bg-amber-100" : "bg-emerald-100"
                        }`}
                      >
                        <Ionicons
                          name={
                            isLoan ? "arrow-up-outline" : "arrow-down-outline"
                          }
                          size={18}
                          color={
                            isLoan ? Colors.light.warning : Colors.light.success
                          }
                        />
                      </View>

                      <View className="flex-1 min-w-0">
                        <Text
                          className="text-sm font-bold text-ink"
                          numberOfLines={1}
                        >
                          {item.borrowerName}
                        </Text>
                        <Text
                          className="text-xs text-slate mt-0.5"
                          numberOfLines={1}
                        >
                          {item.subtitle} · {formatShortDate(item.date)}
                        </Text>
                      </View>

                      <Text
                        style={{ fontVariant: ["tabular-nums"] }}
                        className={`text-sm font-black shrink-0 ${
                          isLoan ? "text-ink" : "text-emerald-700"
                        }`}
                      >
                        {isLoan ? "-" : "+"}
                        {formatPHP(item.amountMinor)}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            )}
          </View>
        </ScrollView>

        {/* Lazy-Mounted Form & Detail Modals */}
        {isLoanModalVisible && (
          <LoanFormModal
            visible={isLoanModalVisible}
            borrowers={borrowers}
            initialBorrowerId={selectedBorrowerForLoan?.id}
            onClose={() => {
              setIsLoanModalVisible(false);
              setSelectedBorrowerForLoan(null);
              loadAllData();
            }}
            onSuccess={() => loadAllData()}
            onAddBorrowerPress={() => {
              setEditingBorrower(null);
              setIsBorrowerModalVisible(true);
            }}
          />
        )}

        {isPayModalVisible && (
          <PaymentFormModal
            visible={isPayModalVisible}
            loan={selectedLoanForPay}
            borrowerName={
              selectedLoanForPay
                ? borrowerMap.get(selectedLoanForPay.borrower_id)?.name
                : undefined
            }
            allPayments={payments}
            onClose={() => {
              setIsPayModalVisible(false);
              loadAllData();
            }}
            onSuccess={() => loadAllData()}
          />
        )}

        {isBorrowerModalVisible && (
          <BorrowerFormModal
            visible={isBorrowerModalVisible}
            editingBorrower={editingBorrower}
            onClose={() => {
              setIsBorrowerModalVisible(false);
              setEditingBorrower(null);
              loadAllData();
            }}
            onSuccess={() => loadAllData()}
            onAddTransaction={(borrower) => {
              setBorrowers((prev) =>
                prev.some((b) => b.id === borrower.id)
                  ? prev
                  : [borrower, ...prev],
              );
              setSelectedBorrowerForLoan(borrower);
              setIsLoanModalVisible(true);
            }}
            onDelete={() => loadAllData()}
          />
        )}

        {isDetailModalVisible && (
          <LoanDetailModal
            visible={isDetailModalVisible}
            onClose={() => {
              setIsDetailModalVisible(false);
              loadAllData();
            }}
            loan={selectedLoanForDetail}
            borrower={
              selectedLoanForDetail
                ? borrowerMap.get(selectedLoanForDetail.borrower_id) || null
                : null
            }
            payments={payments}
            onRecordPayment={(loan) => {
              setSelectedLoanForPay(loan);
              setIsPayModalVisible(true);
            }}
            onDeleteLoan={handleDeleteLoan}
            onEditBorrower={(borrower) => {
              setIsDetailModalVisible(false);
              setEditingBorrower(borrower);
              setIsBorrowerModalVisible(true);
            }}
          />
        )}

        {/* Notification Modal */}
        <Modal
          visible={isNotifModalVisible}
          animationType="slide"
          presentationStyle={Platform.OS === "ios" ? "pageSheet" : "fullScreen"}
          statusBarTranslucent
          navigationBarTranslucent
          onShow={enforceImmersiveSystemBars}
          onRequestClose={() => setIsNotifModalVisible(false)}
        >
          <SafeAreaView className="flex-1 bg-paper">
            <View className="flex-row justify-between items-center px-5 py-4 border-b border-border bg-white">
              <View className="flex-row items-center gap-2.5">
                <Ionicons
                  name="notifications"
                  size={22}
                  color={Colors.light.primaryDark}
                />
                <Text className="text-lg font-black text-forest-900">
                  Notifications
                </Text>
              </View>
              <Pressable
                onPress={() => setIsNotifModalVisible(false)}
                hitSlop={8}
                className="w-9 h-9 rounded-full bg-slate-100 items-center justify-center active:opacity-70"
                accessibilityRole="button"
                accessibilityLabel="Close notifications"
              >
                <Ionicons name="close" size={20} color={Colors.light.text} />
              </Pressable>
            </View>

            <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
              {overdueLoans.length > 0 ? (
                <>
                  <View className="p-4 rounded-2xl bg-amber-50 border border-amber-300 flex-row items-center gap-3">
                    <Frog mood="overdue" size={52} />
                    <View className="flex-1">
                      <Text className="text-sm font-extrabold text-amber-900">
                        Action Needed
                      </Text>
                      <Text className="text-xs text-amber-800 mt-0.5 leading-4">
                        You have {overdueLoans.length}{" "}
                        {overdueLoans.length === 1 ? "loan" : "loans"} past due.
                        Check in with your borrowers.
                      </Text>
                    </View>
                  </View>

                  <Text className="text-xs font-bold text-slate uppercase tracking-wider mt-1">
                    Overdue Reminders
                  </Text>

                  {overdueLoans.map((item) => (
                    <Pressable
                      key={item.loan.id}
                      style={[styles.cardShadow, { borderColor: "#E5A8A8" }]}
                      className="rounded-2xl bg-white border overflow-hidden active:opacity-95"
                      onPress={() => {
                        setIsNotifModalVisible(false);
                        handleOpenDetailModal(item.loan);
                      }}
                    >
                      <View className="px-4 py-3.5 flex-row justify-between items-start gap-2 bg-white">
                        <View className="flex-1 min-w-0">
                          <Text
                            numberOfLines={1}
                            className="text-base font-extrabold text-ink"
                          >
                            {item.borrower?.name || "Unknown Borrower"}
                          </Text>
                          <Text className="text-xs text-danger font-semibold mt-0.5">
                            {formatOverdueDaysEn(item.loan.due_date, todayStr)} ·{" "}
                            Due {formatShortDate(item.loan.due_date)}
                          </Text>
                        </View>
                        <Text
                          style={{ fontVariant: ["tabular-nums"] }}
                          className="text-base font-black text-danger shrink-0"
                        >
                          {formatPHP(item.balance.remainingBalanceMinor)}
                        </Text>
                      </View>
                      <View
                        className="px-4 py-3 border-t"
                        style={{
                          backgroundColor: "#FFF7F7",
                          borderTopColor: "#F3D5D5",
                        }}
                      >
                        <Pressable
                          onPress={(e) => {
                            e.stopPropagation();
                            setIsNotifModalVisible(false);
                            setSelectedLoanForPay(item.loan);
                            setIsPayModalVisible(true);
                          }}
                          className="min-h-[48px] py-3 px-4 rounded-xl bg-forest-900 flex-row items-center justify-center gap-2 active:opacity-85"
                        >
                          <Ionicons
                            name="cash-outline"
                            size={18}
                            color={Colors.light.card}
                          />
                          <Text className="text-sm font-extrabold text-white tracking-wide">
                            Record Payment
                          </Text>
                        </Pressable>
                      </View>
                    </Pressable>
                  ))}
                </>
              ) : (
                <View className="items-center justify-center py-20 px-4">
                  <Frog mood="happy" size={96} />
                  <Text className="text-base font-bold text-forest-900 mt-4 mb-1">
                    All caught up, bai!
                  </Text>
                  <Text className="text-xs text-slate text-center leading-5 max-w-[260px]">
                    No overdue loans or urgent alerts. Everything is running
                    smoothly offline.
                  </Text>
                </View>
              )}
            </ScrollView>
          </SafeAreaView>
        </Modal>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  cardShadow: {
    shadowColor: Colors.light.primaryDark,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.08,
    shadowRadius: 10,
    elevation: 3,
  },
  heroCard: {
    borderWidth: 1,
    borderColor: "rgba(40, 122, 99, 0.45)",
    shadowColor: Colors.light.primaryDark,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.16,
    shadowRadius: 12,
    elevation: 4,
  },
  filterChip: {
    minHeight: 38,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  chipSelected: {
    backgroundColor: Colors.light.primaryDark,
    borderColor: Colors.light.primaryDark,
  },
  chipAlert: {
    backgroundColor: "#FEF2F2",
    borderColor: "#FECACA",
  },
  chipDefault: {
    backgroundColor: Colors.light.card,
    borderColor: Colors.light.border,
  },
  chipText: {
    fontSize: 12,
    fontWeight: "800",
  },
  chipTextSelected: {
    color: Colors.light.card,
  },
  chipTextAlert: {
    color: Colors.light.danger,
  },
  chipTextDefault: {
    color: Colors.light.primaryDark,
  },
  badge: {
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 9999,
  },
  badgeSelected: {
    backgroundColor: "rgba(255, 255, 255, 0.2)",
  },
  badgeAlert: {
    backgroundColor: "rgba(254, 202, 202, 0.8)",
  },
  badgeDefault: {
    backgroundColor: "rgba(168, 220, 197, 0.4)",
  },
  badgeText: {
    fontSize: 10,
    fontWeight: "900",
    fontVariant: ["tabular-nums"],
  },
  badgeTextSelected: {
    color: Colors.light.card,
  },
  badgeTextAlert: {
    color: Colors.light.danger,
  },
  badgeTextDefault: {
    color: Colors.light.primaryDark,
  },
});
