import { useState, useEffect, useCallback, useRef } from "react";
import {
  View,
  Text,
  ScrollView,
  Pressable,
  Alert,
  ActivityIndicator,
  StyleSheet,
  TextInput,
  Modal,
  KeyboardAvoidingView,
  Platform,
  Switch,
  Linking,
  AppState,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useSQLiteContext } from "expo-sqlite";
import Constants from "expo-constants";
import { Ionicons } from "@expo/vector-icons";
import { borrowerHelper } from "@/db-helpers/borrowers";
import { loanHelper } from "@/db-helpers/loans";
import { paymentHelper } from "@/db-helpers/payments";
import { useRouter, useFocusEffect } from "expo-router";
import { useAuth } from "@/contexts/auth-context";
import { LANGUAGE_OPTIONS, useLanguage } from "@/i18n";
import { Frog } from "@/components/frog";
import { ConfirmModal } from "@/components/confirm-modal";
import { syncStateHelper } from "@/services/sync/syncService";
import { seedSampleData } from "@/services/demo/seedSampleData";
import { notificationDbHelper } from "@/db-helpers/notifications";
import {
  DEFAULT_NOTIFICATION_PREFS,
  getNotificationPermissionStatus,
  getNotificationPreferences,
  isNotificationsSupported,
  reconcileNotifications,
  requestNotificationPermissions,
  sendGroupedTestNotifications,
  updateNotificationPreferences,
  type NotificationPreferences,
  type PermissionSummary,
} from "@/services/notifications/notificationService";
import {
  exportBackupJSON,
  exportLoansCSV,
  parseBackupJSON,
  restoreBackupData,
  clearLocalDatabase,
} from "@/handlers/SettingsHandler";
import DashboardBg from "@/assets/images/DASHBOARD_BG.svg";
import PautangBaiLogo from "@/assets/images/PAUTANGBAI_LOGO.svg";

type InterestTypePref =
  | "none"
  | "percentage_monthly"
  | "fixed_amount"
  | "percentage_weekly";
type TermDaysPref = "none" | "15" | "30" | "60";

