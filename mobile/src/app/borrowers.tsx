import { memo, useState, useEffect, useCallback, useMemo } from "react";
import {
  View,
  Text,
  FlatList,
  TextInput,
  Pressable,
  RefreshControl,
  StyleSheet,
  Alert,
  type ListRenderItemInfo,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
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
import { getLocalDateString, parseLocalDate } from "@/services/date/dateUtils";
import { Frog } from "@/components/frog";
import { RollingNumber } from "@/components/rolling-number";
import {
  BorrowerFormModal,
  LoanFormModal,
  PaymentFormModal,
  LoanDetailModal,
  BorrowerDetailModal,
} from "@/components/forms";
import {
  CardActionMenu,
  type CardActionMenuItem,
} from "@/components/card-action-menu";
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

function getInitials(name?: string): string {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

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

function formatShortDate(dateStr?: string | null): string {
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

function formatInterestBadge(loan: Loan): string {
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

type LoanDirectoryItem = {
  type: "loan";
  id: string;
  loan: Loan;
  borrower: Borrower | undefined;
  balance: ReturnType<typeof calculateLoanBalance>;
  payments: Payment[];
  createdAt: string;
};

type BorrowerOnlyDirectoryItem = {
  type: "borrower_only";
  id: string;
  borrower: Borrower;
  createdAt: string;
};

type DirectoryItem = LoanDirectoryItem | BorrowerOnlyDirectoryItem;

function getDueBadge(dueDateStr: string | null) {
  if (!dueDateStr) return { text: "No due date", isOverdue: false };
  const today = parseLocalDate(getLocalDateString()).getTime();
  const due = parseLocalDate(dueDateStr).getTime();
  const diffDays = Math.round((due - today) / (1000 * 60 * 60 * 24));
  if (diffDays < 0) {
    return { text: `${Math.abs(diffDays)}d overdue`, isOverdue: true };
  } else if (diffDays === 0) {
    return { text: "Due today!", isOverdue: false };
  } else {
    return { text: `Due in ${diffDays}d`, isOverdue: false };
  }
}

function getOverdueBucket(item: DirectoryItem): number {
  if (item.type === "borrower_only") return 2;
  if (item.balance.isPaid) return 3;
  return item.loan.due_date ? 0 : 1;
}

const BorrowerOnlyCard = memo(function BorrowerOnlyCard({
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
  const { borrower } = item;
  const initials = getInitials(borrower.name);
  const metaParts = [borrower.phone, borrower.address].filter(Boolean);

  const menuItems = useMemo<CardActionMenuItem[]>(
    () => [
      {
        key: "details",
        label: "View Full Details",
        icon: "person-outline",
        onPress: () => onOpenDetail(borrower),
      },
      {
        key: "edit",
        label: "Edit Borrower",
        icon: "create-outline",
        onPress: () => onEdit(borrower),
      },
      {
        key: "delete",
        label: "Delete",
        icon: "trash-outline",
        destructive: true,
        onPress: () => onDelete(borrower),
      },
    ],
    [borrower, onOpenDetail, onEdit, onDelete],
  );

  return (
    <Pressable
      onPress={() => onOpenDetail(borrower)}
      accessibilityRole="button"
      accessibilityLabel={`View borrower details for ${borrower.name}`}
      className="rounded-2xl p-4 bg-white border border-border shadow-xs gap-3 relative overflow-hidden active:opacity-95"
    >
      {/* Top-Right: Sticking Status Badge + ⋮ Menu */}
      <View className="absolute top-0 right-1 flex-row items-start gap-0.5">
        <View className="px-3 py-1 rounded-b-2xl bg-mint/45 border-b border-x border-border flex-row items-center gap-1.5">
          <Ionicons name="person" size={12} color={Colors.light.primaryDark} />
          <Text className="text-[11px] font-extrabold text-forest-900 uppercase tracking-wide">
            No Loan Yet
          </Text>
        </View>
        <CardActionMenu
          items={menuItems}
          accessibilityLabel={`More actions for ${borrower.name}`}
        />
      </View>

      <View className="flex-row items-center gap-3 mt-3 pr-9">
        <View className="w-11 h-11 rounded-full bg-mint/40 border border-border items-center justify-center shrink-0">
          <Text className="text-sm font-black text-forest-900">{initials}</Text>
        </View>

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
              ? metaParts.join(" • ")
              : "Registered borrower"}
          </Text>
        </View>
      </View>

      <Pressable
        className="py-2.5 px-4 rounded-xl bg-forest-900 flex-row items-center justify-center gap-2 active:opacity-90"
        onPress={(e) => {
          e.stopPropagation();
          onCreateLoan(borrower);
        }}
        accessibilityRole="button"
        accessibilityLabel={`Create loan for ${borrower.name}`}
      >
        <Ionicons
          name="add-circle-outline"
          size={16}
          color={Colors.light.card}
        />
        <Text className="text-white text-xs font-extrabold tracking-wide uppercase">
          Create Loan
        </Text>
      </Pressable>
    </Pressable>
  );
});

const LoanCard = memo(function LoanCard({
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
  const { loan, borrower, balance } = item;
  const isPaid = balance.isPaid;
  const percentPaid =
    balance.totalOwedMinor > 0
      ? Math.min(
          100,
          Math.round((balance.totalPaidMinor / balance.totalOwedMinor) * 100),
        )
      : 100;
  const dueInfo = getDueBadge(loan.due_date);
  const borrowerName = borrower?.name || "Unknown Borrower";
  const initials = getInitials(borrowerName);
  const interestBadge = formatInterestBadge(loan);

  const menuItems = useMemo<CardActionMenuItem[]>(
    () => [
      ...(borrower
        ? [
            {
              key: "details",
              label: "View Full Details",
              icon: "person-outline" as const,
              onPress: () => onOpenBorrowerDetail(borrower),
            },
            {
              key: "edit",
              label: "Edit Borrower",
              icon: "create-outline" as const,
              onPress: () => onEditBorrower(borrower),
            },
          ]
        : []),
      {
        key: "delete",
        label: "Delete Loan",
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
    ],
  );

  return (
    <Pressable
      onPress={() => onOpenDetail(loan)}
      accessibilityRole="button"
      accessibilityLabel={`View loan details for ${borrowerName}`}
      className={`rounded-2xl p-4 border shadow-xs gap-3 relative overflow-hidden active:opacity-95 ${
        isPaid ? "bg-white/85 border-border/80" : "bg-white border-border"
      }`}
    >
      {/* Top-Right: Sticking Status Badge + ⋮ Menu */}
      <View className="absolute top-0 right-1 flex-row items-start gap-0.5">
        {isPaid ? (
          <View className="px-3 py-1 rounded-b-2xl bg-emerald-100 border-b border-x border-emerald-300 flex-row items-center gap-1.5">
            <Ionicons
              name="checkmark-circle"
              size={13}
              color={Colors.light.success}
            />
            <Text className="text-[11px] font-black text-emerald-900 uppercase tracking-wide">
              Settled
            </Text>
          </View>
        ) : balance.isOverdue ? (
          <View className="px-3 py-1 rounded-b-2xl bg-red-100 border-b border-x border-red-300 flex-row items-center gap-1.5">
            <Ionicons
              name="alert-circle"
              size={13}
              color={Colors.light.danger}
            />
            <Text className="text-[11px] font-black text-red-900 uppercase tracking-wide">
              {dueInfo.text}
            </Text>
          </View>
        ) : (
          <View className="px-3 py-1 rounded-b-2xl bg-mint/50 border-b border-x border-border flex-row items-center gap-1.5">
            <Ionicons
              name="time-outline"
              size={13}
              color={Colors.light.primaryDark}
            />
            <Text className="text-[11px] font-extrabold text-forest-900 uppercase tracking-wide">
              {dueInfo.text}
            </Text>
          </View>
        )}

        <CardActionMenu
          items={menuItems}
          accessibilityLabel={`More actions for ${borrowerName}`}
        />
      </View>

      {/* Zone 1: Borrower Identity (clears top sticking badge without clipping long names) */}
      <View className="flex-row items-center gap-3 mt-3 pr-9">
        <View
          className="w-11 h-11 rounded-full items-center justify-center border shrink-0"
          style={{
            backgroundColor: balance.isOverdue
              ? "#FEF2F2"
              : isPaid
                ? "#ECFDF5"
                : "rgba(205, 245, 216, 0.4)",
            borderColor: balance.isOverdue
              ? "#FECACA"
              : isPaid
                ? "#A7F3D0"
                : "#D4E8DC",
          }}
        >
          <Text
            className={`text-sm font-black ${
              balance.isOverdue
                ? "text-danger"
                : isPaid
                  ? "text-emerald-800"
                  : "text-forest-900"
            }`}
          >
            {initials}
          </Text>
        </View>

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
            Lent {formatShortDate(loan.loan_date)}
            {loan.due_date ? `  •  Due ${formatShortDate(loan.due_date)}` : ""}
          </Text>
        </View>
      </View>

      {/* Zone 2: Flat Financial Summary */}
      <View className="pt-3 border-t border-slate-100 gap-2.5">
        <View className="flex-row items-center justify-between gap-2">
          <View className="flex-1">
            <Text
              numberOfLines={1}
              className="text-[11px] font-semibold text-slate"
            >
              {isPaid ? "Total Paid" : "Remaining Balance"} ·{" "}
              <Text className="font-bold text-forest-900">{interestBadge}</Text>
            </Text>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.75}
              style={{ fontVariant: ["tabular-nums"] }}
              className={`text-2xl font-black tracking-tight mt-0.5 ${
                balance.isOverdue
                  ? "text-danger"
                  : isPaid
                    ? "text-emerald-700"
                    : "text-forest-900"
              }`}
            >
              {formatPHP(
                isPaid ? balance.totalOwedMinor : balance.remainingBalanceMinor,
              )}
            </Text>
          </View>

          {isPaid ? (
            <View
              pointerEvents="none"
              style={styles.paidStampBox}
              className="shrink-0"
            >
              <Text style={styles.paidStampTitle}>PAID</Text>
              <Text style={styles.paidStampSub}>FULLY SETTLED</Text>
            </View>
          ) : (
            <View className="items-end shrink-0">
              <Text className="text-[11px] font-semibold text-slate">
                Total Owed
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

        {/* Progress Track (active loans only) */}
        {!isPaid && (
          <View className="gap-1">
            <View className="h-1.5 rounded-full bg-slate-200 overflow-hidden">
              <View
                className={`h-full rounded-full ${
                  balance.isOverdue ? "bg-amber-500" : "bg-bai"
                }`}
                style={{ width: `${percentPaid}%` }}
              />
            </View>
            <View className="flex-row justify-between items-center">
              <Text
                style={{ fontVariant: ["tabular-nums"] }}
                className="text-xs font-medium text-slate"
              >
                Paid{" "}
                <Text className="font-bold text-ink">
                  {formatPHP(balance.totalPaidMinor)}
                </Text>
              </Text>
              <Text
                style={{ fontVariant: ["tabular-nums"] }}
                className="text-xs font-bold text-bai"
              >
                {percentPaid}%
              </Text>
            </View>
          </View>
        )}
      </View>

      {/* Zone 3: Single Primary Action (unpaid loans only; tap card for details) */}
      {!isPaid && (
        <Pressable
          className="py-2.5 rounded-xl bg-bai flex-row items-center justify-center gap-1.5 active:opacity-90"
          onPress={(e) => {
            e.stopPropagation();
            onOpenPay(loan);
          }}
          accessibilityRole="button"
          accessibilityLabel={`Record payment for ${borrowerName}`}
        >
          <Ionicons name="cash-outline" size={16} color={Colors.light.card} />
          <Text className="text-xs font-extrabold text-white">
            Record Payment
          </Text>
        </Pressable>
      )}
    </Pressable>
  );
});

export default function BorrowersScreen() {
  const navigation = useNavigation<any>();
  const router = useRouter();
  const db = useSQLiteContext();
  const params = useLocalSearchParams<{ action?: string; t?: string }>();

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

  useEffect(() => {
    if (params.action === "new_borrower") {
      setEditingBorrower(null);
      setIsBorrowerModalVisible(true);
    }
  }, [params.action, params.t]);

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
    } catch (err) {
      console.error("Failed to load borrower directory data:", err);
    } finally {
      setIsLoading(false);
    }
  }, [db]);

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

  const confirmDeleteLoan = useCallback(
    (loan: Loan, borrowerName: string) => {
      Alert.alert(
        "Delete Loan",
        `Remove this loan record for ${borrowerName}? This cannot be undone.`,
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Delete",
            style: "destructive",
            onPress: () => handleDeleteLoan(loan),
          },
        ],
      );
    },
    [handleDeleteLoan],
  );

  const confirmDeleteBorrower = useCallback(
    (borrower: Borrower) => {
      Alert.alert(
        "Delete Borrower",
        `Remove ${borrower.name} from your borrowers list?`,
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Delete",
            style: "destructive",
            onPress: () => handleDeleteBorrower(borrower),
          },
        ],
      );
    },
    [handleDeleteBorrower],
  );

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
            Borrowers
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
            accessibilityLabel="Settings"
          >
            <Ionicons
              name="settings-outline"
              size={19}
              color={Colors.light.primaryDark}
            />
          </Pressable>
        </View>

        {/* Main List */}
        <FlatList
          data={sortedAndFilteredItems}
          keyExtractor={(item) => item.id}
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
                  <View className="flex-row items-start justify-between gap-3">
                    <View className="flex-1">
                      <Text className="text-mint/85 text-xs font-semibold">
                        Remaining Balance
                      </Text>
                      <RollingNumber
                        value={totalOutstandingMinor}
                        className="text-white text-3xl font-black tracking-tight mt-0.5"
                      />
                    </View>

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
                          ? `${overdueDebtsCount} overdue`
                          : `${borrowers.length} ${borrowers.length === 1 ? "borrower" : "borrowers"}`}
                      </Text>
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
                      <Text
                        numberOfLines={1}
                        style={{ fontVariant: ["tabular-nums"] }}
                        className="text-[11px] font-medium text-mint/80"
                      >
                        Collected{" "}
                        <Text className="font-bold text-white">
                          {formatPHP(totalCollectedMinor)}
                        </Text>
                      </Text>
                      <Text
                        numberOfLines={1}
                        style={{ fontVariant: ["tabular-nums"] }}
                        className="text-[11px] font-semibold text-mint/85"
                      >
                        {overdueDebtsCount > 0
                          ? `${overallPercentRepaid}% repaid · ${borrowers.length} ${borrowers.length === 1 ? "borrower" : "borrowers"}`
                          : totalOwedAllMinor > 0
                            ? `${overallPercentRepaid}% of ${formatPHP(totalOwedAllMinor)}`
                            : "No active loans"}
                      </Text>
                    </View>
                  </View>
                </View>
              </View>

              {/* Search Bar + Sort Action (Matched Height, Fixed Sort Width) */}
              <View className="flex-row items-center gap-2">
                <View className="flex-1 h-11 flex-row items-center px-3.5 rounded-xl bg-white border border-border shadow-xs">
                  <Ionicons
                    name="search"
                    size={17}
                    color={Colors.light.textSecondary}
                    style={{ marginRight: 8 }}
                  />
                  <TextInput
                    placeholder="Search name, phone, notes..."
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

                {/* Sort Button (Fixed 108px width so size never jumps on cycle) */}
                <Pressable
                  onPress={() =>
                    setSortOrder((prev) => {
                      const nextIdx =
                        (SORT_CYCLE.indexOf(prev) + 1) % SORT_CYCLE.length;
                      return SORT_CYCLE[nextIdx];
                    })
                  }
                  className="h-11 w-[108px] rounded-xl bg-white border border-border shadow-xs flex-row items-center justify-center gap-1.5 active:bg-slate-50"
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
                    className="text-xs font-extrabold text-forest-900"
                  >
                    {SORT_LABELS[sortOrder]}
                  </Text>
                </Pressable>
              </View>

              {/* Equal-Width Filter Chips Row (Fill Full Width) */}
              <View className="flex-row items-center gap-1.5">
                {[
                  {
                    key: "all" as const,
                    label: "All",
                    count: loansData.length,
                    isAlert: false,
                  },
                  {
                    key: "active" as const,
                    label: "Active",
                    count: activeDebtsCount,
                    isAlert: false,
                  },
                  {
                    key: "overdue" as const,
                    label: "Overdue",
                    count: overdueDebtsCount,
                    isAlert: overdueDebtsCount > 0,
                  },
                  {
                    key: "paid" as const,
                    label: "Settled",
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
              </View>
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
            paddingBottom: 100,
            gap: 12,
          }}
          ListEmptyComponent={
            isLoading ? (
              <View className="gap-3">
                {[0, 1, 2].map((idx) => (
                  <View
                    key={idx}
                    className="rounded-2xl p-4 bg-white/80 border border-border/70 gap-3"
                  >
                    <View className="flex-row items-center gap-3">
                      <View className="w-11 h-11 rounded-full bg-mint/40" />
                      <View className="flex-1 gap-2">
                        <View className="h-4 w-36 rounded-md bg-mint/45" />
                        <View className="h-3 w-48 rounded-md bg-slate-200/80" />
                      </View>
                    </View>
                    <View className="pt-3 border-t border-slate-100 gap-2">
                      <View className="h-6 w-32 rounded-md bg-mint/40" />
                      <View className="h-1.5 w-full rounded-full bg-slate-200/70" />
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
                    ? "No matching records found"
                    : "No debt records yet"}
                </Text>
                <Text className="text-xs text-slate text-center leading-5 max-w-[260px] mb-5">
                  {searchQuery
                    ? "Try adjusting your search terms or filter tab."
                    : "Start recording borrowers and their loans to track repayment progress."}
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
                      + Add First Borrower
                    </Text>
                  </Pressable>
                )}
              </View>
            )
          }
          renderItem={renderItem}
        />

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
    flex: 1,
    height: 40,
    paddingHorizontal: 6,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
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
    paddingVertical: 2,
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
