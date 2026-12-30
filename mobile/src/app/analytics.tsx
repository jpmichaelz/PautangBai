import { useState, useEffect, useCallback } from "react";
import {
  View,
  Text,
  ScrollView,
  Pressable,
  RefreshControl,
  StyleSheet,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useSQLiteContext } from "expo-sqlite";
import { Ionicons } from "@expo/vector-icons";
import { useRouter, useFocusEffect, useNavigation } from "expo-router";
import { borrowerHelper } from "@/db-helpers/borrowers";
import { loanHelper } from "@/db-helpers/loans";
import { paymentHelper } from "@/db-helpers/payments";
import { Borrower, Loan, Payment } from "@/types/database";
import {
  calculateTotalChargeMinor,
  formatPHP,
} from "@/services/interest/calculateInterest";
import { calculateLoanBalance } from "@/services/balance/calculateBalance";
import { Frog } from "@/components/frog";
import { RollingNumber } from "@/components/rolling-number";
import {
  MonthlyBarChart,
  MonthlyChartPoint,
} from "@/components/monthly-bar-chart";
import DashboardBg from "@/assets/images/DASHBOARD_BG.svg";
import PautangBaiLogo from "@/assets/images/PAUTANGBAI_LOGO.svg";
import { Colors } from "@/constants/theme";

