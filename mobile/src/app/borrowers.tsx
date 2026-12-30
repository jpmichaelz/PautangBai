import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  View,
  Text,
  FlatList,
  ScrollView,
  TextInput,
  Pressable,
  RefreshControl,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  type ListRenderItemInfo,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle, Path } from "react-native-svg";
import { useSQLiteContext } from "expo-sqlite";
import { Ionicons } from "@expo/vector-icons";
import { borrowerHelper } from "@/db-helpers/borrowers";
import { loanHelper } from "@/db-helpers/loans";
import { paymentHelper } from "@/db-helpers/payments";
import { Borrower, Loan, Payment } from "@/types/database";
import {
  useLocalSearchParams,
  useFocusEffect,
  useRouter,
  useNavigation,
} from "expo-router";
import { formatPHP } from "@/services/interest/calculateInterest";
import { calculateLoanBalance } from "@/services/balance/calculateBalance";
import { parseLocalDate } from "@/services/date/dateUtils";
import { useLanguage } from "@/i18n";
import { Frog } from "@/components/frog";
import { RollingNumber } from "@/components/rolling-number";
import { ConfirmModal } from "@/components/confirm-modal";
import {
  BorrowerFormModal,
  LoanFormModal,
  PaymentFormModal,
  LoanDetailModal,
  BorrowerDetailModal,
} from "@/components/forms";
import {
  BorrowerOnlyCard,
  LoanCard,
  type DirectoryItem,
  type LoanDirectoryItem,
  type BorrowerOnlyDirectoryItem,
} from "@/components/borrowers/borrower-cards";
import { Colors } from "@/constants/theme";
import DashboardBg from "@/assets/images/DASHBOARD_BG.svg";

type FilterStatus = "all" | "active" | "overdue" | "paid";
type SortOrder = "most_overdue" | "highest" | "newest" | "oldest";

const SORT_CYCLE: SortOrder[] = ["most_overdue", "highest", "newest", "oldest"];
const SORT_LABELS: Record<SortOrder, string> = {
  most_overdue: "Most Days",
  highest: "Amount",
  newest: "Newest",
  oldest: "Oldest",
};

function getOverdueBucket(item: DirectoryItem): number {
  if (item.type === "borrower_only") return 2;
  if (item.balance.isPaid) return 3;
  return item.loan.due_date ? 0 : 1;
}