export default function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const db = useSQLiteContext();
  const { user, isLoggedIn, isGuest, logout } = useAuth();
  const { language, setLanguage, t } = useLanguage();

  const [stats, setStats] = useState({ borrowers: 0, loans: 0, payments: 0 });
  const [isSeeding, setIsSeeding] = useState(false);
  const [saveIndicator, setSaveIndicator] = useState(false);

  // Lending default preferences
  const [defaultInterestType, setDefaultInterestType] =
    useState<InterestTypePref>("none");
  const [defaultRate, setDefaultRate] = useState("5");
  const [defaultDueDays, setDefaultDueDays] = useState<TermDaysPref>("30");

  // Offline notification preferences
  const [notifPrefs, setNotifPrefs] = useState<NotificationPreferences>(
    DEFAULT_NOTIFICATION_PREFS,
  );
  const [notifPermission, setNotifPermission] = useState<PermissionSummary>({
    granted: false,
    canAskAgain: true,
    status: "unsupported",
  });
  const [scheduledNotifCount, setScheduledNotifCount] = useState(0);
  const [isSendingTestNotif, setIsSendingTestNotif] = useState(false);
  const isUpdatingNotifRef = useRef(false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Restore Modal State
  const [isRestoreModalVisible, setIsRestoreModalVisible] = useState(false);
  const [restoreJsonInput, setRestoreJsonInput] = useState("");
  const [isRestoring, setIsRestoring] = useState(false);

  // Clear Local Data Confirm Modal State
  const [isClearConfirmOpen, setIsClearConfirmOpen] = useState(false);
  const [isClearing, setIsClearing] = useState(false);

  const loadStatsAndPreferences = useCallback(async () => {
    try {
      const [
        b,
        l,
        p,
        savedType,
        savedRate,
        savedDueDays,
        loadedNotifPrefs,
        permSummary,
        scheduledRows,
      ] = await Promise.all([
        borrowerHelper.getAll(db),
        loanHelper.getAll(db),
        paymentHelper.getAll(db),
        syncStateHelper.get(db, "pref_default_interest_type"),
        syncStateHelper.get(db, "pref_default_interest_rate"),
        syncStateHelper.get(db, "pref_default_due_days"),
        getNotificationPreferences(db),
        getNotificationPermissionStatus(),
        notificationDbHelper.getScheduled(db),
      ]);

      setStats({ borrowers: b.length, loans: l.length, payments: p.length });

      if (savedType) setDefaultInterestType(savedType as InterestTypePref);
      if (savedRate) setDefaultRate(savedRate);
      if (savedDueDays) setDefaultDueDays(savedDueDays as TermDaysPref);
      setNotifPrefs(loadedNotifPrefs);
      setNotifPermission(permSummary);
      setScheduledNotifCount(scheduledRows.length);
    } catch (err) {
      console.error("Failed to load settings data:", err);
    }
  }, [db]);

  useEffect(() => {
    loadStatsAndPreferences();
  }, [loadStatsAndPreferences]);

  useFocusEffect(
    useCallback(() => {
      loadStatsAndPreferences();
      return () => {
        setIsRestoreModalVisible(false);
        setIsClearConfirmOpen(false);
      };
    }, [loadStatsAndPreferences]),
  );

  // Refresh permission banner & schedule count when user returns from OS notification settings
  useEffect(() => {
    if (!isNotificationsSupported()) return;
    const sub = AppState.addEventListener("change", (nextState) => {
      if (nextState !== "active") return;
      void (async () => {
        try {
          const perm = await getNotificationPermissionStatus();
          setNotifPermission(perm);
          if (perm.granted) {
            const count = await reconcileNotifications(db);
            setScheduledNotifCount(count);
          }
        } catch (err) {
          console.warn("Failed to refresh notification permission on resume:", err);
        }
      })();
    });
    return () => {
      sub.remove();
    };
  }, [db]);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
      }
    };
  }, []);

  const triggerSaveFeedback = () => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    setSaveIndicator(true);
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null;
      setSaveIndicator(false);
    }, 1500);
  };

  const handleUpdateInterestType = async (type: InterestTypePref) => {
    setDefaultInterestType(type);
    await syncStateHelper.set(db, "pref_default_interest_type", type);
    triggerSaveFeedback();
  };

  const handleUpdateRate = async (rate: string) => {
    const cleanRate = rate.replace(/[^0-9.]/g, "");
    setDefaultRate(cleanRate);
    await syncStateHelper.set(db, "pref_default_interest_rate", cleanRate);
    triggerSaveFeedback();
  };

  const handleUpdateDueDays = async (days: TermDaysPref) => {
    setDefaultDueDays(days);
    await syncStateHelper.set(db, "pref_default_due_days", days);
    triggerSaveFeedback();
  };

  const handleToggleNotifications = async (nextEnabled: boolean) => {
    if (isUpdatingNotifRef.current) return;
    isUpdatingNotifRef.current = true;
    const previousPrefs = notifPrefs;
    setNotifPrefs((prev) => ({ ...prev, enabled: nextEnabled }));

    try {
      if (nextEnabled && isNotificationsSupported()) {
        const perm = await requestNotificationPermissions();
        setNotifPermission(perm);
        if (!perm.granted) {
          setNotifPrefs(previousPrefs);
          Alert.alert(
            "Reminders Permission Needed",
            perm.canAskAgain
              ? "Allow notifications so PautangBai can remind you about upcoming and overdue payments offline."
              : "Notifications are turned off for PautangBai in device settings. Open system settings to enable them.",
            perm.canAskAgain
              ? [{ text: "OK" }]
              : [
                  { text: "Cancel", style: "cancel" },
                  {
                    text: "Open Settings",
                    onPress: () => {
                      void Linking.openSettings();
                    },
                  },
                ],
          );
          return;
        }
      }

      const updated = await updateNotificationPreferences(
        db,
        { enabled: nextEnabled },
        { skipDebounce: true },
      );
      setNotifPrefs(updated);
      const count = await reconcileNotifications(db);
      setScheduledNotifCount(count);
      triggerSaveFeedback();
    } catch (err) {
      console.error("Failed to toggle reminders:", err);
      setNotifPrefs(previousPrefs);
      Alert.alert("Error", "Could not update reminder settings. Please try again.");
    } finally {
      isUpdatingNotifRef.current = false;
    }
  };

  const handleUpdateNotifPrefs = async (
    partial: Partial<NotificationPreferences>,
  ) => {
    if (isUpdatingNotifRef.current) return;
    isUpdatingNotifRef.current = true;
    const previousPrefs = notifPrefs;
    setNotifPrefs((prev) => ({ ...prev, ...partial }));

    try {
      const updated = await updateNotificationPreferences(db, partial, {
        skipDebounce: true,
      });
      setNotifPrefs(updated);
      const count = await reconcileNotifications(db);
      setScheduledNotifCount(count);
      triggerSaveFeedback();
    } catch (err) {
      console.error("Failed to update reminder preferences:", err);
      setNotifPrefs(previousPrefs);
      Alert.alert("Error", "Could not save reminder preference.");
    } finally {
      isUpdatingNotifRef.current = false;
    }
  };

  const handleGrantNotifPermission = async () => {
    if (isUpdatingNotifRef.current) return;
    isUpdatingNotifRef.current = true;
    try {
      const perm = await requestNotificationPermissions();
      setNotifPermission(perm);
      if (perm.granted) {
        const count = await reconcileNotifications(db);
        setScheduledNotifCount(count);
        triggerSaveFeedback();
      } else if (!perm.canAskAgain) {
        void Linking.openSettings();
      }
    } catch (err) {
      console.error("Failed to request notification permission:", err);
      Alert.alert("Error", "Could not check notification permission.");
    } finally {
      isUpdatingNotifRef.current = false;
    }
  };

  const handleSendTestNotifications = async () => {
    if (isSendingTestNotif) return;
    setIsSendingTestNotif(true);
    try {
      const wasGranted = notifPermission.granted;
      const result = await sendGroupedTestNotifications(db);
      const perm = await getNotificationPermissionStatus();
      setNotifPermission(perm);
      if (perm.granted && !wasGranted) {
        const count = await reconcileNotifications(db);
        setScheduledNotifCount(count);
      }
      if (!result.ok) {
        Alert.alert(
          "Unable to Send Preview",
          result.reason || "Check notification permissions and try again.",
          !perm.canAskAgain && isNotificationsSupported()
            ? [
                { text: "Cancel", style: "cancel" },
                {
                  text: "Open Settings",
                  onPress: () => {
                    void Linking.openSettings();
                  },
                },
              ]
            : [{ text: "OK" }],
        );
      } else {
        Alert.alert(
          "Preview Sent",
          "Pull down your notification shade to see the grouped PautangBai reminders. Tap one to open the loan.",
        );
      }
    } catch (err) {
      console.error("Failed to send preview notifications:", err);
      Alert.alert(
        "Unable to Send Preview",
        "Something went wrong while firing the preview reminders.",
      );
    } finally {
      setIsSendingTestNotif(false);
    }
  };

  const handleExportJSON = async () => {
    try {
      await exportBackupJSON(db);
    } catch (err) {
      console.error("Export failed:", err);
      Alert.alert("Export Failed", "Unable to export backup data.");
    }
  };

  const handleExportCSV = async () => {
    try {
      await exportLoansCSV(db);
    } catch (err) {
      console.error("CSV export failed:", err);
      Alert.alert("Export Failed", "Unable to export CSV spreadsheet.");
    }
  };

  const handleRestoreBackup = () => {
    const result = parseBackupJSON(restoreJsonInput);
    if (!result.ok) {
      Alert.alert(result.title, result.message);
      return;
    }

    const {
      borrowers: borrowerCount,
      loans: loanCount,
      payments: paymentCount,
    } = result.counts;

    Alert.alert(
      "Confirm Data Restore",
      `Backup file contains:\n• ${borrowerCount} Borrowers\n• ${loanCount} Loans\n• ${paymentCount} Payments\n\nRestoring will replace existing local records with this backup. Continue?`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Restore All",
          style: "destructive",
          onPress: async () => {
            setIsRestoring(true);
            try {
              await restoreBackupData(db, result.data);
              await loadStatsAndPreferences();
              setIsRestoreModalVisible(false);
              setRestoreJsonInput("");
              Alert.alert(
                "Restore Successful",
                `Restored ${borrowerCount} borrowers and ${loanCount} loans.`,
              );
            } catch (restoreErr: any) {
              console.error("Restore failed:", restoreErr);
              Alert.alert(
                "Restore Failed",
                restoreErr?.message || "Error importing database records.",
              );
            } finally {
              setIsRestoring(false);
            }
          },
        },
      ],
    );
  };

  const handleShowRecoveryGuide = () => {
    Alert.alert(
      "Offline Data & Safety Guide",
      "1. 100% Private on Device:\nYour records are stored securely in SQLite on this phone. No server or internet connection is required.\n\n" +
        "2. Export Excel / CSV:\nExport a human-readable spreadsheet anytime to share with business partners or print.\n\n" +
        "3. JSON Backup & Restore:\nExport your full database before switching phones. You can paste the JSON into a new install to restore all data instantly.",
      [{ text: "Understood" }],
    );
  };

  const handleLoadSampleData = async () => {
    if (isSeeding) return;
    setIsSeeding(true);
    try {
      await seedSampleData(db);
      await reconcileNotifications(db);
      await loadStatsAndPreferences();

      Alert.alert(
        "Demo Data Ready",
        "Loaded 4 sample borrowers:\n• Maria Santos (₱5,000 - Partial)\n• Juan dela Cruz (₱3,000 - Overdue)\n• Nanay Gloria (₱10,000 - Active)\n• Kuya Cardo (₱2,000 - Fully Paid)",
        [
          { text: "View Home", onPress: () => router.navigate("/") },
          { text: "Done", style: "cancel" },
        ],
      );
    } catch (err: any) {
      console.error("Failed to seed sample data:", err);
      Alert.alert("Error", err?.message || "Failed to load sample data.");
    } finally {
      setIsSeeding(false);
    }
  };

  const handleClearLocalData = () => {
    setIsClearConfirmOpen(true);
  };

  const confirmClearLocalData = async () => {
    setIsClearing(true);
    try {
      await clearLocalDatabase(db);
      await loadStatsAndPreferences();
      setIsClearConfirmOpen(false);
      Alert.alert(
        "Database Reset",
        "All borrower and loan records have been erased.",
      );
    } catch (err: any) {
      Alert.alert("Error", err?.message || "Failed to clear local database.");
    } finally {
      setIsClearing(false);
    }
  };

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
        {/* Top App Header */}
        <View className="flex-row justify-between items-center gap-2 px-4 pt-3 pb-2">
          <View className="flex-row items-center gap-2 shrink-0">
            <Pressable
              onPress={() => {
                if (router.canGoBack()) {
                  router.back();
                } else {
                  router.navigate("/");
                }
              }}
              hitSlop={8}
              className="w-9 h-9 rounded-full bg-white border border-border items-center justify-center active:opacity-75 shadow-xs"
              accessibilityLabel="Back to previous screen"
            >
              <Ionicons name="arrow-back" size={20} color="#173D35" />
            </Pressable>
            <PautangBaiLogo width={112} height={34} />
          </View>

          {/* Offline Chip Badge */}
          <View className="flex-row items-center px-2.5 py-1 rounded-full bg-emerald-100/90 border border-emerald-300 gap-1.5 shadow-xs shrink min-w-0">
            <View className="w-2 h-2 rounded-full bg-emerald-600 shrink-0" />
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}
              className="shrink text-[11px] font-extrabold text-emerald-900 tracking-tight"
            >
              Offline · SQLite
            </Text>
          </View>
        </View>

        <KeyboardAvoidingView
          behavior="padding"
          keyboardVerticalOffset={Platform.OS === "ios" ? 12 : 0}
          className="flex-1"
        >
          <ScrollView
            contentContainerStyle={{
              paddingHorizontal: 16,
              paddingTop: 8,
              paddingBottom: Math.max(insets.bottom, 16) + 24,
            }}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
            showsVerticalScrollIndicator={false}
          >
            {/* Main Hero Card */}
            <View className="rounded-3xl p-5 bg-forest-900 shadow-md mb-4">
              <View className="flex-row items-center justify-between gap-2 mb-2">
                <View className="flex-row items-center px-2.5 py-0.5 rounded-full bg-white/10 shrink min-w-0">
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.8}
                    className="shrink text-mint text-[10px] font-black tracking-wider uppercase"
                  >
                    APP PREFERENCES &amp; DATA VAULT
                  </Text>
                </View>

                {saveIndicator && (
                  <View className="flex-row items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 shrink-0">
                    <Ionicons
                      name="checkmark-circle"
                      size={12}
                      color="#A8DCC5"
                    />
                    <Text className="text-mint text-[10px] font-bold">
                      Saved
                    </Text>
                  </View>
                )}
              </View>

              <View className="flex-row items-center justify-between mb-3">
                <View className="flex-1 pr-2">
                  <Text className="text-white text-2xl font-black tracking-tight">
                    Settings
                  </Text>
                  <Text className="text-slate-300 text-xs font-medium mt-0.5">
                    Private on-device ledger · Zero server needed
                  </Text>
                </View>
                <Frog mood="security" size={64} />
              </View>

              {/* Record Metrics Strip */}
              <View className="flex-row pt-3.5 border-t border-white/15">
                <View className="flex-1 items-center">
                  <Text className="text-mint text-[10px] font-bold uppercase tracking-wider mb-0.5">
                    Borrowers
                  </Text>
                  <Text className="text-white text-lg font-black tracking-tight">
                    {stats.borrowers}
                  </Text>
                </View>
                <View className="w-px bg-white/15 h-8 self-center" />
                <View className="flex-1 items-center">
                  <Text className="text-mint text-[10px] font-bold uppercase tracking-wider mb-0.5">
                    Loans
                  </Text>
                  <Text className="text-white text-lg font-black tracking-tight">
                    {stats.loans}
                  </Text>
                </View>
                <View className="w-px bg-white/15 h-8 self-center" />
                <View className="flex-1 items-center">
                  <Text className="text-mint text-[10px] font-bold uppercase tracking-wider mb-0.5">
                    Payments
                  </Text>
                  <Text className="text-white text-lg font-black tracking-tight">
                    {stats.payments}
                  </Text>
                </View>
              </View>
            </View>

            {/* Section: Language */}
            <View className="flex-row items-center gap-1.5 mt-2 mb-2 ml-1">
              <View className="w-1.5 h-1.5 rounded-full bg-forest-900/40" />
              <Text className="text-[11px] font-black text-forest-900/70 tracking-widest uppercase">
                {t("settings.languageSection")}
              </Text>
            </View>

            <View className="rounded-3xl bg-white border border-forest-900/10 p-4 shadow-xs mb-4">
              <View className="flex-row items-center gap-3">
                <View className="w-10 h-10 rounded-2xl bg-forest-900/10 items-center justify-center shrink-0">
                  <Ionicons name="language-outline" size={20} color="#173D35" />
                </View>
                <View className="flex-1 min-w-0">
                  <Text className="text-sm font-bold text-ink">
                    {t("settings.languageTitle")}
                  </Text>
                  <Text className="text-xs text-slate mt-0.5">
                    {t("settings.languageSubtitle")}
                  </Text>
                </View>
              </View>

              <View
                className="flex-row gap-2 mt-3.5"
                accessibilityRole="radiogroup"
                accessibilityLabel={t("settings.languageTitle")}
              >
                {LANGUAGE_OPTIONS.map((opt) => {
                  const isSelected = language === opt.code;
                  return (
                    <Pressable
                      key={opt.code}
                      onPress={() => {
                        if (language === opt.code) return;
                        void (async () => {
                          await setLanguage(opt.code);
                          triggerSaveFeedback();
                        })();
                      }}
                      accessibilityRole="radio"
                      accessibilityState={{
                        checked: isSelected,
                        selected: isSelected,
                      }}
                      accessibilityLabel={opt.label}
                      className={`min-h-[44px] flex-1 min-w-0 px-1.5 py-2.5 rounded-xl border flex-row items-center justify-center gap-1.5 ${
                        isSelected
                          ? "bg-forest-900 border-forest-900"
                          : "bg-slate-50 border-border"
                      }`}
                    >
                      {isSelected && (
                        <Ionicons
                          name="checkmark-circle"
                          size={14}
                          color="#A8DCC5"
                          style={{ flexShrink: 0 }}
                        />
                      )}
                      <Text
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.8}
                        maxFontSizeMultiplier={1.2}
                        className={`shrink text-xs font-bold ${
                          isSelected ? "text-white" : "text-forest-900"
                        }`}
                      >
                        {opt.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {/* Section: Lending Defaults */}
            <View className="flex-row items-center gap-1.5 mt-2 mb-2 ml-1">
              <View className="w-1.5 h-1.5 rounded-full bg-forest-900/40" />
              <Text className="text-[11px] font-black text-forest-900/70 tracking-widest uppercase">
                LENDING DEFAULTS
              </Text>
            </View>

            <View className="rounded-3xl bg-white border border-forest-900/10 p-4 shadow-xs mb-4">
              <Text className="text-xs font-bold text-slate mb-2">
                Default Interest Calculation
              </Text>
              <View className="flex-row flex-wrap gap-2 mb-3.5">
                {[
                  { id: "none", label: "No Interest (0%)" },
                  { id: "percentage_monthly", label: "Monthly %" },
                  { id: "fixed_amount", label: "Fixed Fee (₱)" },
                  { id: "percentage_weekly", label: "Weekly %" },
                ].map((opt) => {
                  const isSelected = defaultInterestType === opt.id;
                  return (
                    <Pressable
                      key={opt.id}
                      onPress={() =>
                        handleUpdateInterestType(opt.id as InterestTypePref)
                      }
                      className={`px-3 py-2 rounded-xl border flex-row items-center gap-1.5 ${
                        isSelected
                          ? "bg-forest-900 border-forest-900"
                          : "bg-slate-50 border-border"
                      }`}
                    >
                      {isSelected && (
                        <Ionicons
                          name="checkmark-circle"
                          size={14}
                          color="#A8DCC5"
                        />
                      )}
                      <Text
                        className={`text-xs font-bold ${
                          isSelected ? "text-white" : "text-forest-900"
                        }`}
                      >
                        {opt.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {/* Interest Rate Selector (Visible when percentage is selected) */}
              {(defaultInterestType === "percentage_monthly" ||
                defaultInterestType === "percentage_weekly") && (
                <View className="pt-3 border-t border-border/70 mb-3.5">
                  <Text className="text-xs font-bold text-slate mb-2">
                    Default Interest Percentage
                  </Text>
                  <View className="flex-row items-center gap-2">
                    {["3", "5", "10", "20"].map((rate) => {
                      const isSelected = defaultRate === rate;
                      return (
                        <Pressable
                          key={rate}
                          onPress={() => handleUpdateRate(rate)}
                          className={`flex-1 py-2 rounded-xl border items-center justify-center ${
                            isSelected
                              ? "bg-forest-900 border-forest-900"
                              : "bg-slate-50 border-border"
                          }`}
                        >
                          <Text
                            className={`text-xs font-black ${
                              isSelected ? "text-white" : "text-forest-900"
                            }`}
                          >
                            {rate}%
                          </Text>
                        </Pressable>
                      );
                    })}
                    <View className="min-w-[76px] px-2.5 py-1.5 rounded-xl border border-border bg-slate-50 flex-row items-center">
                      <TextInput
                        value={defaultRate}
                        onChangeText={handleUpdateRate}
                        keyboardType="numeric"
                        maxLength={4}
                        className="flex-1 text-xs font-bold text-ink p-0 text-center"
                        placeholder="--"
                      />
                      <Text className="text-xs font-bold text-slate ml-0.5">
                        %
                      </Text>
                    </View>
                  </View>
                </View>
              )}

              {/* Default Due Date Duration */}
              <View className="pt-3 border-t border-border/70">
                <Text className="text-xs font-bold text-slate mb-2">
                  Default Repayment Period
                </Text>
                <View className="flex-row gap-2">
                  {[
                    { id: "15", label: "15 Days" },
                    { id: "30", label: "30 Days" },
                    { id: "60", label: "60 Days" },
                    { id: "none", label: "No Due" },
                  ].map((term) => {
                    const isSelected = defaultDueDays === term.id;
                    return (
                      <Pressable
                        key={term.id}
                        onPress={() =>
                          handleUpdateDueDays(term.id as TermDaysPref)
                        }
                        className={`flex-1 py-2 px-1.5 rounded-xl border items-center justify-center ${
                          isSelected
                            ? "bg-forest-900 border-forest-900"
                            : "bg-slate-50 border-border"
                        }`}
                      >
                        <Text
                          numberOfLines={1}
                          adjustsFontSizeToFit
                          minimumFontScale={0.75}
                          className={`text-[11px] font-bold ${
                            isSelected ? "text-white" : "text-forest-900"
                          }`}
                        >
                          {term.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            </View>

            {/* Section: Payment Reminders */}
            <View className="flex-row items-center gap-1.5 mt-2 mb-2 ml-1">
              <View className="w-1.5 h-1.5 rounded-full bg-forest-900/40" />
              <Text className="text-[11px] font-black text-forest-900/70 tracking-widest uppercase">
                PAYMENT REMINDERS
              </Text>
            </View>

            <View className="rounded-3xl bg-white border border-forest-900/10 p-4 shadow-xs mb-4">
              <View className="flex-row items-center justify-between gap-3">
                <View className="flex-row items-center gap-3 flex-1 min-w-0">
                  <View className="w-10 h-10 rounded-2xl bg-forest-900/10 items-center justify-center shrink-0">
                    <Ionicons
                      name="notifications-outline"
                      size={20}
                      color="#173D35"
                    />
                  </View>
                  <View className="flex-1 min-w-0">
                    <Text className="text-sm font-bold text-ink">
                      Offline Payment Reminders
                    </Text>
                    <Text className="text-xs text-slate mt-0.5">
                      {!isNotificationsSupported()
                        ? "Available on Android and iOS devices"
                        : notifPrefs.enabled && notifPermission.granted
                          ? `${scheduledNotifCount} ${scheduledNotifCount === 1 ? "reminder" : "reminders"} scheduled on device`
                          : notifPrefs.enabled
                            ? "Allow notifications to schedule local alerts"
                            : "Reminders paused on this device"}
                    </Text>
                  </View>
                </View>

                <Switch
                  value={notifPrefs.enabled}
                  disabled={!isNotificationsSupported()}
                  onValueChange={(val) => {
                    void handleToggleNotifications(val);
                  }}
                  trackColor={{ false: "#D1D5DB", true: "#287A63" }}
                  thumbColor="#FFFFFF"
                  accessibilityLabel="Toggle offline payment reminders"
                />
              </View>

              {isNotificationsSupported() &&
                notifPrefs.enabled &&
                !notifPermission.granted && (
                  <View className="mt-3 p-3 rounded-2xl bg-amber-50 border border-amber-300 flex-row items-center justify-between gap-2">
                    <View className="flex-1 min-w-0">
                      <Text className="text-xs font-extrabold text-amber-900">
                        Permission needed
                      </Text>
                      <Text className="text-[11px] text-amber-800 mt-0.5">
                        Enable notifications so due-date alerts fire offline.
                      </Text>
                    </View>
                    <Pressable
                      onPress={() => {
                        void handleGrantNotifPermission();
                      }}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel={
                        notifPermission.canAskAgain
                          ? "Allow notifications"
                          : "Open device notification settings"
                      }
                      className="min-h-[38px] px-3.5 py-2 rounded-xl bg-forest-900 active:opacity-85 shrink-0 items-center justify-center"
                    >
                      <Text className="text-[11px] font-extrabold text-white">
                        {notifPermission.canAskAgain ? "Allow" : "Settings"}
                      </Text>
                    </Pressable>
                  </View>
                )}

              {notifPrefs.enabled && (
                <>
                  {/* Reminder Types */}
                  <View className="pt-3 mt-3 border-t border-border/70">
                    <Text className="text-xs font-bold text-slate mb-2">
                      Alert Categories
                    </Text>
                    <View className="flex-row gap-2">
                      <Pressable
                        onPress={() => {
                          void handleUpdateNotifPrefs({
                            notifyUpcoming: !notifPrefs.notifyUpcoming,
                          });
                        }}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: notifPrefs.notifyUpcoming }}
                        className={`flex-1 min-h-[42px] px-2.5 py-2 rounded-xl border flex-row items-center justify-center gap-1.5 ${
                          notifPrefs.notifyUpcoming
                            ? "bg-forest-900 border-forest-900"
                            : "bg-slate-50 border-border"
                        }`}
                      >
                        {notifPrefs.notifyUpcoming && (
                          <Ionicons
                            name="checkmark-circle"
                            size={14}
                            color="#A8DCC5"
                          />
                        )}
                        <Text
                          numberOfLines={1}
                          adjustsFontSizeToFit
                          minimumFontScale={0.8}
                          maxFontSizeMultiplier={1.2}
                          className={`shrink text-xs font-bold ${
                            notifPrefs.notifyUpcoming
                              ? "text-white"
                              : "text-forest-900"
                          }`}
                        >
                          Upcoming &amp; Due
                        </Text>
                      </Pressable>

                      <Pressable
                        onPress={() => {
                          void handleUpdateNotifPrefs({
                            notifyOverdue: !notifPrefs.notifyOverdue,
                          });
                        }}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: notifPrefs.notifyOverdue }}
                        className={`flex-1 min-h-[42px] px-2.5 py-2 rounded-xl border flex-row items-center justify-center gap-1.5 ${
                          notifPrefs.notifyOverdue
                            ? "bg-forest-900 border-forest-900"
                            : "bg-slate-50 border-border"
                        }`}
                      >
                        {notifPrefs.notifyOverdue && (
                          <Ionicons
                            name="checkmark-circle"
                            size={14}
                            color="#A8DCC5"
                          />
                        )}
                        <Text
                          numberOfLines={1}
                          adjustsFontSizeToFit
                          minimumFontScale={0.8}
                          maxFontSizeMultiplier={1.2}
                          className={`shrink text-xs font-bold ${
                            notifPrefs.notifyOverdue
                              ? "text-white"
                              : "text-forest-900"
                          }`}
                        >
                          Overdue Alerts
                        </Text>
                      </Pressable>
                    </View>
                    {!notifPrefs.notifyUpcoming && !notifPrefs.notifyOverdue && (
                      <Text className="text-[11px] text-amber-800 mt-1.5">
                        Turn on at least one category to schedule reminders.
                      </Text>
                    )}
                  </View>

                  {/* Reminder Hour */}
                  <View className="pt-3 mt-3 border-t border-border/70">
                    <Text className="text-xs font-bold text-slate mb-2">
                      Daily Reminder Time
                    </Text>
                    <View className="flex-row gap-1.5">
                      {[
                        { hour: 8, label: "8:00 AM" },
                        { hour: 9, label: "9:00 AM" },
                        { hour: 12, label: "12:00 PM" },
                        { hour: 18, label: "6:00 PM" },
                      ].map((slot) => {
                        const isSelected = notifPrefs.hour === slot.hour;
                        return (
                          <Pressable
                            key={slot.hour}
                            onPress={() => {
                              void handleUpdateNotifPrefs({ hour: slot.hour });
                            }}
                            accessibilityRole="radio"
                            accessibilityState={{ selected: isSelected }}
                            className={`flex-1 min-h-[40px] py-2 px-1 rounded-xl border items-center justify-center ${
                              isSelected
                                ? "bg-forest-900 border-forest-900"
                                : "bg-slate-50 border-border"
                            }`}
                          >
                            <Text
                              numberOfLines={1}
                              adjustsFontSizeToFit
                              minimumFontScale={0.7}
                              maxFontSizeMultiplier={1.15}
                              className={`text-[11px] font-bold ${
                                isSelected ? "text-white" : "text-forest-900"
                              }`}
                            >
                              {slot.label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                </>
              )}
            </View>

            {/* Section: Data Vault & Backups */}
            <View className="flex-row items-center gap-1.5 mt-2 mb-2 ml-1">
              <View className="w-1.5 h-1.5 rounded-full bg-forest-900/40" />
              <Text className="text-[11px] font-black text-forest-900/70 tracking-widest uppercase">
                DATA VAULT & BACKUPS
              </Text>
            </View>

            <View className="rounded-3xl bg-white border border-forest-900/10 overflow-hidden shadow-xs mb-4">
              {/* CSV Export */}
              <Pressable
                className="flex-row items-center px-4 py-3.5 gap-3.5 active:bg-slate-50 min-h-[58px]"
                onPress={handleExportCSV}
              >
                <View className="w-10 h-10 rounded-2xl bg-emerald-500/10 items-center justify-center">
                  <Ionicons
                    name="document-text-outline"
                    size={21}
                    color="#16A34A"
                  />
                </View>
                <View className="flex-1">
                  <Text className="text-sm font-bold text-ink">
                    Export Excel / CSV
                  </Text>
                  <Text className="text-xs text-slate mt-0.5">
                    Shareable spreadsheet of debtors, loans & balances
                  </Text>
                </View>
                <View className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200">
                  <Text className="text-[10px] font-extrabold text-emerald-800">
                    CSV
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color="#9CA3AF" />
              </Pressable>

              <View className="h-px bg-border/60 mx-4" />

              {/* JSON Export */}
              <Pressable
                className="flex-row items-center px-4 py-3.5 gap-3.5 active:bg-slate-50 min-h-[58px]"
                onPress={handleExportJSON}
              >
                <View className="w-10 h-10 rounded-2xl bg-blue-500/10 items-center justify-center">
                  <Ionicons
                    name="cloud-download-outline"
                    size={21}
                    color="#2563EB"
                  />
                </View>
                <View className="flex-1">
                  <Text className="text-sm font-bold text-ink">
                    Export Full JSON Backup
                  </Text>
                  <Text className="text-xs text-slate mt-0.5">
                    Portable device snapshot of your complete ledger
                  </Text>
                </View>
                <View className="px-2 py-0.5 rounded-md bg-blue-50 border border-blue-200">
                  <Text className="text-[10px] font-extrabold text-blue-800">
                    JSON
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color="#9CA3AF" />
              </Pressable>

              <View className="h-px bg-border/60 mx-4" />

              {/* JSON Restore */}
              <Pressable
                className="flex-row items-center px-4 py-3.5 gap-3.5 active:bg-slate-50 min-h-[58px]"
                onPress={() => setIsRestoreModalVisible(true)}
              >
                <View className="w-10 h-10 rounded-2xl bg-purple-500/10 items-center justify-center">
                  <Ionicons
                    name="cloud-upload-outline"
                    size={21}
                    color="#7C3AED"
                  />
                </View>
                <View className="flex-1">
                  <Text className="text-sm font-bold text-ink">
                    Restore from JSON Backup
                  </Text>
                  <Text className="text-xs text-slate mt-0.5">
                    Import previously exported database to this phone
                  </Text>
                </View>
                <View className="px-2 py-0.5 rounded-md bg-purple-50 border border-purple-200">
                  <Text className="text-[10px] font-extrabold text-purple-800">
                    IMPORT
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color="#9CA3AF" />
              </Pressable>

              <View className="h-px bg-border/60 mx-4" />

              {/* Offline Safety Guide */}
              <Pressable
                className="flex-row items-center px-4 py-3.5 gap-3.5 active:bg-slate-50 min-h-[58px]"
                onPress={handleShowRecoveryGuide}
              >
                <View className="w-10 h-10 rounded-2xl bg-amber-500/10 items-center justify-center">
                  <Ionicons
                    name="shield-checkmark-outline"
                    size={20}
                    color="#D97706"
                  />
                </View>
                <View className="flex-1">
                  <Text className="text-sm font-bold text-ink">
                    Offline Storage & Safety Guide
                  </Text>
                  <Text className="text-xs text-slate mt-0.5">
                    How your records stay protected on this device
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color="#9CA3AF" />
              </Pressable>
            </View>

            {/* Section: Testing & Demo Sandbox */}
            <View className="flex-row items-center gap-1.5 mt-2 mb-2 ml-1">
              <View className="w-1.5 h-1.5 rounded-full bg-forest-900/40" />
              <Text className="text-[11px] font-black text-forest-900/70 tracking-widest uppercase">
                DEMO & TESTING SANDBOX
              </Text>
            </View>

            <View className="rounded-3xl bg-white border border-forest-900/10 p-4 shadow-xs mb-4">
              <View className="flex-row items-center justify-between mb-3">
                <View className="flex-1 pr-3">
                  <Text className="text-sm font-bold text-ink">
                    Generate 4 Realistic Demo Borrowers
                  </Text>
                  <Text className="text-xs text-slate mt-0.5 leading-4">
                    Quickly populates Maria Santos, Juan dela Cruz, Nanay
                    Gloria, and Kuya Cardo to test dashboard cards and tables.
                  </Text>
                </View>
                <View className="w-10 h-10 rounded-2xl bg-forest-900/10 items-center justify-center">
                  <Ionicons name="sparkles" size={20} color="#173D35" />
                </View>
              </View>

              <Pressable
                onPress={handleLoadSampleData}
                disabled={isSeeding}
                className={`min-h-[44px] rounded-2xl bg-forest-900 items-center justify-center flex-row gap-2 active:bg-forest-900/90 shadow-xs ${
                  isSeeding ? "opacity-70" : ""
                }`}
              >
                {isSeeding ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <>
                    <Ionicons name="flask-outline" size={17} color="#FFFFFF" />
                    <Text className="text-white text-xs font-black tracking-wide uppercase">
                      Load Demo Records
                    </Text>
                  </>
                )}
              </Pressable>

              <Pressable
                onPress={() => {
                  void handleSendTestNotifications();
                }}
                disabled={isSendingTestNotif}
                accessibilityRole="button"
                accessibilityLabel="Preview grouped payment reminders"
                className={`mt-2.5 min-h-[44px] px-3 rounded-2xl bg-slate-50 border border-border items-center justify-center flex-row gap-2 active:bg-slate-100 ${
                  isSendingTestNotif ? "opacity-70" : ""
                }`}
              >
                {isSendingTestNotif ? (
                  <ActivityIndicator size="small" color="#173D35" />
                ) : (
                  <>
                    <Ionicons
                      name="notifications-outline"
                      size={17}
                      color="#173D35"
                    />
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.85}
                      className="text-forest-900 text-xs font-black tracking-wide uppercase"
                    >
                      Preview Grouped Reminders
                    </Text>
                  </>
                )}
              </Pressable>
            </View>

            {/* Section: Application Overview */}
            <View className="flex-row items-center gap-1.5 mt-2 mb-2 ml-1">
              <View className="w-1.5 h-1.5 rounded-full bg-forest-900/40" />
              <Text className="text-[11px] font-black text-forest-900/70 tracking-widest uppercase">
                APPLICATION OVERVIEW
              </Text>
            </View>

            <View className="rounded-3xl bg-white border border-forest-900/10 p-4 shadow-xs mb-4">
              <View className="flex-row items-center justify-between gap-3 pb-3 border-b border-border/60">
                <View className="flex-row items-center gap-2.5 flex-1 min-w-0">
                  <View className="w-8 h-8 rounded-xl bg-forest-900/10 items-center justify-center shrink-0">
                    <Ionicons name="server-outline" size={17} color="#173D35" />
                  </View>
                  <Text
                    numberOfLines={1}
                    className="flex-1 text-xs font-bold text-ink"
                  >
                    Database Engine
                  </Text>
                </View>
                <View className="px-2.5 py-0.5 rounded-full bg-emerald-100 border border-emerald-200 shrink-0">
                  <Text className="text-[10px] font-extrabold text-emerald-800">
                    SQLite (WAL Mode)
                  </Text>
                </View>
              </View>

              <View className="flex-row items-center justify-between gap-3 py-3 border-b border-border/60">
                <View className="flex-row items-center gap-2.5 flex-1 min-w-0">
                  <View className="w-8 h-8 rounded-xl bg-forest-900/10 items-center justify-center shrink-0">
                    <Ionicons name="cash-outline" size={17} color="#173D35" />
                  </View>
                  <Text
                    numberOfLines={1}
                    className="flex-1 text-xs font-bold text-ink"
                  >
                    Currency Format
                  </Text>
                </View>
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.82}
                  className="text-xs font-extrabold text-forest-900 shrink max-w-[55%] text-right"
                >
                  Philippine Peso (₱ PHP)
                </Text>
              </View>

              <View className="flex-row items-center justify-between gap-3 pt-3">
                <View className="flex-row items-center gap-2.5 flex-1 min-w-0">
                  <View className="w-8 h-8 rounded-xl bg-forest-900/10 items-center justify-center shrink-0">
                    <Ionicons
                      name="information-circle-outline"
                      size={17}
                      color="#173D35"
                    />
                  </View>
                  <Text
                    numberOfLines={1}
                    className="flex-1 text-xs font-bold text-ink"
                  >
                    Build Version
                  </Text>
                </View>
                <Text
                  numberOfLines={1}
                  className="text-xs font-bold text-slate shrink-0"
                >
                  {`v${Constants.expoConfig?.version ?? "1.3.0"} (Build ${Constants.expoConfig?.android?.versionCode ?? 8})`}
                </Text>
              </View>
            </View>

            {/* Section: Account & Session */}
            <View className="flex-row items-center gap-1.5 mt-2 mb-2 ml-1">
              <View className="w-1.5 h-1.5 rounded-full bg-forest-900/40" />
              <Text className="text-[11px] font-black text-forest-900/70 tracking-widest uppercase">
                ACCOUNT & SESSION
              </Text>
            </View>

            <View className="rounded-3xl bg-white border border-forest-900/10 p-4 shadow-xs mb-4">
              <View className="flex-row items-center justify-between mb-3">
                <View className="flex-row items-center gap-3 flex-1 pr-3">
                  <View className="w-10 h-10 rounded-2xl bg-forest-900/10 items-center justify-center">
                    <Ionicons
                      name={
                        isLoggedIn ? "person-outline" : "cloud-offline-outline"
                      }
                      size={20}
                      color="#173D35"
                    />
                  </View>
                  <View className="flex-1">
                    <Text
                      className="text-sm font-bold text-ink"
                      numberOfLines={1}
                    >
                      {isLoggedIn
                        ? user?.name || "Signed In"
                        : "Guest Mode (Offline)"}
                    </Text>
                    <Text
                      className="text-xs text-slate mt-0.5"
                      numberOfLines={1}
                    >
                      {isLoggedIn
                        ? user?.email || "Active session"
                        : isGuest
                          ? "Local records only — sign in to sync"
                          : "No active session"}
                    </Text>
                  </View>
                </View>
              </View>

              <Pressable
                onPress={() => {
                  Alert.alert(
                    isLoggedIn ? "Log Out" : "Exit Guest Mode",
                    isLoggedIn
                      ? "End your current session? Your local records will remain safe on this device."
                      : "Return to the sign-in screen? Your local records will remain safe on this device.",
                    [
                      { text: "Cancel", style: "cancel" },
                      {
                        text: isLoggedIn ? "Log Out" : "Exit Guest Mode",
                        style: "destructive",
                        onPress: () => {
                          void logout();
                        },
                      },
                    ],
                  );
                }}
                className="min-h-[46px] rounded-2xl border border-danger-600/30 bg-danger-600/10 items-center justify-center flex-row gap-2 active:bg-danger-600/20"
              >
                <Ionicons name="log-out-outline" size={18} color="#B83D3D" />
                <Text className="text-danger-600 text-xs font-black tracking-wide uppercase">
                  {isLoggedIn ? "Log Out" : "Sign In / Exit Guest Mode"}
                </Text>
              </Pressable>
            </View>

            {/* Section: Danger Zone */}
            <View className="rounded-3xl bg-white border border-danger-600/30 p-4 shadow-xs mt-2 mb-6">
              <View className="flex-row items-center gap-2 mb-2">
                <Ionicons name="warning-outline" size={18} color="#B83D3D" />
                <Text className="text-xs font-black text-danger-600 uppercase tracking-wider">
                  Reset Local Database
                </Text>
              </View>
              <Text className="text-xs text-slate leading-4 mb-3">
                Permanently erase all borrowers, loans, and payments stored on
                this phone. Make sure to export a backup first if needed.
              </Text>

              <Pressable
                onPress={handleClearLocalData}
                className="min-h-[46px] rounded-2xl border border-danger-600/40 bg-danger-600/10 items-center justify-center flex-row gap-2 active:bg-danger-600/20"
              >
                <Ionicons name="trash-outline" size={17} color="#B83D3D" />
                <Text className="text-danger-600 text-xs font-black tracking-wide uppercase">
                  Erase All Local Records
                </Text>
              </Pressable>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>

      {/* Restore JSON Modal */}
      <Modal
        visible={isRestoreModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setIsRestoreModalVisible(false)}
      >
        <KeyboardAvoidingView
          behavior="padding"
          className="flex-1 justify-end bg-black/60"
        >
          <View
            style={{ paddingBottom: Math.max(insets.bottom, 20) + 12 }}
            className="bg-white rounded-t-3xl px-5 pt-5 max-h-[85%] border-t border-border"
          >
            <View className="flex-row items-center justify-between pb-3 border-b border-border">
              <View className="flex-row items-center gap-2">
                <View className="w-8 h-8 rounded-xl bg-purple-500/10 items-center justify-center">
                  <Ionicons name="download-outline" size={18} color="#7C3AED" />
                </View>
                <Text className="text-base font-extrabold text-forest-900">
                  Restore Backup JSON
                </Text>
              </View>
              <Pressable
                onPress={() => setIsRestoreModalVisible(false)}
                hitSlop={8}
                className="w-8 h-8 rounded-full bg-slate-100 items-center justify-center active:bg-slate-200"
              >
                <Ionicons name="close" size={18} color="#252B29" />
              </Pressable>
            </View>

            <ScrollView
              className="py-4"
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
              showsVerticalScrollIndicator={false}
            >
              <Text className="text-xs font-semibold text-slate mb-2">
                Paste the full JSON content from a previously exported backup
                file:
              </Text>

              <TextInput
                value={restoreJsonInput}
                onChangeText={setRestoreJsonInput}
                placeholder='{"app": "PautangBai", "borrowers": [...], "loans": [...]}'
                placeholderTextColor="#9CA3AF"
                multiline
                numberOfLines={8}
                textAlignVertical="top"
                autoCapitalize="none"
                autoCorrect={false}
                className="w-full h-44 p-3 rounded-2xl border border-border bg-slate-50 text-xs text-ink font-mono"
              />

              <View className="flex-row items-center gap-1.5 mt-3 p-3 rounded-2xl bg-amber-50 border border-amber-200">
                <Ionicons name="information-circle" size={18} color="#D97706" />
                <Text className="flex-1 text-[11px] font-medium text-amber-900">
                  Restoring will safely replace local database tables with this
                  backup snapshot.
                </Text>
              </View>
            </ScrollView>

            <View className="flex-row gap-2 pt-3 border-t border-border">
              <Pressable
                onPress={() => {
                  setRestoreJsonInput("");
                  setIsRestoreModalVisible(false);
                }}
                className="flex-1 min-h-[46px] px-3 rounded-2xl border border-border bg-slate-100 items-center justify-center"
              >
                <Text numberOfLines={1} className="text-xs font-bold text-slate">
                  Cancel
                </Text>
              </Pressable>

              <Pressable
                onPress={handleRestoreBackup}
                disabled={isRestoring || !restoreJsonInput.trim()}
                className={`flex-[1.35] min-h-[46px] px-3 rounded-2xl bg-purple-700 items-center justify-center flex-row gap-1.5 active:bg-purple-800 ${
                  isRestoring || !restoreJsonInput.trim() ? "opacity-60" : ""
                }`}
              >
                {isRestoring ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <>
                    <Ionicons name="checkmark-done" size={16} color="#FFFFFF" />
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.8}
                      className="shrink text-xs font-black text-white uppercase tracking-wide"
                    >
                      Validate &amp; Restore
                    </Text>
                  </>
                )}
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Reset Local Database Confirmation Modal */}
      <ConfirmModal
        visible={isClearConfirmOpen}
        title="Erase Local Database?"
        message="This will permanently delete all borrowers, loans, and payments stored on this device. This action cannot be undone."
        confirmText="Erase All"
        loading={isClearing}
        onCancel={() => setIsClearConfirmOpen(false)}
        onConfirm={confirmClearLocalData}
      />
    </View>
  );
}