export default function AnalyticsScreen() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<any>();
  const router = useRouter();
  const db = useSQLiteContext();

  const [borrowers, setBorrowers] = useState<Borrower[]>([]);
  const [loans, setLoans] = useState<Loan[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [refreshing, setRefreshing] = useState(false);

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
      console.error("Failed to load analytics data:", err);
    }
  }, [db]);

  useEffect(() => {
    loadAllData();
  }, [loadAllData]);

  useFocusEffect(
    useCallback(() => {
      loadAllData();
    }, [loadAllData]),
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await loadAllData();
    setRefreshing(false);
  };

  // Compute Tubo vs Puhunan aggregation across non-cancelled loans
  const validLoans = loans.filter((l) => l.status !== "cancelled");

  let totalPrincipalLentMinor = 0;
  let totalPrincipalPaidMinor = 0;
  let outstandingCapitalMinor = 0;
  let totalInterestEarnedMinor = 0;
  let uncollectedInterestMinor = 0;
  let totalOwedMinor = 0;
  let totalPaidMinor = 0;
  let totalRemainingBalanceMinor = 0;

  let settledLoansCount = 0;
  let activeLoansCount = 0;
  let overdueLoansCount = 0;
  let overdueBalanceMinor = 0;

  validLoans.forEach((loan) => {
    const loanPayments = payments.filter(
      (p) => p.loan_id === loan.id && !p.deleted_at,
    );
    const balance = calculateLoanBalance(loan, loanPayments);

    totalPrincipalLentMinor += balance.principalMinor;
    totalPrincipalPaidMinor += balance.principalPaidMinor;
    outstandingCapitalMinor += balance.principalRemainingMinor;
    totalInterestEarnedMinor += balance.interestPaidMinor;
    uncollectedInterestMinor += balance.interestRemainingMinor;
    totalOwedMinor += balance.totalOwedMinor;
    totalPaidMinor += balance.totalPaidMinor;
    totalRemainingBalanceMinor += balance.remainingBalanceMinor;

    if (balance.isPaid) {
      settledLoansCount++;
    } else {
      activeLoansCount++;
      if (balance.isOverdue) {
        overdueLoansCount++;
        overdueBalanceMinor += balance.remainingBalanceMinor;
      }
    }
  });

  const capitalRecoveryPercent =
    totalPrincipalLentMinor > 0
      ? Math.min(
          100,
          Math.round((totalPrincipalPaidMinor / totalPrincipalLentMinor) * 100),
        )
      : 0;

  const totalRoiPercent =
    totalPrincipalLentMinor > 0
      ? ((totalInterestEarnedMinor / totalPrincipalLentMinor) * 100).toFixed(1)
      : "0.0";

  const totalProjectedProfitMinor =
    totalInterestEarnedMinor + uncollectedInterestMinor;

  const totalProfitRealizedPercent =
    totalProjectedProfitMinor > 0
      ? Math.min(
          100,
          Math.round(
            (totalInterestEarnedMinor / totalProjectedProfitMinor) * 100,
          ),
        )
      : 0;

  // Build last 6 months chart data (Lent vs Tubo Nadawat)
  const MONTH_LABELS = [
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
  const now = new Date();
  const monthBuckets = new Map<string, MonthlyChartPoint>();
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const monthKey = `${yyyy}-${mm}`;
    monthBuckets.set(monthKey, {
      monthKey,
      label: MONTH_LABELS[d.getMonth()],
      lentMinor: 0,
      profitMinor: 0,
    });
  }

  validLoans.forEach((loan) => {
    const loanMonthKey = loan.loan_date?.slice(0, 7);
    if (loanMonthKey && monthBuckets.has(loanMonthKey)) {
      monthBuckets.get(loanMonthKey)!.lentMinor += loan.principal_minor;
    }

    const interestMinor = calculateTotalChargeMinor({
      principalMinor: loan.principal_minor,
      interestType: loan.interest_type,
      fixedChargeMinor: loan.fixed_charge_minor,
      interestRate: loan.interest_rate,
    });
    if (interestMinor <= 0) return;

    const loanPayments = payments
      .filter((p) => p.loan_id === loan.id && !p.deleted_at)
      .sort((a, b) => {
        const cmp = a.payment_date.localeCompare(b.payment_date);
        return cmp !== 0 ? cmp : a.created_at.localeCompare(b.created_at);
      });

    let remainingInterest = interestMinor;
    for (const p of loanPayments) {
      if (remainingInterest <= 0) break;
      const interestPart = Math.min(p.amount_minor, remainingInterest);
      remainingInterest -= interestPart;
      const payMonthKey = p.payment_date?.slice(0, 7);
      if (payMonthKey && monthBuckets.has(payMonthKey)) {
        monthBuckets.get(payMonthKey)!.profitMinor += interestPart;
      }
    }
  });

  const monthlyChartData = Array.from(monthBuckets.values());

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
            {/* Settings Shortcut */}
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
              accessibilityLabel="Settings"
            >
              <Ionicons name="settings-outline" size={19} color="#173D35" />
            </Pressable>

            <View className="flex-row items-center px-2.5 py-1 rounded-full bg-emerald-100 gap-1.5">
              <View className="w-2 h-2 rounded-full bg-emerald-600" />
              <Text className="text-xs font-bold text-emerald-800">
                Offline
              </Text>
            </View>
          </View>
        </View>

        <ScrollView
          contentContainerStyle={{
            paddingHorizontal: 16,
            paddingTop: 8,
            paddingBottom: Math.max(insets.bottom, 12) + 108,
            gap: 14,
          }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor="#287A63"
              colors={["#287A63"]}
            />
          }
        >
          {/* Hero Profit Card: Tubo Nadawat (Profit in Hand) */}
          <View className="rounded-3xl p-5 bg-forest-900">
            <View className="flex-row items-center justify-between gap-2 mb-3">
              <View className="flex-row items-center px-2.5 py-1 rounded-full bg-white/10 shrink min-w-0">
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                  className="shrink text-mint text-[10px] font-black tracking-wider uppercase"
                >
                  TUBO &amp; PUHUNAN
                </Text>
              </View>

              <View className="flex-row items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/20 shrink-0">
                <Ionicons name="arrow-up" size={12} color="#75C99C" />
                <Text
                  numberOfLines={1}
                  className="text-[11px] font-extrabold text-mint"
                >
                  +{totalRoiPercent}% Tubo
                </Text>
              </View>
            </View>

            <View className="flex-row items-center gap-3 mb-4">
              <View className="flex-1 min-w-0">
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                  className="text-mint/85 text-[11px] font-extrabold tracking-wider uppercase mb-1"
                >
                  Tubo Nadawat · Profit
                </Text>
                <RollingNumber
                  value={totalInterestEarnedMinor}
                  className="text-white text-3xl font-black tracking-tight"
                />
                <Text className="text-slate-300 text-xs font-medium mt-1">
                  Cash profit already received in your hand
                </Text>
              </View>
              <View className="shrink-0">
                <Frog mood="celebrate" size={64} />
              </View>
            </View>

            {/* Bottom 3-Metric Bar */}
            <View className="flex-row pt-3.5 border-t border-white/15">
              <View className="flex-1 min-w-0">
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.85}
                  className="text-mint text-[11px] font-semibold mb-0.5"
                >
                  Puhunan Nabawi
                </Text>
                <Text
                  style={{ fontVariant: ["tabular-nums"] }}
                  className="text-white text-base font-bold"
                >
                  {capitalRecoveryPercent}%
                </Text>
                <Text className="text-[10px] text-slate-300">
                  of capital returned
                </Text>
              </View>

              <View className="w-px bg-white/15 mx-3" />

              <View className="flex-1 min-w-0">
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.85}
                  className="text-mint text-[11px] font-semibold mb-0.5"
                >
                  Tubo Paabuton
                </Text>
                <RollingNumber
                  value={uncollectedInterestMinor}
                  className="text-emerald-400 text-base font-bold"
                />
                <Text className="text-[10px] text-slate-300">
                  pending collection
                </Text>
              </View>
            </View>
          </View>

          {/* Quick Cash Flow Snapshot Card */}
          <View className="flex-row gap-3">
            <View
              style={[analyticsStyles.cardShadow, { borderColor: "#95CCA7" }]}
              className="flex-1 min-w-0 p-3.5 rounded-2xl bg-white border"
            >
              <View className="flex-row items-center gap-1.5 mb-1">
                <View className="w-2 h-2 rounded-full bg-emerald-600 shrink-0" />
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                  className="flex-1 text-[10.5px] font-bold text-slate uppercase"
                >
                  Total Nadawat
                </Text>
              </View>
              <RollingNumber
                value={totalPaidMinor}
                className="text-lg font-black text-forest-900"
              />
              <Text className="text-[10px] text-slate mt-0.5">
                Principal + tubo collected
              </Text>
            </View>

            <View
              style={[analyticsStyles.cardShadow, { borderColor: "#95CCA7" }]}
              className="flex-1 min-w-0 p-3.5 rounded-2xl bg-white border"
            >
              <View className="flex-row items-center gap-1.5 mb-1">
                <View className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                  className="flex-1 text-[10.5px] font-bold text-slate uppercase"
                >
                  Total Kobrahonon
                </Text>
              </View>
              <RollingNumber
                value={totalRemainingBalanceMinor}
                className="text-lg font-black text-ink"
              />
              <Text className="text-[10px] text-slate mt-0.5">
                Remaining debt in field
              </Text>
            </View>
          </View>

          {/* Monthly Trend Bar Chart */}
          <MonthlyBarChart data={monthlyChartData} />

          {/* Puhunan (Capital) Health Card */}
          <View
            style={[analyticsStyles.cardShadow, { borderColor: "#95CCA7" }]}
            className="rounded-2xl bg-white border overflow-hidden"
          >
            <View className="px-4 pt-4 pb-3 flex-row justify-between items-center bg-white">
              <View className="flex-1 pr-2">
                <Text className="text-base font-black text-forest-900">
                  Puhunan (Capital) Health
                </Text>
                <Text className="text-xs text-slate font-medium">
                  Original money lent out vs money that returned
                </Text>
              </View>
              <View
                className="w-9 h-9 rounded-xl items-center justify-center shrink-0"
                style={{ backgroundColor: "#E8F6EE" }}
              >
                <Ionicons
                  name="wallet-outline"
                  size={18}
                  color={Colors.light.primaryDark}
                />
              </View>
            </View>

            <View
              className="px-4 py-3.5 border-t gap-3"
              style={{
                backgroundColor: "#F1FAF4",
                borderTopColor: "#D5ECDD",
              }}
            >
              <View className="flex-row items-center">
                {/* Puhunan sa Gawas */}
                <View className="flex-1 min-w-0 pr-3">
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.8}
                    className="text-[11px] font-extrabold uppercase tracking-wide mb-0.5"
                    style={{ color: "#78350F" }}
                  >
                    Puhunan sa Gawas
                  </Text>
                  <Text
                    style={{ fontVariant: ["tabular-nums"] }}
                    className="text-lg font-black text-ink"
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.75}
                  >
                    {formatPHP(outstandingCapitalMinor)}
                  </Text>
                  <Text
                    className="text-[11px] font-medium mt-0.5"
                    style={{ color: "#4A6157" }}
                  >
                    Still with borrowers
                  </Text>
                </View>

                <View
                  className="w-px self-stretch my-1"
                  style={{ backgroundColor: "#D5ECDD" }}
                />

                {/* Puhunan Nabawi */}
                <View className="flex-1 min-w-0 pl-3">
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.8}
                    className="text-[11px] font-extrabold text-forest-900 uppercase tracking-wide mb-0.5"
                  >
                    Puhunan Nabawi
                  </Text>
                  <Text
                    style={{ fontVariant: ["tabular-nums"] }}
                    className="text-lg font-black text-emerald-800"
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.75}
                  >
                    {formatPHP(totalPrincipalPaidMinor)}
                  </Text>
                  <Text
                    className="text-[11px] font-medium mt-0.5"
                    style={{ color: "#4A6157" }}
                  >
                    Back in your pocket
                  </Text>
                </View>
              </View>

              {/* Recovery Progress Bar */}
              <View className="gap-1.5 pt-1">
                <View
                  className="h-2 rounded-full overflow-hidden"
                  style={{ backgroundColor: "#D5ECDD" }}
                >
                  <View
                    className="h-full rounded-full bg-bai"
                    style={{ width: `${capitalRecoveryPercent}%` }}
                  />
                </View>
                <View className="flex-row justify-between items-center gap-2">
                  <View className="flex-1 min-w-0 flex-row items-baseline gap-1">
                    <Text
                      className="text-xs font-medium shrink-0"
                      style={{ color: "#4A6157" }}
                    >
                      Principal Lent:
                    </Text>
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.78}
                      style={{ fontVariant: ["tabular-nums"] }}
                      className="flex-1 min-w-0 text-xs font-bold text-ink"
                    >
                      {formatPHP(totalPrincipalLentMinor)}
                    </Text>
                  </View>
                  <Text className="text-xs font-black text-bai shrink-0">
                    {capitalRecoveryPercent}% Recovered
                  </Text>
                </View>
              </View>
            </View>
          </View>

          {/* Tubo (Profit) Breakdown Card */}
          <View
            style={[analyticsStyles.cardShadow, { borderColor: "#95CCA7" }]}
            className="rounded-2xl bg-white border overflow-hidden"
          >
            <View className="px-4 pt-4 pb-3 flex-row justify-between items-center bg-white">
              <View className="flex-1 pr-2">
                <Text className="text-base font-black text-forest-900">
                  Tubo (Profit) Breakdown
                </Text>
                <Text className="text-xs text-slate font-medium">
                  Collected earnings vs remaining expected interest
                </Text>
              </View>
              <View
                className="w-9 h-9 rounded-xl items-center justify-center shrink-0"
                style={{ backgroundColor: "#E8F6EE" }}
              >
                <Ionicons
                  name="trending-up"
                  size={18}
                  color={Colors.light.primary}
                />
              </View>
            </View>

            <View
              className="px-4 py-3.5 border-t gap-3"
              style={{
                backgroundColor: "#F1FAF4",
                borderTopColor: "#D5ECDD",
              }}
            >
              <View className="flex-row items-center">
                {/* Tubo Nadawat */}
                <View className="flex-1 min-w-0 pr-3">
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.8}
                    className="text-[11px] font-extrabold text-forest-900 uppercase tracking-wide mb-0.5"
                  >
                    Tubo Nadawat
                  </Text>
                  <Text
                    style={{ fontVariant: ["tabular-nums"] }}
                    className="text-lg font-black text-forest-900"
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.75}
                  >
                    {formatPHP(totalInterestEarnedMinor)}
                  </Text>
                  <Text
                    className="text-[11px] font-medium mt-0.5"
                    style={{ color: "#4A6157" }}
                  >
                    Collected profit
                  </Text>
                </View>

                <View
                  className="w-px self-stretch my-1"
                  style={{ backgroundColor: "#D5ECDD" }}
                />

                {/* Tubo Paabuton */}
                <View className="flex-1 min-w-0 pl-3">
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.8}
                    className="text-[11px] font-extrabold uppercase tracking-wide mb-0.5"
                    style={{ color: "#4A6157" }}
                  >
                    Tubo Paabuton
                  </Text>
                  <Text
                    style={{ fontVariant: ["tabular-nums"] }}
                    className="text-lg font-black text-ink"
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.75}
                  >
                    {formatPHP(uncollectedInterestMinor)}
                  </Text>
                  <Text
                    className="text-[11px] font-medium mt-0.5"
                    style={{ color: "#4A6157" }}
                  >
                    Pending upon full pay
                  </Text>
                </View>
              </View>

              {/* Profit Realization Progress Bar */}
              <View className="gap-1.5 pt-1">
                <View
                  className="h-2 rounded-full overflow-hidden"
                  style={{ backgroundColor: "#D5ECDD" }}
                >
                  <View
                    className="h-full rounded-full bg-bai"
                    style={{ width: `${totalProfitRealizedPercent}%` }}
                  />
                </View>
                <View className="flex-row justify-between items-center gap-2">
                  <View className="flex-1 min-w-0 flex-row items-baseline gap-1">
                    <Text
                      className="text-xs font-medium shrink-0"
                      style={{ color: "#4A6157" }}
                    >
                      Expected Profit:
                    </Text>
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.78}
                      style={{ fontVariant: ["tabular-nums"] }}
                      className="flex-1 min-w-0 text-xs font-bold text-ink"
                    >
                      {formatPHP(totalProjectedProfitMinor)}
                    </Text>
                  </View>
                  <Text className="text-xs font-black text-bai shrink-0">
                    {totalProfitRealizedPercent}% Realized
                  </Text>
                </View>
              </View>
            </View>
          </View>

          {/* Portfolio Status 4-Grid */}
          <View className="gap-2.5">
            <Text className="text-base font-black text-forest-900">
              Loan Portfolio Overview
            </Text>

            <View className="flex-row gap-3">
              <View
                style={[analyticsStyles.cardShadow, { borderColor: "#95CCA7" }]}
                className="flex-1 min-w-0 p-4 rounded-2xl bg-white border"
              >
                <View className="flex-row justify-between items-center gap-1.5 mb-1">
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.85}
                    className="flex-1 min-w-0 text-xs text-slate font-medium"
                  >
                    Total Released
                  </Text>
                  <Ionicons
                    name="documents-outline"
                    size={15}
                    color={Colors.light.primaryDark}
                  />
                </View>
                <Text
                  style={{ fontVariant: ["tabular-nums"] }}
                  className="text-xl font-black text-ink"
                >
                  {validLoans.length}
                </Text>
                <Text className="text-[11px] text-slate mt-0.5">
                  {borrowers.length} total debtors
                </Text>
              </View>

              <View
                style={[analyticsStyles.cardShadow, { borderColor: "#95CCA7" }]}
                className="flex-1 min-w-0 p-4 rounded-2xl bg-white border"
              >
                <View className="flex-row justify-between items-center gap-1.5 mb-1">
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.85}
                    className="flex-1 min-w-0 text-xs text-slate font-medium"
                  >
                    Fully Settled
                  </Text>
                  <Ionicons
                    name="checkmark-circle-outline"
                    size={16}
                    color={Colors.light.success}
                  />
                </View>
                <Text
                  style={{ fontVariant: ["tabular-nums"] }}
                  className="text-xl font-black text-emerald-700"
                >
                  {settledLoansCount}
                </Text>
                <Text className="text-[11px] text-emerald-800 font-medium mt-0.5">
                  100% paid off
                </Text>
              </View>
            </View>

            <View className="flex-row gap-3">
              <View
                style={[analyticsStyles.cardShadow, { borderColor: "#95CCA7" }]}
                className="flex-1 min-w-0 p-4 rounded-2xl bg-white border"
              >
                <View className="flex-row justify-between items-center gap-1.5 mb-1">
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.85}
                    className="flex-1 min-w-0 text-xs text-slate font-medium"
                  >
                    Currently Active
                  </Text>
                  <Ionicons
                    name="time-outline"
                    size={15}
                    color={Colors.light.primary}
                  />
                </View>
                <Text
                  style={{ fontVariant: ["tabular-nums"] }}
                  className="text-xl font-black text-forest-900"
                >
                  {activeLoansCount}
                </Text>
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.75}
                  style={{ fontVariant: ["tabular-nums"] }}
                  className="text-[11px] text-slate mt-0.5"
                >
                  {formatPHP(totalRemainingBalanceMinor)}
                </Text>
              </View>

              <View
                style={[
                  analyticsStyles.cardShadow,
                  {
                    borderColor: overdueLoansCount > 0 ? "#E5A8A8" : "#95CCA7",
                  },
                ]}
                className="flex-1 min-w-0 p-4 rounded-2xl bg-white border"
              >
                <View className="flex-row justify-between items-center gap-1.5 mb-1">
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.85}
                    className="flex-1 min-w-0 text-xs text-slate font-medium"
                  >
                    Overdue Risk
                  </Text>
                  <Ionicons
                    name="alert-circle-outline"
                    size={16}
                    color={
                      overdueLoansCount > 0
                        ? Colors.light.danger
                        : Colors.light.textSecondary
                    }
                  />
                </View>
                <Text
                  style={{ fontVariant: ["tabular-nums"] }}
                  className={`text-xl font-black ${
                    overdueLoansCount > 0 ? "text-danger" : "text-ink"
                  }`}
                >
                  {overdueLoansCount}
                </Text>
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.75}
                  style={{ fontVariant: ["tabular-nums"] }}
                  className="text-[11px] text-slate mt-0.5"
                >
                  {overdueLoansCount > 0
                    ? formatPHP(overdueBalanceMinor)
                    : "No overdue debt"}
                </Text>
              </View>
            </View>
          </View>

          {/* Friendly Mascot Advice Card */}
          <View className="p-4 rounded-2xl bg-mint/40 border border-border flex-row items-center gap-3">
            <Frog
              mood={
                overdueLoansCount > 0
                  ? "overdue"
                  : validLoans.length === 0
                    ? "empty"
                    : "happy"
              }
              size={56}
            />
            <View className="flex-1">
              <Text className="text-xs font-black text-forest-900">
                {overdueLoansCount > 0
                  ? "Pahinumdom sa Negosyo, Bai"
                  : validLoans.length === 0
                    ? "Pagsugod og Pautang"
                    : "Nindot ang Dagan!"}
              </Text>
              <Text className="text-[11px] text-forest-900/80 font-medium mt-0.5 leading-4">
                {overdueLoansCount > 0
                  ? `Adunay ${overdueLoansCount} ka overdue nga pautang. Kobrahon una ang puhunan aron dili mabitin ang pondo.`
                  : validLoans.length === 0
                    ? "Ilista ang imong unang pautang aron makita ang tubo ug puhunan dinhi."
                    : "Nagbalik ang imong puhunan ug nakatubo na. Ipadayon ang pagrekord sa mga bayad pirmi!"}
              </Text>
            </View>
          </View>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const analyticsStyles = StyleSheet.create({
  cardShadow: {
    shadowColor: Colors.light.primaryDark,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.08,
    shadowRadius: 10,
    elevation: 3,
  },
});