export default function BorrowersScreen() {
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<any>();
  const router = useRouter();
  const db = useSQLiteContext();
  const params = useLocalSearchParams<{
    action?: string;
    openLoanId?: string;
    openBorrowerId?: string;
    t?: string;
  }>();

  const [borrowers, setBorrowers] = useState<Borrower[]>([]);
  const [loans, setLoans] = useState<Loan[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterStatus, setFilterStatus] = useState<FilterStatus>("all");
  const [sortOrder, setSortOrder] = useState<SortOrder>("most_overdue");
  const [isLoading, setIsLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Modals
  const [isBorrowerModalVisible, setIsBorrowerModalVisible] = useState(false);
  const [editingBorrower, setEditingBorrower] = useState<Borrower | null>(null);
  const [isPayModalVisible, setIsPayModalVisible] = useState(false);
  const [selectedLoanForPay, setSelectedLoanForPay] = useState<Loan | null>(
    null,
  );
  const [isLoanModalVisible, setIsLoanModalVisible] = useState(false);
  const [selectedBorrowerForLoan, setSelectedBorrowerForLoan] =
    useState<Borrower | null>(null);

  // Detail Modals
  const [isDetailModalVisible, setIsDetailModalVisible] = useState(false);
  const [selectedLoanForDetail, setSelectedLoanForDetail] =
    useState<Loan | null>(null);
  const [isBorrowerDetailVisible, setIsBorrowerDetailVisible] = useState(false);
  const [selectedBorrowerForDetail, setSelectedBorrowerForDetail] =
    useState<Borrower | null>(null);
  const [pendingDelete, setPendingDelete] = useState<
    | { kind: "loan"; loan: Loan; borrowerName: string }
    | { kind: "borrower"; borrower: Borrower }
    | null
  >(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const lastHandledActionRef = useRef<string | null>(null);
  const isMountedRef = useRef(true);
  const deepLinkSeqRef = useRef(0);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (params.action !== "new_borrower") return;
    const actionKey = `${params.action}:${params.t ?? ""}`;
    if (lastHandledActionRef.current === actionKey) return;
    lastHandledActionRef.current = actionKey;
    setEditingBorrower(null);
    setIsBorrowerModalVisible(true);
    navigation?.setParams?.({ action: undefined, t: undefined });
  }, [navigation, params.action, params.t]);

  const loadData = useCallback(async () => {
    try {
      const [borrowerList, loanList, paymentList] = await Promise.all([
        borrowerHelper.getAll(db),
        loanHelper.getAll(db),
        paymentHelper.getAll(db),
      ]);
      setBorrowers(borrowerList);
      setLoans(loanList);
      setPayments(paymentList);
      return {
        borrowers: borrowerList,
        loans: loanList,
        payments: paymentList,
      };
    } catch (err) {
      console.error("Failed to load borrower directory data:", err);
      return null;
    } finally {
      setIsLoading(false);
    }
  }, [db]);

  // Handle notification deep-link to a specific loan or borrower detail modal
  useEffect(() => {
    if (!params.openLoanId && !params.openBorrowerId) return;
    const actionKey = `open:${params.openLoanId ?? ""}:${params.openBorrowerId ?? ""}:${params.t ?? ""}`;
    if (lastHandledActionRef.current === actionKey) return;
    lastHandledActionRef.current = actionKey;

    const targetLoanId = params.openLoanId;
    const targetBorrowerId = params.openBorrowerId;
    const seq = ++deepLinkSeqRef.current;

    // Dismiss any active modal before opening deep-linked detail
    setIsBorrowerModalVisible(false);
    setIsPayModalVisible(false);
    setIsLoanModalVisible(false);
    setIsDetailModalVisible(false);
    setIsBorrowerDetailVisible(false);
    setPendingDelete(null);

    void (async () => {
      const fresh = await loadData();

      // Clear params after awaiting fresh SQLite data so React does not cancel this
      // effect mid-flight while still preventing duplicate opens on revisit.
      if (isMountedRef.current && seq === deepLinkSeqRef.current) {
        navigation?.setParams?.({
          openLoanId: undefined,
          openBorrowerId: undefined,
          t: undefined,
        });
      }

      if (!isMountedRef.current || seq !== deepLinkSeqRef.current || !fresh) {
        return;
      }

      if (targetLoanId) {
        const matchedLoan = fresh.loans.find(
          (l) => l.id === targetLoanId && !l.deleted_at && l.status !== "cancelled",
        );
        if (matchedLoan) {
          setSelectedLoanForDetail(matchedLoan);
          setIsDetailModalVisible(true);
          return;
        }
      }

      if (targetBorrowerId) {
        const matchedBorrower = fresh.borrowers.find(
          (b) => b.id === targetBorrowerId && !b.deleted_at,
        );
        if (matchedBorrower) {
          setSelectedBorrowerForDetail(matchedBorrower);
          setIsBorrowerDetailVisible(true);
        }
      }
    })();
  }, [loadData, navigation, params.openBorrowerId, params.openLoanId, params.t]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData]),
  );

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    await loadData();
    setRefreshing(false);
  }, [loadData]);

  const borrowerMap = useMemo(
    () => new Map(borrowers.map((b) => [b.id, b])),
    [borrowers],
  );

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

  // Combine loans with borrower and calculated balance
  const loansData = useMemo<LoanDirectoryItem[]>(
    () =>
      loans
        .filter((l) => l.status !== "cancelled")
        .map((loan) => {
          const loanPayments = paymentsByLoanId.get(loan.id) ?? [];
          const balance = calculateLoanBalance(loan, loanPayments);
          const borrower = borrowerMap.get(loan.borrower_id);
          return {
            type: "loan",
            id: loan.id,
            loan,
            borrower,
            balance,
            payments: loanPayments,
            createdAt: loan.created_at || loan.loan_date,
          };
        }),
    [loans, paymentsByLoanId, borrowerMap],
  );

  const allDirectoryItems = useMemo<DirectoryItem[]>(() => {
    const borrowerIdsWithLoans = new Set(
      loansData.map((item) => item.loan.borrower_id),
    );
    const borrowerOnlyData: BorrowerOnlyDirectoryItem[] = borrowers
      .filter((b) => !borrowerIdsWithLoans.has(b.id))
      .map((borrower) => ({
        type: "borrower_only",
        id: `borrower_${borrower.id}`,
        borrower,
        createdAt: borrower.created_at || new Date().toISOString(),
      }));
    return [...loansData, ...borrowerOnlyData];
  }, [loansData, borrowers]);

  // Calculate high-level stats
  const {
    activeDebtsCount,
    overdueDebtsCount,
    totalOutstandingMinor,
    totalOwedAllMinor,
    totalCollectedMinor,
    overallPercentRepaid,
  } = useMemo(() => {
    let activeCount = 0;
    let overdueCount = 0;
    let outstanding = 0;
    let owedAll = 0;
    let collected = 0;

    for (const item of loansData) {
      if (!item.balance.isPaid) activeCount++;
      if (item.balance.isOverdue) overdueCount++;
      outstanding += item.balance.remainingBalanceMinor;
      owedAll += item.balance.totalOwedMinor;
      collected += item.balance.totalPaidMinor;
    }

    const percent =
      owedAll > 0 ? Math.min(100, Math.round((collected / owedAll) * 100)) : 0;

    return {
      activeDebtsCount: activeCount,
      overdueDebtsCount: overdueCount,
      totalOutstandingMinor: outstanding,
      totalOwedAllMinor: owedAll,
      totalCollectedMinor: collected,
      overallPercentRepaid: percent,
    };
  }, [loansData]);

  // Filter, search, and sort
  const sortedAndFilteredItems = useMemo(() => {
    const query = searchQuery.toLowerCase().trim();

    const filtered = allDirectoryItems.filter((item) => {
      if (item.type === "borrower_only") {
        if (filterStatus !== "all") return false;
        if (!query) return true;

        const bName = item.borrower.name.toLowerCase();
        const bPhone = item.borrower.phone || "";
        const bAddr = item.borrower.address?.toLowerCase() || "";
        const bNotes = item.borrower.notes?.toLowerCase() || "";

        return (
          bName.includes(query) ||
          bPhone.includes(query) ||
          bAddr.includes(query) ||
          bNotes.includes(query)
        );
      }

      const { loan, borrower, balance } = item;
      if (filterStatus === "active" && balance.isPaid) return false;
      if (filterStatus === "overdue" && !balance.isOverdue) return false;
      if (filterStatus === "paid" && !balance.isPaid) return false;

      if (!query) return true;

      const bName = borrower?.name.toLowerCase() || "";
      const bPhone = borrower?.phone || "";
      const bAddr = borrower?.address?.toLowerCase() || "";
      const lNotes = loan.notes?.toLowerCase() || "";

      return (
        bName.includes(query) ||
        bPhone.includes(query) ||
        bAddr.includes(query) ||
        lNotes.includes(query)
      );
    });

    return filtered.sort((a, b) => {
      if (sortOrder === "most_overdue") {
        const bucketDiff = getOverdueBucket(a) - getOverdueBucket(b);
        if (bucketDiff !== 0) return bucketDiff;

        if (a.type === "loan" && b.type === "loan" && !a.balance.isPaid) {
          if (a.loan.due_date && b.loan.due_date) {
            const dueDiff =
              parseLocalDate(a.loan.due_date).getTime() -
              parseLocalDate(b.loan.due_date).getTime();
            if (dueDiff !== 0) return dueDiff;
          } else {
            const lentDiff =
              parseLocalDate(a.loan.loan_date).getTime() -
              parseLocalDate(b.loan.loan_date).getTime();
            if (lentDiff !== 0) return lentDiff;
          }
          const balDiff =
            b.balance.remainingBalanceMinor - a.balance.remainingBalanceMinor;
          if (balDiff !== 0) return balDiff;
        }
      } else if (sortOrder === "highest") {
        const balA = a.type === "loan" ? a.balance.remainingBalanceMinor : -1;
        const balB = b.type === "loan" ? b.balance.remainingBalanceMinor : -1;
        if (balB !== balA) return balB - balA;
      }
      const dateA = new Date(a.createdAt).getTime();
      const dateB = new Date(b.createdAt).getTime();
      return sortOrder === "oldest" ? dateA - dateB : dateB - dateA;
    });
  }, [allDirectoryItems, filterStatus, searchQuery, sortOrder]);

  const handleDeleteLoan = useCallback(
    async (loan: Loan) => {
      try {
        await loanHelper.softDelete(db, loan.id);
        await loadData();
      } catch (err) {
        console.error("Failed to delete loan:", err);
      }
    },
    [db, loadData],
  );

  const handleDeleteBorrower = useCallback(
    async (borrower: Borrower) => {
      try {
        await borrowerHelper.softDelete(db, borrower.id);
        await loadData();
      } catch (err) {
        console.error("Failed to delete borrower:", err);
      }
    },
    [db, loadData],
  );

  const confirmDeleteLoan = useCallback((loan: Loan, borrowerName: string) => {
    setPendingDelete({ kind: "loan", loan, borrowerName });
  }, []);

  const confirmDeleteBorrower = useCallback((borrower: Borrower) => {
    setPendingDelete({ kind: "borrower", borrower });
  }, []);

  const handleConfirmDelete = useCallback(async () => {
    if (!pendingDelete || isDeleting) return;
    setIsDeleting(true);
    try {
      if (pendingDelete.kind === "loan") {
        await handleDeleteLoan(pendingDelete.loan);
      } else {
        await handleDeleteBorrower(pendingDelete.borrower);
      }
      setPendingDelete(null);
    } finally {
      setIsDeleting(false);
    }
  }, [pendingDelete, isDeleting, handleDeleteLoan, handleDeleteBorrower]);

  const handleOpenDetail = useCallback((loan: Loan) => {
    setSelectedLoanForDetail(loan);
    setIsDetailModalVisible(true);
  }, []);

  const handleOpenBorrowerDetail = useCallback((borrower: Borrower) => {
    setSelectedBorrowerForDetail(borrower);
    setIsBorrowerDetailVisible(true);
  }, []);

  const handleOpenPay = useCallback((loan: Loan) => {
    setSelectedLoanForPay(loan);
    setIsPayModalVisible(true);
  }, []);

  const handleEditBorrower = useCallback((borrower: Borrower) => {
    setEditingBorrower(borrower);
    setIsBorrowerModalVisible(true);
  }, []);

  const handleCreateLoan = useCallback((borrower: Borrower) => {
    setSelectedBorrowerForLoan(borrower);
    setIsLoanModalVisible(true);
  }, []);

  const renderItem = useCallback(
    ({ item }: ListRenderItemInfo<DirectoryItem>) => {
      if (item.type === "borrower_only") {
        return (
          <BorrowerOnlyCard
            item={item}
            onOpenDetail={handleOpenBorrowerDetail}
            onEdit={handleEditBorrower}
            onDelete={confirmDeleteBorrower}
            onCreateLoan={handleCreateLoan}
          />
        );
      }

      return (
        <LoanCard
          item={item}
          onOpenDetail={handleOpenDetail}
          onOpenBorrowerDetail={handleOpenBorrowerDetail}
          onEditBorrower={handleEditBorrower}
          onDeleteLoan={confirmDeleteLoan}
          onOpenPay={handleOpenPay}
        />
      );
    },
    [
      handleOpenBorrowerDetail,
      handleEditBorrower,
      confirmDeleteBorrower,
      handleCreateLoan,
      handleOpenDetail,
      confirmDeleteLoan,
      handleOpenPay,
    ],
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
        {/* Header */}
        <View className="flex-row justify-between items-center px-4 pt-3 pb-2">
          <Text className="text-2xl font-black text-forest-900 tracking-tight">
            {t("borrowers.title")}
          </Text>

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
            <Ionicons
              name="settings-outline"
              size={19}
              color={Colors.light.primaryDark}
            />
          </Pressable>
        </View>

        {/* Main List */}
        <KeyboardAvoidingView
          behavior="padding"
          keyboardVerticalOffset={Platform.OS === "ios" ? 12 : 0}
          className="flex-1"
        >
          <FlatList
            data={sortedAndFilteredItems}
            keyExtractor={(item) => item.id}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
          ListHeaderComponent={
            <View className="mb-2 gap-3">
              {/* Ledger Summary Hero Card */}
              <View
                style={styles.heroCard}
                className="rounded-3xl bg-forest-900 overflow-hidden relative"
              >
                {/* Crisp Passbook Geometric Backdrop */}
                <View style={StyleSheet.absoluteFill} pointerEvents="none">
                  <Svg
                    width="100%"
                    height="100%"
                    viewBox="0 0 360 144"
                    preserveAspectRatio="xMaxYMid slice"
                  >
                    <Path
                      d="M232 -20 C272 28, 304 54, 372 72 L372 -20 Z"
                      fill="#287A63"
                      fillOpacity={0.36}
                    />
                    <Circle
                      cx="322"
                      cy="26"
                      r="74"
                      fill="none"
                      stroke="#A8DCC5"
                      strokeWidth="1"
                      strokeOpacity={0.14}
                    />
                    <Circle
                      cx="322"
                      cy="26"
                      r="108"
                      fill="none"
                      stroke="#A8DCC5"
                      strokeWidth="1"
                      strokeOpacity={0.08}
                    />
                  </Svg>
                </View>

                <View className="p-4 gap-3.5">
                  <View className="gap-1">
                    <View className="flex-row items-center justify-between gap-2">
                      <Text
                        numberOfLines={1}
                        className="flex-1 min-w-0 text-mint/85 text-xs font-semibold"
                      >
                        {t("borrowers.remainingBalance")}
                      </Text>

                      <View
                        className={`px-2.5 py-1 rounded-full border flex-row items-center gap-1.5 shrink-0 ${
                          overdueDebtsCount > 0
                            ? "bg-amber-500/15 border-amber-400/35"
                            : "bg-white/10 border-white/15"
                        }`}
                      >
                        <View
                          className={`w-1.5 h-1.5 rounded-full ${
                            overdueDebtsCount > 0 ? "bg-amber-400" : "bg-frog"
                          }`}
                        />
                        <Text
                          style={{ fontVariant: ["tabular-nums"] }}
                          className={`text-[11px] font-bold ${
                            overdueDebtsCount > 0
                              ? "text-amber-300"
                              : "text-mint"
                          }`}
                        >
                          {overdueDebtsCount > 0
                            ? t("borrowers.overdueCount", {
                                count: overdueDebtsCount,
                              })
                            : t(
                                borrowers.length === 1
                                  ? "borrowers.borrowerOne"
                                  : "borrowers.borrowerMany",
                                { count: borrowers.length },
                              )}
                        </Text>
                      </View>
                    </View>

                    <View className="min-w-0">
                      <RollingNumber
                        value={totalOutstandingMinor}
                        className="text-white text-3xl font-black tracking-tight"
                      />
                    </View>
                  </View>

                  {/* Collection Progress Strip */}
                  <View className="gap-1.5">
                    <View className="h-1.5 rounded-full bg-white/15 overflow-hidden">
                      <View
                        className="h-full rounded-full bg-frog"
                        style={{ width: `${overallPercentRepaid}%` }}
                      />
                    </View>
                    <View className="flex-row items-center justify-between gap-2">
                      <View className="flex-1 min-w-0 flex-row items-baseline gap-1">
                        <Text
                          numberOfLines={1}
                          adjustsFontSizeToFit
                          minimumFontScale={0.78}
                          className="shrink text-[11px] font-medium text-mint/80"
                        >
                          {t("borrowers.collected")}
                        </Text>
                        <Text
                          numberOfLines={1}
                          adjustsFontSizeToFit
                          minimumFontScale={0.72}
                          style={{ fontVariant: ["tabular-nums"] }}
                          className="flex-1 min-w-0 text-[11px] font-bold text-white"
                        >
                          {formatPHP(totalCollectedMinor)}
                        </Text>
                      </View>
                      <Text
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.72}
                        style={{ fontVariant: ["tabular-nums"] }}
                        className="shrink min-w-0 max-w-[52%] text-right text-[11px] font-semibold text-mint/85"
                      >
                        {overdueDebtsCount > 0
                          ? t(
                              borrowers.length === 1
                                ? "borrowers.repaidSummaryOne"
                                : "borrowers.repaidSummaryMany",
                              {
                                percent: overallPercentRepaid,
                                count: borrowers.length,
                              },
                            )
                          : totalOwedAllMinor > 0
                            ? t("borrowers.percentOf", {
                                percent: overallPercentRepaid,
                                amount: formatPHP(totalOwedAllMinor),
                              })
                            : t("borrowers.noActiveLoans")}
                      </Text>
                    </View>
                  </View>
                </View>
              </View>

              {/* Search Bar + Sort Action */}
              <View className="flex-row items-center gap-2">
                <View className="flex-1 min-w-0 h-11 flex-row items-center px-3.5 rounded-xl bg-white border border-border shadow-xs">
                  <Ionicons
                    name="search"
                    size={17}
                    color={Colors.light.textSecondary}
                    style={{ marginRight: 8 }}
                  />
                  <TextInput
                    placeholder={t("borrowers.searchPlaceholder")}
                    placeholderTextColor={Colors.light.textSecondary}
                    value={searchQuery}
                    onChangeText={setSearchQuery}
                    className="flex-1 text-sm text-ink font-medium"
                    clearButtonMode="while-editing"
                  />
                  {searchQuery.length > 0 && (
                    <Pressable onPress={() => setSearchQuery("")} hitSlop={8}>
                      <Ionicons
                        name="close-circle"
                        size={17}
                        color={Colors.light.textSecondary}
                      />
                    </Pressable>
                  )}
                </View>

                {/* Sort Button */}
                <Pressable
                  onPress={() =>
                    setSortOrder((prev) => {
                      const nextIdx =
                        (SORT_CYCLE.indexOf(prev) + 1) % SORT_CYCLE.length;
                      return SORT_CYCLE[nextIdx];
                    })
                  }
                  className="h-11 min-w-[104px] px-3 shrink-0 rounded-xl bg-white border border-border shadow-xs flex-row items-center justify-center gap-1.5 active:bg-slate-50"
                  accessibilityRole="button"
                  accessibilityLabel={`Sort by ${SORT_LABELS[sortOrder]}`}
                >
                  <Ionicons
                    name="swap-vertical"
                    size={15}
                    color={Colors.light.primaryDark}
                  />
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.85}
                    className="text-xs font-extrabold text-forest-900"
                  >
                    {SORT_LABELS[sortOrder]}
                  </Text>
                </Pressable>
              </View>

              {/* Filter Chips Row (Scrollable on 320px, Full-Width on Larger Phones) */}
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 6, flexGrow: 1 }}
              >
                {[
                  {
                    key: "all" as const,
                    label: t("borrowers.filterAll"),
                    count: loansData.length,
                    isAlert: false,
                  },
                  {
                    key: "active" as const,
                    label: t("borrowers.filterActive"),
                    count: activeDebtsCount,
                    isAlert: false,
                  },
                  {
                    key: "overdue" as const,
                    label: t("borrowers.filterOverdue"),
                    count: overdueDebtsCount,
                    isAlert: overdueDebtsCount > 0,
                  },
                  {
                    key: "paid" as const,
                    label: t("borrowers.filterSettled"),
                    count: null,
                    isAlert: false,
                  },
                ].map((chip) => {
                  const isSelected = filterStatus === chip.key;
                  return (
                    <Pressable
                      key={chip.key}
                      onPress={() => setFilterStatus(chip.key)}
                      style={[
                        styles.filterChip,
                        isSelected
                          ? styles.chipSelected
                          : chip.isAlert
                            ? styles.chipAlert
                            : styles.chipDefault,
                      ]}
                    >
                      <Text
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.78}
                        maxFontSizeMultiplier={1.15}
                        style={[
                          styles.chipText,
                          isSelected
                            ? styles.chipTextSelected
                            : chip.isAlert
                              ? styles.chipTextAlert
                              : styles.chipTextDefault,
                        ]}
                      >
                        {chip.label}
                      </Text>

                      {chip.count !== null && chip.count > 0 && (
                        <View
                          style={[
                            styles.badge,
                            isSelected
                              ? styles.badgeSelected
                              : chip.isAlert
                                ? styles.badgeAlert
                                : styles.badgeDefault,
                          ]}
                        >
                          <Text
                            maxFontSizeMultiplier={1.15}
                            style={[
                              styles.badgeText,
                              isSelected
                                ? styles.badgeTextSelected
                                : chip.isAlert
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
            </View>
          }
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              tintColor={Colors.light.primary}
              colors={[Colors.light.primary]}
              enabled={
                !isBorrowerModalVisible &&
                !isDetailModalVisible &&
                !isBorrowerDetailVisible &&
                !isPayModalVisible
              }
            />
          }
          contentContainerStyle={{
            paddingHorizontal: 16,
            paddingTop: 6,
            paddingBottom: Math.max(insets.bottom, 12) + 108,
            gap: 12,
          }}
          ListEmptyComponent={
            isLoading ? (
              <View className="gap-3">
                {[0, 1, 2].map((idx) => (
                  <View
                    key={idx}
                    className="rounded-2xl bg-white border overflow-hidden"
                    style={{ borderColor: "#B8DFC5" }}
                  >
                    <View className="px-4 pt-3.5 pb-3 gap-2.5">
                      <View className="gap-1.5">
                        <View className="h-4 w-40 rounded-md bg-mint/50" />
                        <View className="h-3 w-48 rounded-md bg-slate-200/80" />
                      </View>
                      <View className="h-5 w-24 rounded-full bg-mint/40" />
                    </View>
                    <View
                      className="px-4 py-3.5 border-t gap-3"
                      style={{
                        backgroundColor: "#F1FAF4",
                        borderTopColor: "#D5ECDD",
                      }}
                    >
                      <View className="h-7 w-36 rounded-md bg-mint/50" />
                      <View className="h-2 w-full rounded-full bg-mint/40" />
                      <View className="h-12 w-full rounded-xl bg-mint/55" />
                    </View>
                  </View>
                ))}
              </View>
            ) : (
              <View className="items-center justify-center py-16 px-4">
                <View className="mb-2">
                  <Frog
                    mood={searchQuery ? "searchEmpty" : "borrower"}
                    size={110}
                  />
                </View>
                <Text className="text-base font-bold text-forest-900 mb-1">
                  {searchQuery
                    ? t("borrowers.emptySearchTitle")
                    : t("borrowers.emptyTitle")}
                </Text>
                <Text className="text-xs text-slate text-center leading-5 max-w-[260px] mb-5">
                  {searchQuery
                    ? t("borrowers.emptySearchBody")
                    : t("borrowers.emptyBody")}
                </Text>
                {!searchQuery && (
                  <Pressable
                    className="py-3 px-5 rounded-full bg-bai active:opacity-90"
                    onPress={() => {
                      setEditingBorrower(null);
                      setIsBorrowerModalVisible(true);
                    }}
                  >
                    <Text className="text-white font-bold text-sm">
                      {t("borrowers.addFirstBorrower")}
                    </Text>
                  </Pressable>
                )}
              </View>
            )
          }
          renderItem={renderItem}
          />
        </KeyboardAvoidingView>

        {/* Add / Edit Borrower Modal */}
        {isBorrowerModalVisible && (
          <BorrowerFormModal
            visible={isBorrowerModalVisible}
            editingBorrower={editingBorrower}
            onClose={() => {
              setIsBorrowerModalVisible(false);
              setEditingBorrower(null);
              loadData();
            }}
            onSuccess={() => loadData()}
            onAddTransaction={(borrower) => {
              setBorrowers((prev) =>
                prev.some((b) => b.id === borrower.id)
                  ? prev
                  : [borrower, ...prev],
              );
              setSelectedBorrowerForLoan(borrower);
              setIsLoanModalVisible(true);
            }}
            onDelete={() => loadData()}
          />
        )}

        {/* Create Loan Modal */}
        {isLoanModalVisible && (
          <LoanFormModal
            visible={isLoanModalVisible}
            borrowers={borrowers}
            initialBorrowerId={selectedBorrowerForLoan?.id}
            onClose={() => {
              setIsLoanModalVisible(false);
              setSelectedBorrowerForLoan(null);
              loadData();
            }}
            onSuccess={() => loadData()}
            onAddBorrowerPress={() => {
              setIsLoanModalVisible(false);
              setEditingBorrower(null);
              setIsBorrowerModalVisible(true);
            }}
          />
        )}

        {/* Loan Detail Modal */}
        {isDetailModalVisible && (
          <LoanDetailModal
            visible={isDetailModalVisible}
            onClose={() => {
              setIsDetailModalVisible(false);
              loadData();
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

        {/* Borrower Full Detail Modal */}
        {isBorrowerDetailVisible && (
          <BorrowerDetailModal
            visible={isBorrowerDetailVisible}
            onClose={() => {
              setIsBorrowerDetailVisible(false);
              setSelectedBorrowerForDetail(null);
              loadData();
            }}
            borrower={
              selectedBorrowerForDetail
                ? borrowerMap.get(selectedBorrowerForDetail.id) ||
                  selectedBorrowerForDetail
                : null
            }
            loans={loans}
            payments={payments}
            onEditBorrower={(borrower) => {
              setIsBorrowerDetailVisible(false);
              setEditingBorrower(borrower);
              setIsBorrowerModalVisible(true);
            }}
            onCreateLoan={(borrower) => {
              setIsBorrowerDetailVisible(false);
              setSelectedBorrowerForLoan(borrower);
              setIsLoanModalVisible(true);
            }}
            onSelectLoan={(loan) => {
              setIsBorrowerDetailVisible(false);
              handleOpenDetail(loan);
            }}
          />
        )}

        {/* Payment Form Modal */}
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
              loadData();
            }}
            onSuccess={() => loadData()}
          />
        )}

        {/* Branded Delete Confirmation Modal */}
        <ConfirmModal
          visible={pendingDelete !== null}
          title={
            pendingDelete?.kind === "loan"
              ? t("borrowers.deleteLoanTitle")
              : t("borrowers.deleteBorrowerTitle")
          }
          message={
            pendingDelete?.kind === "loan"
              ? t("borrowers.deleteLoanMessage", {
                  amount: formatPHP(pendingDelete.loan.principal_minor),
                  name: pendingDelete.borrowerName,
                })
              : pendingDelete?.kind === "borrower"
                ? t("borrowers.deleteBorrowerMessage", {
                    name: pendingDelete.borrower.name,
                  })
                : ""
          }
          confirmText={
            pendingDelete?.kind === "loan"
              ? t("borrowers.deleteLoanConfirm")
              : t("borrowers.deleteBorrowerConfirm")
          }
          loading={isDeleting}
          onCancel={() => setPendingDelete(null)}
          onConfirm={handleConfirmDelete}
        />
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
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
    flexGrow: 1,
    flexShrink: 0,
    minHeight: 40,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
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
    flexShrink: 1,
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
    paddingVertical: 2,
    borderRadius: 9999,
    flexShrink: 0,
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
