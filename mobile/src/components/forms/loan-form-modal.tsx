import { useState, useEffect, useRef, type ComponentRef } from "react";
import {
  AccessibilityInfo,
  View,
  Text,
  ScrollView,
  Pressable,
  Modal,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  Keyboard,
} from "react-native";
import Animated from "react-native-reanimated";
import { SafeAreaView } from "react-native-safe-area-context";
import { useSQLiteContext } from "expo-sqlite";
import { Ionicons } from "@expo/vector-icons";
import { Borrower, Loan, LoanInterestType } from "@/types/database";
import {
  formatPHP,
  calculateTotalChargeMinor,
} from "@/services/interest/calculateInterest";
import {
  getLocalDateString,
  addDays,
  isValidDateString,
} from "@/services/date/dateUtils";
import {
  resolveUtangDueDate,
  saveUtang,
  validateUtangInput,
  type LoanDateMode,
  type DueDateDaysOption,
  type UtangValidationField,
} from "@/handlers/UtangHandler";
import { Frog, FrogMood } from "@/components/frog";
import { FeedbackModal } from "@/components/feedback-modal";
import { showFrogConfirmation } from "@/components/frog-confirmation";
import { enforceImmersiveSystemBars } from "@/utils/system-bars";
import { syncStateHelper } from "@/services/sync/syncService";
import { useShake } from "@/hooks/use-shake";
import { AnimatedPressable } from "@/components/animated-pressable";
import { useLanguage } from "@/i18n";
import { formatBorrowerTag } from "@/utils/formatters";

interface LoanFormModalProps {
  visible: boolean;
  borrowers: Borrower[];
  initialBorrowerId?: string;
  onClose: () => void;
  onSuccess?: (loan: Loan) => void;
  onAddBorrowerPress?: () => void;
}

export function LoanFormModal({
  visible,
  borrowers,
  initialBorrowerId,
  onClose,
  onSuccess,
  onAddBorrowerPress,
}: LoanFormModalProps) {
  const { t } = useLanguage();
  const db = useSQLiteContext();
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const principalInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const customLoanDateRef = useRef<ComponentRef<typeof TextInput>>(null);
  const customDueDateRef = useRef<ComponentRef<typeof TextInput>>(null);
  const fieldYRef = useRef<Record<UtangValidationField, number>>({
    borrower: 0,
    principal: 0,
    loanDate: 0,
    dueDate: 0,
  });
  const focusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const borrowerShake = useShake();
  const principalShake = useShake();
  const loanDateShake = useShake();
  const dueDateShake = useShake();

  const [selectedBorrowerId, setSelectedBorrowerId] = useState(
    initialBorrowerId || "",
  );
  const [isBorrowerPickerOpen, setIsBorrowerPickerOpen] = useState(false);
  const [borrowerSearch, setBorrowerSearch] = useState("");

  const [principalInput, setPrincipalInput] = useState("");
  const [interestType, setInterestType] = useState<LoanInterestType>("none");
  const [fixedFeeInput, setFixedFeeInput] = useState("");
  const [percentageRateInput, setPercentageRateInput] = useState("");
  const [termUnits, setTermUnits] = useState("1");
  const [loanDateMode, setLoanDateMode] = useState<LoanDateMode>("today");
  const [customLoanDate, setCustomLoanDate] = useState("");
  const [dueDateDays, setDueDateDays] = useState<DueDateDaysOption>("30");
  const [customDueDate, setCustomDueDate] = useState("");
  const [loanNotes, setLoanNotes] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<
    Partial<Record<UtangValidationField, string>>
  >({});
  const [feedback, setFeedback] = useState<{
    visible: boolean;
    type: "success" | "error";
    mood?: FrogMood;
    title: string;
    message: string;
    buttonText?: string;
  } | null>(null);

  const clearFocusTimer = () => {
    if (focusTimerRef.current) {
      clearTimeout(focusTimerRef.current);
      focusTimerRef.current = null;
    }
  };

  useEffect(() => clearFocusTimer, []);

  useEffect(() => {
    if (initialBorrowerId) {
      setSelectedBorrowerId(initialBorrowerId);
      setFieldErrors((prev) =>
        prev.borrower ? { ...prev, borrower: undefined } : prev,
      );
    } else if (borrowers.length === 1 && !selectedBorrowerId) {
      setSelectedBorrowerId(borrowers[0].id);
      setFieldErrors((prev) =>
        prev.borrower ? { ...prev, borrower: undefined } : prev,
      );
    }
  }, [initialBorrowerId, borrowers, selectedBorrowerId]);

  useEffect(() => {
    if (visible) {
      (async () => {
        try {
          const [savedType, savedRate, savedDueDays] = await Promise.all([
            syncStateHelper.get(db, "pref_default_interest_type"),
            syncStateHelper.get(db, "pref_default_interest_rate"),
            syncStateHelper.get(db, "pref_default_due_days"),
          ]);
          setFieldErrors({});
          if (savedType) setInterestType(savedType as LoanInterestType);
          if (savedRate) setPercentageRateInput(savedRate);
          if (savedDueDays) setDueDateDays(savedDueDays as any);
        } catch {
          // fallback to defaults
        }
      })();
    }
  }, [visible, db]);

  const resetForm = () => {
    clearFocusTimer();
    setSelectedBorrowerId(initialBorrowerId || "");
    setFieldErrors({});
    setIsBorrowerPickerOpen(false);
    setBorrowerSearch("");
    setPrincipalInput("");
    setInterestType("none");
    setFixedFeeInput("");
    setPercentageRateInput("");
    setTermUnits("1");
    setLoanDateMode("today");
    setCustomLoanDate("");
    setDueDateDays("30");
    setCustomDueDate("");
    setLoanNotes("");
    setIsSubmitting(false);
  };

  const handleClose = () => {
    if (isSubmitting) return;
    resetForm();
    onClose();
  };

  const handleFeedbackClose = () => {
    setFeedback(null);
  };

  // Calculations
  const parsedPrincipal = parseFloat(principalInput.replace(/,/g, "")) || 0;
  const principalMinor = Math.round(parsedPrincipal * 100);
  const parsedRate = parseFloat(percentageRateInput) || 0;

  let calculatedFeeMinor = 0;
  let termExplanation = "";

  if (interestType === "fixed_amount") {
    calculatedFeeMinor = Math.round(
      (parseFloat(fixedFeeInput.replace(/,/g, "")) || 0) * 100,
    );
    if (calculatedFeeMinor > 0) {
      termExplanation = t("loanForm.termExplanationFixed");
    }
  } else if (interestType === "percentage_flat") {
    calculatedFeeMinor = calculateTotalChargeMinor({
      principalMinor,
      interestType: "percentage_flat",
      interestRate: percentageRateInput,
    });
    if (parsedRate > 0) {
      termExplanation = t("loanForm.termExplanationFlat", {
        rate: parsedRate,
      });
    }
  } else if (interestType === "percentage_daily") {
    const days = Math.max(1, parseInt(termUnits, 10) || 1);
    calculatedFeeMinor = calculateTotalChargeMinor({
      principalMinor,
      interestType: "percentage_daily",
      interestRate: percentageRateInput,
      unitsCount: days,
    });
    if (parsedRate > 0) {
      const totalPct = (parsedRate * days).toFixed(1).replace(/\.0$/, "");
      termExplanation = t("loanForm.termExplanationDaily", {
        rate: parsedRate,
        count: days,
        total: totalPct,
      });
    }
  } else if (interestType === "percentage_weekly") {
    const weeks = Math.max(1, parseInt(termUnits, 10) || 1);
    calculatedFeeMinor = calculateTotalChargeMinor({
      principalMinor,
      interestType: "percentage_weekly",
      interestRate: percentageRateInput,
      unitsCount: weeks,
    });
    if (parsedRate > 0) {
      const totalPct = (parsedRate * weeks).toFixed(1).replace(/\.0$/, "");
      termExplanation = t("loanForm.termExplanationWeekly", {
        rate: parsedRate,
        count: weeks,
        total: totalPct,
      });
    }
  } else if (interestType === "percentage_monthly") {
    const months = Math.max(1, parseInt(termUnits, 10) || 1);
    calculatedFeeMinor = calculateTotalChargeMinor({
      principalMinor,
      interestType: "percentage_monthly",
      interestRate: percentageRateInput,
      unitsCount: months,
    });
    if (parsedRate > 0) {
      const totalPct = (parsedRate * months).toFixed(1).replace(/\.0$/, "");
      termExplanation = t("loanForm.termExplanationMonthly", {
        rate: parsedRate,
        count: months,
        total: totalPct,
      });
    }
  }
  const totalLoanDueMinor = principalMinor + calculatedFeeMinor;

  const trimmedCustomLoanDate = customLoanDate.trim();
  const effectiveLoanDate =
    loanDateMode === "today"
      ? getLocalDateString()
      : loanDateMode === "yesterday"
        ? addDays(getLocalDateString(), -1)
        : isValidDateString(trimmedCustomLoanDate)
          ? trimmedCustomLoanDate
          : getLocalDateString();

  const previewDueDate = resolveUtangDueDate({
    loanDateStr: effectiveLoanDate,
    interestType,
    termUnits,
    dueDateDays,
    customDueDate,
  });

  const selectedBorrower = borrowers.find((b) => b.id === selectedBorrowerId);
  const filteredBorrowers = borrowers.filter((b) => {
    const q = borrowerSearch.toLowerCase().trim();
    if (!q) return true;
    return (
      b.name.toLowerCase().includes(q) ||
      (b.phone && b.phone.includes(q)) ||
      (b.notes && b.notes.toLowerCase().includes(q)) ||
      (b.address && b.address.toLowerCase().includes(q))
    );
  });

  const isPercentageMode = interestType.startsWith("percentage");

  const handleSave = async () => {
    if (isSubmitting) return;

    const formInput = {
      selectedBorrowerId,
      principalMinor,
      interestType,
      calculatedFeeMinor,
      percentageRateInput,
      termUnits,
      loanDateMode,
      customLoanDate,
      dueDateDays,
      customDueDate,
      loanNotes,
    };

    const validation = validateUtangInput(formInput);
    if (!validation.ok) {
      const { field, message } = validation.feedback;
      if (field) {
        setFieldErrors({ [field]: message });
        clearFocusTimer();
        if (field === "borrower") {
          Keyboard.dismiss();
        }
        scrollRef.current?.scrollTo({
          y: Math.max(0, fieldYRef.current[field] - 24),
          animated: true,
        });
        AccessibilityInfo.announceForAccessibility(message);
        focusTimerRef.current = setTimeout(() => {
          focusTimerRef.current = null;
          if (field === "borrower") {
            borrowerShake.triggerShake();
          } else if (field === "principal") {
            principalShake.triggerShake();
            principalInputRef.current?.focus();
          } else if (field === "loanDate") {
            loanDateShake.triggerShake();
            customLoanDateRef.current?.focus();
          } else if (field === "dueDate") {
            dueDateShake.triggerShake();
            customDueDateRef.current?.focus();
          }
        }, 180);
        return;
      }
      return;
    }

    setFieldErrors({});
    Keyboard.dismiss();
    setIsSubmitting(true);
    try {
      const result = await saveUtang(db, formInput);

      if (!result.ok) {
        return;
      }

      const savedLoan = result.loan;
      const borrowerObj = borrowers.find((b) => b.id === selectedBorrowerId);
      resetForm();
      onClose();
      onSuccess?.(savedLoan);
      showFrogConfirmation({
        type: "success",
        mood: "celebrate",
        title: t("loanForm.recordedTitle"),
        message: t("loanForm.recordedMessage", {
          amount: formatPHP(savedLoan.principal_minor),
          name: borrowerObj?.name || t("loanForm.defaultBorrowerName"),
        }),
        delayMs: Platform.OS === "ios" ? 320 : 180,
      });
    } catch (err) {
      console.error("Failed to create loan:", err);
      setFeedback({
        visible: true,
        type: "error",
        title: t("loanForm.errorTitle"),
        message: t("loanForm.errorMessage"),
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle={Platform.OS === "ios" ? "pageSheet" : "fullScreen"}
      statusBarTranslucent
      onShow={enforceImmersiveSystemBars}
      onRequestClose={() => {
        if (feedback?.visible) {
          handleFeedbackClose();
          return;
        }
        handleClose();
      }}
    >
      <SafeAreaView className="flex-1 bg-paper" edges={["top", "bottom"]}>
        <KeyboardAvoidingView
          behavior="padding"
          keyboardVerticalOffset={Platform.OS === "ios" ? 12 : 0}
          className="flex-1 relative"
        >
          {/* Top Header Bar */}
          <View className="px-5 pt-4 pb-2 flex-row items-center justify-between gap-2">
            <AnimatedPressable
              variant="chip"
              haptic="light"
              onPress={handleClose}
              hitSlop={12}
              className="flex-row items-center gap-1.5 py-2 px-3 rounded-full bg-white/80 border border-border shadow-xs shrink-0"
              accessibilityLabel={t("common.back")}
              accessibilityRole="button"
            >
              <Ionicons name="arrow-back" size={18} color="#173D35" />
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.78}
                className="text-xs font-extrabold text-forest-900"
              >
                {t("common.back")}
              </Text>
            </AnimatedPressable>

            <Text
              numberOfLines={1}
              className="flex-1 text-center text-base font-black text-forest-900 tracking-tight"
            >
              {t("loanForm.title")}
            </Text>

            <View style={{ width: 64 }} />
          </View>

          <ScrollView
            ref={scrollRef}
            className="flex-1 px-5"
            contentContainerStyle={{ paddingTop: 8, paddingBottom: 40 }}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
          >
            {/* Mascot Header */}
            <View className="items-center mb-4">
              <Frog mood="newLoan" size={84} />
              <Text className="text-xs font-medium text-slate-700 mt-1 text-center">
                {t("loanForm.subtitle")}
              </Text>
            </View>

            {/* 1. Borrower Selector Card */}
            <View
              onLayout={(e) => {
                fieldYRef.current.borrower = e.nativeEvent.layout.y;
              }}
            >
              <Text className="text-xs font-bold text-ink uppercase tracking-wider mb-2">
                {t("loanForm.borrowerLabel")}
              </Text>
            {selectedBorrower ? (
              <AnimatedPressable
                variant="card"
                haptic="light"
                containerClassName="mb-4"
                onPress={() => setIsBorrowerPickerOpen(true)}
                className="flex-row items-center justify-between p-3.5 rounded-2xl bg-white border border-forest/30 shadow-xs"
              >
                <View className="flex-row items-center gap-3 flex-1 min-w-0 mr-2">
                  <View className="w-10 h-10 rounded-full bg-emerald-100 items-center justify-center shrink-0">
                    <Ionicons name="person" size={18} color="#15803D" />
                  </View>
                  <View className="flex-1 min-w-0">
                    <Text
                      numberOfLines={1}
                      className="text-base font-black text-forest-900"
                    >
                      {selectedBorrower.name}
                    </Text>
                    <Text numberOfLines={1} className="text-xs text-slate-600">
                      {selectedBorrower.phone ||
                        selectedBorrower.address ||
                        t("loanForm.activeBorrower")}
                    </Text>
                  </View>
                </View>
                <View className="flex-row items-center gap-1 py-1.5 px-3 rounded-full bg-forest-900/10 shrink-0">
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.78}
                    className="text-xs font-bold text-forest-900"
                  >
                    {t("loanForm.changeBorrower")}
                  </Text>
                  <Ionicons name="chevron-down" size={13} color="#173D35" />
                </View>
              </AnimatedPressable>
            ) : (
              <View className="mb-4">
                <Animated.View style={borrowerShake.animatedStyle}>
                  <AnimatedPressable
                    variant="card"
                    haptic="light"
                    onPress={() => {
                      setFieldErrors((prev) => ({
                        ...prev,
                        borrower: undefined,
                      }));
                      setIsBorrowerPickerOpen(true);
                    }}
                    className={`flex-row items-center justify-between p-3.5 rounded-2xl bg-white border shadow-xs ${
                      fieldErrors.borrower
                        ? "border-danger bg-red-50/30"
                        : "border-dashed border-forest/50"
                    }`}
                  >
                    <View className="flex-row items-center gap-3 flex-1 min-w-0 mr-2">
                      <View
                        className={`w-10 h-10 rounded-full items-center justify-center shrink-0 ${
                          fieldErrors.borrower
                            ? "bg-red-100"
                            : "bg-forest-900/10"
                        }`}
                      >
                        <Ionicons
                          name="person-add"
                          size={18}
                          color={fieldErrors.borrower ? "#B83D3D" : "#173D35"}
                        />
                      </View>
                      <Text
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.72}
                        className={`flex-1 text-sm font-bold ${
                          fieldErrors.borrower
                            ? "text-danger"
                            : "text-forest-900"
                        }`}
                      >
                        {t("loanForm.selectBorrower")}
                      </Text>
                    </View>
                    <Ionicons
                      name="chevron-down"
                      size={18}
                      color={fieldErrors.borrower ? "#B83D3D" : "#173D35"}
                    />
                  </AnimatedPressable>
                </Animated.View>
                {fieldErrors.borrower && (
                  <View
                    accessibilityRole="alert"
                    accessibilityLiveRegion="polite"
                    className="flex-row items-center gap-1 mt-1.5 ml-1"
                  >
                    <Ionicons name="alert-circle" size={13} color="#B83D3D" />
                    <Text className="text-xs font-semibold text-danger flex-1">
                      {fieldErrors.borrower}
                    </Text>
                  </View>
                )}
              </View>
            )}
            </View>

            {/* 2. Principal Loan Amount */}
            <View
              onLayout={(e) => {
                fieldYRef.current.principal = e.nativeEvent.layout.y;
              }}
            >
              <Text className="text-xs font-bold text-ink uppercase tracking-wider mb-2">
                {t("loanForm.amountLabel")}
              </Text>
              <Animated.View style={principalShake.animatedStyle}>
                <View
                  className={`flex-row items-center rounded-2xl border bg-white px-4 py-3 shadow-xs mb-1 ${
                    fieldErrors.principal
                      ? "border-danger bg-red-50/20"
                      : "border-border"
                  }`}
                >
                  <Text className="text-2xl font-black text-forest-900 mr-2">₱</Text>
                  <TextInput
                    ref={principalInputRef}
                    placeholder="0.00"
                    placeholderTextColor="#9CA3AF"
                    value={principalInput}
                    onChangeText={(text) => {
                      setPrincipalInput(text);
                      if (fieldErrors.principal) {
                        setFieldErrors((prev) => ({
                          ...prev,
                          principal: undefined,
                        }));
                      }
                    }}
                    maxLength={11}
                    keyboardType="numeric"
                    className="flex-1 text-2xl font-black text-ink p-0"
                  />
                  {principalInput.length > 0 && (
                    <Pressable
                      onPress={() => {
                        setPrincipalInput("");
                        if (fieldErrors.principal) {
                          setFieldErrors((prev) => ({
                            ...prev,
                            principal: undefined,
                          }));
                        }
                      }}
                      hitSlop={12}
                      accessibilityRole="button"
                      accessibilityLabel={t("loanForm.clearAmountA11y")}
                    >
                      <Ionicons name="close-circle" size={20} color="#9CA3AF" />
                    </Pressable>
                  )}
                </View>
              </Animated.View>
              {fieldErrors.principal ? (
                <View
                  accessibilityRole="alert"
                  accessibilityLiveRegion="polite"
                  className="flex-row items-center gap-1 mb-3 ml-1"
                >
                  <Ionicons name="alert-circle" size={13} color="#B83D3D" />
                  <Text className="text-xs font-semibold text-danger flex-1">
                    {fieldErrors.principal}
                  </Text>
                </View>
              ) : (
                <View className="mb-3" />
              )}
            </View>

            {/* 3. Date Borrowed / Petsa sa Utang */}
            <View
              onLayout={(e) => {
                fieldYRef.current.loanDate = e.nativeEvent.layout.y;
              }}
            >
              <Text className="text-xs font-bold text-ink uppercase tracking-wider mb-2">
                {t("loanForm.dateBorrowedLabel")}
              </Text>
            <View className="flex-row gap-2 mb-2">
              {[
                { key: "today", label: t("loanForm.dateToday") },
                { key: "yesterday", label: t("loanForm.dateYesterday") },
                { key: "custom", label: t("loanForm.dateCustomize") },
              ].map((opt) => (
                <AnimatedPressable
                  key={opt.key}
                  variant="chip"
                  containerClassName="flex-1"
                  className={`min-h-[40px] py-2.5 px-1.5 rounded-xl border items-center justify-center ${
                    loanDateMode === opt.key
                      ? "bg-forest-900 border-forest-900"
                      : "bg-white border-border"
                  }`}
                  onPress={() => {
                    setLoanDateMode(opt.key as any);
                    setFieldErrors((prev) => ({
                      ...prev,
                      loanDate: undefined,
                      dueDate: undefined,
                    }));
                    if (opt.key === "custom" && !customLoanDate) {
                      setCustomLoanDate(getLocalDateString());
                    }
                  }}
                >
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.78}
                    className={`text-xs font-bold ${
                      loanDateMode === opt.key ? "text-white" : "text-ink"
                    }`}
                  >
                    {opt.label}
                  </Text>
                </AnimatedPressable>
              ))}
            </View>
            {loanDateMode === "custom" && (
              <View className="mb-4">
                <Animated.View style={loanDateShake.animatedStyle}>
                  <TextInput
                    ref={customLoanDateRef}
                    placeholder={t("loanForm.datePlaceholder")}
                    placeholderTextColor="#9CA3AF"
                    value={customLoanDate}
                    onChangeText={(text) => {
                      setCustomLoanDate(text);
                      if (fieldErrors.loanDate || fieldErrors.dueDate) {
                        setFieldErrors((prev) => ({
                          ...prev,
                          loanDate: undefined,
                          dueDate: undefined,
                        }));
                      }
                    }}
                    maxLength={10}
                    className={`rounded-xl border bg-white px-3.5 py-2.5 text-sm text-ink ${
                      fieldErrors.loanDate
                        ? "border-danger bg-red-50/20"
                        : "border-border"
                    }`}
                  />
                </Animated.View>
                {fieldErrors.loanDate ? (
                  <View
                    accessibilityRole="alert"
                    accessibilityLiveRegion="polite"
                    className="flex-row items-center gap-1 mt-1.5 ml-1"
                  >
                    <Ionicons name="alert-circle" size={13} color="#B83D3D" />
                    <Text className="text-xs font-semibold text-danger flex-1">
                      {fieldErrors.loanDate}
                    </Text>
                  </View>
                ) : (
                  <Text className="text-[11px] text-slate-500 mt-1">
                    {t("loanForm.dateFormatHint")}
                  </Text>
                )}
              </View>
            )}
            </View>

            {/* 4. Interest Fee */}
            <Text className="text-xs font-bold text-ink uppercase tracking-wider mb-2 mt-2">
              {t("loanForm.interestLabel")}
            </Text>
            {/* Primary Mode Tabs */}
            <View className="flex-row gap-2 mb-3">
              {[
                { key: "none", label: t("loanForm.interestNone") },
                { key: "fixed_amount", label: t("loanForm.interestFixed") },
                { key: "percentage", label: t("loanForm.interestPercent") },
              ].map((tab) => {
                const isSelected =
                  tab.key === "percentage"
                    ? isPercentageMode
                    : interestType === tab.key;
                return (
                  <AnimatedPressable
                    key={tab.key}
                    variant="chip"
                    containerClassName="flex-1"
                    className={`min-h-[40px] py-2.5 px-1.5 rounded-xl border items-center justify-center ${
                      isSelected
                        ? "bg-bai border-bai"
                        : "bg-white border-border"
                    }`}
                    onPress={() => {
                      if (fieldErrors.dueDate) {
                        setFieldErrors((prev) => ({
                          ...prev,
                          dueDate: undefined,
                        }));
                      }
                      if (tab.key === "percentage") {
                        if (!isPercentageMode) {
                          setInterestType("percentage_monthly");
                          setTermUnits("1");
                        }
                      } else {
                        setInterestType(tab.key as LoanInterestType);
                      }
                    }}
                  >
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.68}
                      className={`text-xs font-bold text-center ${
                        isSelected ? "text-white" : "text-ink"
                      }`}
                    >
                      {tab.label}
                    </Text>
                  </AnimatedPressable>
                );
              })}
            </View>

            {/* Fixed Fee Input */}
            {interestType === "fixed_amount" && (
              <View className="mb-4 p-3.5 rounded-2xl bg-white border border-border shadow-xs">
                <Text className="text-xs font-bold text-ink uppercase tracking-wider mb-2">
                  {t("loanForm.fixedFeeLabel")}
                </Text>
                <View className="flex-row items-center rounded-xl border border-border bg-white px-3.5 py-2.5">
                  <Text className="text-base font-black text-forest-900 mr-2">
                    ₱
                  </Text>
                  <TextInput
                    placeholder={t("loanForm.fixedFeePlaceholder")}
                    placeholderTextColor="#9CA3AF"
                    value={fixedFeeInput}
                    onChangeText={setFixedFeeInput}
                    keyboardType="numeric"
                    className="flex-1 text-base font-bold text-ink p-0"
                  />
                </View>
              </View>
            )}

            {/* Percentage Interest Configuration */}
            {isPercentageMode && (
              <View className="mb-4 p-3.5 rounded-2xl bg-white border border-border shadow-xs gap-3">
                {/* Sub-period Selector */}
                <View>
                  <Text className="text-xs font-bold text-slate-600 uppercase tracking-wider mb-2">
                    {t("loanForm.interestTypeLabel")}
                  </Text>
                  <View className="flex-row flex-wrap gap-2">
                    {[
                      {
                        key: "percentage_flat",
                        label: t("loanForm.periodFlat"),
                      },
                      {
                        key: "percentage_monthly",
                        label: t("loanForm.periodMonthly"),
                      },
                      {
                        key: "percentage_weekly",
                        label: t("loanForm.periodWeekly"),
                      },
                      {
                        key: "percentage_daily",
                        label: t("loanForm.periodDaily"),
                      },
                    ].map((opt) => (
                      <Pressable
                        key={opt.key}
                        className={`py-2 px-3 rounded-xl border ${
                          interestType === opt.key
                            ? "bg-forest-900 border-forest-900"
                            : "bg-white border-border"
                        }`}
                        onPress={() => {
                          setInterestType(opt.key as LoanInterestType);
                          if (fieldErrors.dueDate) {
                            setFieldErrors((prev) => ({
                              ...prev,
                              dueDate: undefined,
                            }));
                          }
                          if (opt.key === "percentage_daily") setTermUnits("15");
                          else if (opt.key === "percentage_weekly")
                            setTermUnits("4");
                          else if (opt.key === "percentage_monthly")
                            setTermUnits("1");
                        }}
                      >
                        <Text
                          numberOfLines={1}
                          adjustsFontSizeToFit
                          minimumFontScale={0.78}
                          className={`text-xs font-bold ${
                            interestType === opt.key ? "text-white" : "text-ink"
                          }`}
                        >
                          {opt.label}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </View>

                {/* Percentage Rate Input */}
                <View>
                  <Text className="text-xs font-bold text-slate-600 uppercase tracking-wider mb-2">
                    {interestType === "percentage_daily"
                      ? t("loanForm.rateDailyLabel")
                      : interestType === "percentage_weekly"
                        ? t("loanForm.rateWeeklyLabel")
                        : interestType === "percentage_monthly"
                          ? t("loanForm.rateMonthlyLabel")
                          : t("loanForm.rateFlatLabel")}
                  </Text>
                  <View className="flex-row items-center rounded-xl border border-border bg-white px-3.5 py-2.5">
                    <TextInput
                      placeholder={
                        interestType === "percentage_daily"
                          ? t("loanForm.rateDailyPlaceholder")
                          : t("loanForm.rateOtherPlaceholder")
                      }
                      placeholderTextColor="#9CA3AF"
                      value={percentageRateInput}
                      onChangeText={(text) => {
                        const cleaned = text.replace(/[^0-9.]/g, "").slice(0, 5);
                        setPercentageRateInput(cleaned);
                      }}
                      maxLength={5}
                      keyboardType="numeric"
                      className="flex-1 text-base font-bold text-ink p-0"
                    />
                    <Text className="text-base font-bold text-slate-600 ml-2">
                      %
                    </Text>
                  </View>
                </View>

                {/* Term Units for periodic percentage */}
                {interestType === "percentage_daily" && (
                  <View>
                    <Text className="text-xs font-bold text-slate-600 uppercase tracking-wider mb-2">
                      {t("loanForm.termDaysLabel")}
                    </Text>
                    <View className="flex-row gap-1.5">
                      {[
                        { key: "7", label: t("loanForm.termDayOption", { count: 7 }) },
                        { key: "15", label: t("loanForm.termDayOption", { count: 15 }) },
                        { key: "30", label: t("loanForm.termDayOption", { count: 30 }) },
                        { key: "60", label: t("loanForm.termDayOption", { count: 60 }) },
                      ].map((opt) => (
                        <Pressable
                          key={opt.key}
                          className={`flex-1 min-h-[38px] py-2 px-1 rounded-xl border items-center justify-center ${
                            termUnits === opt.key
                              ? "bg-forest-900 border-forest-900"
                              : "bg-white border-border"
                          }`}
                          onPress={() => setTermUnits(opt.key)}
                        >
                          <Text
                            numberOfLines={1}
                            adjustsFontSizeToFit
                            minimumFontScale={0.68}
                            className={`text-xs font-bold ${
                              termUnits === opt.key ? "text-white" : "text-ink"
                            }`}
                          >
                            {opt.label}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  </View>
                )}

                {interestType === "percentage_weekly" && (
                  <View>
                    <Text className="text-xs font-bold text-slate-600 uppercase tracking-wider mb-2">
                      {t("loanForm.termWeeksLabel")}
                    </Text>
                    <View className="flex-row gap-1.5">
                      {[
                        { key: "1", label: t("loanForm.termWeekOne", { count: 1 }) },
                        { key: "2", label: t("loanForm.termWeekMany", { count: 2 }) },
                        { key: "3", label: t("loanForm.termWeekMany", { count: 3 }) },
                        { key: "4", label: t("loanForm.termWeekMany", { count: 4 }) },
                      ].map((opt) => (
                        <Pressable
                          key={opt.key}
                          className={`flex-1 min-h-[38px] py-2 px-1 rounded-xl border items-center justify-center ${
                            termUnits === opt.key
                              ? "bg-forest-900 border-forest-900"
                              : "bg-white border-border"
                          }`}
                          onPress={() => setTermUnits(opt.key)}
                        >
                          <Text
                            numberOfLines={1}
                            adjustsFontSizeToFit
                            minimumFontScale={0.68}
                            className={`text-xs font-bold ${
                              termUnits === opt.key ? "text-white" : "text-ink"
                            }`}
                          >
                            {opt.label}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  </View>
                )}

                {interestType === "percentage_monthly" && (
                  <View>
                    <Text className="text-xs font-bold text-slate-600 uppercase tracking-wider mb-2">
                      {t("loanForm.termMonthsLabel")}
                    </Text>
                    <View className="flex-row gap-1.5">
                      {[
                        { key: "1", label: t("loanForm.termMonthOne", { count: 1 }) },
                        { key: "2", label: t("loanForm.termMonthMany", { count: 2 }) },
                        { key: "3", label: t("loanForm.termMonthMany", { count: 3 }) },
                        { key: "6", label: t("loanForm.termMonthMany", { count: 6 }) },
                      ].map((opt) => (
                        <Pressable
                          key={opt.key}
                          className={`flex-1 min-h-[38px] py-2 px-1 rounded-xl border items-center justify-center ${
                            termUnits === opt.key
                              ? "bg-forest-900 border-forest-900"
                              : "bg-white border-border"
                          }`}
                          onPress={() => setTermUnits(opt.key)}
                        >
                          <Text
                            numberOfLines={1}
                            adjustsFontSizeToFit
                            minimumFontScale={0.68}
                            className={`text-xs font-bold ${
                              termUnits === opt.key ? "text-white" : "text-ink"
                            }`}
                          >
                            {opt.label}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  </View>
                )}
              </View>
            )}

            {/* 5. Due Date / Deadline */}
            {["none", "fixed_amount", "percentage_flat"].includes(
              interestType,
            ) ? (
              <View
                className="mb-4"
                onLayout={(e) => {
                  fieldYRef.current.dueDate = e.nativeEvent.layout.y;
                }}
              >
                <Text className="text-xs font-bold text-ink uppercase tracking-wider mb-2">
                  {t("loanForm.dueDateLabel")}
                </Text>
                <View className="flex-row flex-wrap gap-2 mb-2">
                  {[
                    { key: "15", label: t("loanForm.termDayOption", { count: 15 }) },
                    { key: "30", label: t("loanForm.termDayOption", { count: 30 }) },
                    { key: "60", label: t("loanForm.termDayOption", { count: 60 }) },
                    { key: "custom", label: t("loanForm.dateCustomize") },
                    { key: "none", label: t("common.noDueDate") },
                  ].map((opt) => (
                    <Pressable
                      key={opt.key}
                      className={`py-2 px-3 rounded-xl border ${
                        dueDateDays === opt.key
                          ? "bg-forest-900 border-forest-900"
                          : "bg-white border-border"
                      }`}
                      onPress={() => {
                        setDueDateDays(opt.key as any);
                        setFieldErrors((prev) => ({
                          ...prev,
                          dueDate: undefined,
                        }));
                        if (opt.key === "custom" && !customDueDate) {
                          setCustomDueDate(addDays(effectiveLoanDate, 30));
                        }
                      }}
                    >
                      <Text
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.78}
                        className={`text-xs font-bold ${
                          dueDateDays === opt.key ? "text-white" : "text-ink"
                        }`}
                      >
                        {opt.label}
                      </Text>
                    </Pressable>
                  ))}
                </View>
                {dueDateDays === "custom" && (
                  <View className="mb-2">
                    <Animated.View style={dueDateShake.animatedStyle}>
                      <TextInput
                        ref={customDueDateRef}
                        placeholder={t("loanForm.dueDatePlaceholder")}
                        placeholderTextColor="#9CA3AF"
                        value={customDueDate}
                        onChangeText={(text) => {
                          setCustomDueDate(text);
                          if (fieldErrors.dueDate) {
                            setFieldErrors((prev) => ({
                              ...prev,
                              dueDate: undefined,
                            }));
                          }
                        }}
                        maxLength={10}
                        className={`rounded-xl border bg-white px-3.5 py-2.5 text-sm text-ink ${
                          fieldErrors.dueDate
                            ? "border-danger bg-red-50/20"
                            : "border-border"
                        }`}
                      />
                    </Animated.View>
                    {fieldErrors.dueDate ? (
                      <View
                        accessibilityRole="alert"
                        accessibilityLiveRegion="polite"
                        className="flex-row items-center gap-1 mt-1.5 ml-1"
                      >
                        <Ionicons
                          name="alert-circle"
                          size={13}
                          color="#B83D3D"
                        />
                        <Text className="text-xs font-semibold text-danger flex-1">
                          {fieldErrors.dueDate}
                        </Text>
                      </View>
                    ) : (
                      <Text className="text-[11px] text-slate-500 mt-1">
                        {t("loanForm.dateFormatHint")}
                      </Text>
                    )}
                  </View>
                )}
                {previewDueDate && (
                  <Text className="text-xs font-medium text-emerald-800">
                    {t("loanForm.deadline", { date: previewDueDate })}
                  </Text>
                )}
              </View>
            ) : (
              <View className="mb-4 p-3 rounded-xl bg-forest-900/5 border border-forest-900/10 flex-row items-center justify-between">
                <View className="flex-1 min-w-0 mr-2">
                  <Text className="text-[10px] font-bold text-slate-600 uppercase">
                    {t("loanForm.autoDueDateLabel")}
                  </Text>
                  <Text className="text-xs font-black text-forest-900 mt-0.5">
                    {previewDueDate || t("loanForm.autoDueDateFallback")}
                  </Text>
                </View>
                <Ionicons
                  name="calendar"
                  size={16}
                  color="#173D35"
                  style={{ flexShrink: 0 }}
                />
              </View>
            )}

            {/* 6. Notes (Optional) */}
            <Text className="text-xs font-bold text-ink uppercase tracking-wider mb-2">
              {t("loanForm.notesLabel")}
            </Text>
            <TextInput
              placeholder={t("loanForm.notesPlaceholder")}
              placeholderTextColor="#9CA3AF"
              value={loanNotes}
              onChangeText={setLoanNotes}
              className="rounded-xl border border-border bg-white px-3.5 py-3 text-sm text-ink mb-5"
            />

            {/* 7. Calculation Summary Preview */}
            <View
              className="rounded-2xl bg-white border overflow-hidden mb-6"
              style={{ borderColor: "#95CCA7" }}
            >
              <View className="p-4 gap-2 bg-white">
                <View className="flex-row items-center justify-between pb-2 border-b border-border/60">
                  <Text className="text-xs font-black text-forest-900 uppercase tracking-wider">
                    {t("loanForm.summaryTitle")}
                  </Text>
                  <View className="flex-row items-center gap-1">
                    <Ionicons
                      name="calendar-outline"
                      size={13}
                      color="#66716D"
                    />
                    <Text className="text-xs font-semibold text-slate-600">
                      {effectiveLoanDate}
                    </Text>
                  </View>
                </View>

                <View className="flex-row justify-between items-center gap-3">
                  <Text className="flex-1 min-w-0 text-xs text-slate-600">
                    {t("loanForm.summaryPrincipal")}
                  </Text>
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.75}
                    style={{ fontVariant: ["tabular-nums"] }}
                    className="text-sm font-bold text-ink shrink max-w-[55%] text-right"
                  >
                    {formatPHP(principalMinor)}
                  </Text>
                </View>

                <View className="flex-row justify-between items-center gap-3">
                  <View className="flex-1 min-w-0">
                    <Text className="text-xs text-slate-600">
                      {t("loanForm.summaryInterest")}
                    </Text>
                    {termExplanation ? (
                      <Text className="text-[10px] text-amber-700 font-medium">
                        {termExplanation}
                      </Text>
                    ) : null}
                  </View>
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.75}
                    style={{ fontVariant: ["tabular-nums"] }}
                    className="text-sm font-bold text-amber-700 shrink max-w-[55%] text-right"
                  >
                    +{formatPHP(calculatedFeeMinor)}
                  </Text>
                </View>

                {previewDueDate ? (
                  <View className="flex-row justify-between items-center gap-3">
                    <Text className="flex-1 min-w-0 text-xs text-slate-600">
                      {t("loanForm.summaryDueDate")}
                    </Text>
                    <Text className="text-xs font-bold text-forest-900 shrink-0">
                      {previewDueDate}
                    </Text>
                  </View>
                ) : null}
              </View>

              <View
                className="px-4 py-3.5 border-t flex-row justify-between items-baseline gap-3"
                style={{
                  backgroundColor: "#F1FAF4",
                  borderTopColor: "#D5ECDD",
                }}
              >
                <View className="shrink-0">
                  <Text className="text-sm font-black text-forest-900">
                    {t("loanForm.summaryTotalTitle")}
                  </Text>
                  <Text
                    className="text-[10px] font-medium"
                    style={{ color: "#4A6157" }}
                  >
                    {t("loanForm.summaryTotalSubtitle")}
                  </Text>
                </View>
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.72}
                  style={{ fontVariant: ["tabular-nums"] }}
                  className="flex-1 min-w-0 text-right text-xl font-black text-forest-900"
                >
                  {formatPHP(totalLoanDueMinor)}
                </Text>
              </View>
            </View>

            {/* Submit Button */}
            <AnimatedPressable
              variant="button"
              haptic="none"
              disabled={isSubmitting}
              containerClassName="mb-8"
              className={`min-h-[52px] py-4 px-4 rounded-2xl items-center justify-center shadow-xs ${
                !selectedBorrowerId || principalMinor <= 0
                  ? "bg-slate-300"
                  : "bg-forest-900"
              }`}
              onPress={handleSave}
              accessibilityRole="button"
            >
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.78}
                className={`font-extrabold text-base text-center ${
                  !selectedBorrowerId || principalMinor <= 0
                    ? "text-slate-600"
                    : "text-white"
                }`}
              >
                {isSubmitting
                  ? t("loanForm.submitRecording")
                  : !selectedBorrowerId
                  ? t("loanForm.submitSelectBorrower")
                  : principalMinor <= 0
                  ? t("loanForm.submitEnterAmount")
                  : t("loanForm.submitSave")}
              </Text>
            </AnimatedPressable>
          </ScrollView>

          {/* Borrower Selector Picker Modal */}
          <Modal
            visible={isBorrowerPickerOpen}
            animationType="slide"
            presentationStyle={
              Platform.OS === "ios" ? "pageSheet" : "fullScreen"
            }
            statusBarTranslucent
            onShow={enforceImmersiveSystemBars}
            onRequestClose={() => setIsBorrowerPickerOpen(false)}
          >
            <SafeAreaView className="flex-1 bg-paper" edges={["top", "bottom"]}>
              <KeyboardAvoidingView
                behavior="padding"
                keyboardVerticalOffset={Platform.OS === "ios" ? 12 : 0}
                className="flex-1"
              >
                <View className="px-5 pt-4 pb-3 flex-row items-center justify-between border-b border-border/40">
                <Pressable
                  onPress={() => setIsBorrowerPickerOpen(false)}
                  hitSlop={12}
                  accessibilityRole="button"
                  accessibilityLabel={t("common.close")}
                  className="w-9 h-9 rounded-full bg-white/80 border border-border items-center justify-center shadow-xs"
                >
                  <Ionicons name="close" size={20} color="#173D35" />
                </Pressable>

                <Text
                  numberOfLines={1}
                  className="flex-1 text-center text-base font-black text-forest-900"
                >
                  {t("loanForm.pickerTitle")}
                </Text>

                <View style={{ width: 36 }} />
              </View>

              <View className="flex-1 px-5 pt-3">
                {/* Search Bar */}
                <View className="flex-row items-center px-3.5 py-2.5 rounded-2xl bg-white border border-border shadow-xs mb-3">
                  <Ionicons
                    name="search"
                    size={18}
                    color="#66716D"
                    style={{ marginRight: 8 }}
                  />
                  <TextInput
                    placeholder={t("loanForm.pickerSearchPlaceholder")}
                    placeholderTextColor="#9CA3AF"
                    value={borrowerSearch}
                    onChangeText={setBorrowerSearch}
                    className="flex-1 text-sm text-ink"
                    autoFocus
                  />
                  {borrowerSearch.length > 0 && (
                    <Pressable onPress={() => setBorrowerSearch("")} hitSlop={8}>
                      <Ionicons name="close-circle" size={18} color="#9CA3AF" />
                    </Pressable>
                  )}
                </View>

                {/* Quick Add Borrower Button */}
                <Pressable
                  onPress={() => {
                    setIsBorrowerPickerOpen(false);
                    onClose();
                    onAddBorrowerPress?.();
                  }}
                  className="flex-row items-center justify-between p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 mb-3 active:bg-emerald-100"
                >
                  <View className="flex-row items-center gap-2.5 flex-1 min-w-0 mr-2">
                    <View className="w-8 h-8 rounded-full bg-forest items-center justify-center shrink-0">
                      <Ionicons name="person-add" size={15} color="#FFFFFF" />
                    </View>
                    <View className="flex-1 min-w-0">
                      <Text
                        numberOfLines={1}
                        className="text-xs font-black text-forest-900"
                      >
                        {t("loanForm.pickerAddNewTitle")}
                      </Text>
                      <Text
                        numberOfLines={1}
                        className="text-[11px] text-emerald-800"
                      >
                        {t("loanForm.pickerAddNewSubtitle")}
                      </Text>
                    </View>
                  </View>
                  <Ionicons name="chevron-forward" size={16} color="#15803D" />
                </Pressable>

                {/* List of Borrowers */}
                <ScrollView
                  className="flex-1"
                  contentContainerStyle={{ paddingBottom: 30 }}
                  keyboardShouldPersistTaps="handled"
                  keyboardDismissMode="on-drag"
                  automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
                >
                  {filteredBorrowers.length === 0 ? (
                    <View className="p-8 rounded-2xl bg-white border border-border items-center justify-center gap-2 mt-2">
                      <Frog mood="searchEmpty" size={68} />
                      <Text className="text-sm font-bold text-forest-900 text-center">
                        {t("loanForm.pickerEmptyTitle")}
                      </Text>
                      <Text className="text-xs text-slate-600 text-center">
                        {borrowerSearch
                          ? t("loanForm.pickerEmptySearchBody", {
                              query: borrowerSearch,
                            })
                          : t("loanForm.pickerEmptyBody")}
                      </Text>
                    </View>
                  ) : (
                    <View className="gap-2">
                      {filteredBorrowers.map((b) => {
                        const isSelected = b.id === selectedBorrowerId;
                        const tagMatch = b.notes?.match(/^\[(.*?)\]/);
                        const tag = tagMatch ? tagMatch[1] : null;

                        return (
                          <Pressable
                            key={b.id}
                            onPress={() => {
                              setSelectedBorrowerId(b.id);
                              setFieldErrors((prev) => ({
                                ...prev,
                                borrower: undefined,
                              }));
                              setIsBorrowerPickerOpen(false);
                            }}
                            className={`flex-row items-center justify-between p-3.5 rounded-2xl border shadow-xs ${
                              isSelected
                                ? "bg-forest-900/5 border-forest-900"
                                : "bg-white border-border active:border-forest"
                            }`}
                          >
                            <View className="flex-row items-center gap-3 flex-1 min-w-0 mr-2">
                              <View
                                className={`w-10 h-10 rounded-full items-center justify-center shrink-0 ${
                                  isSelected ? "bg-forest-900" : "bg-forest-900/10"
                                }`}
                              >
                                <Ionicons
                                  name="person"
                                  size={18}
                                  color={isSelected ? "#FFFFFF" : "#173D35"}
                                />
                              </View>
                              <View className="flex-1 min-w-0">
                                <View className="flex-row items-center gap-2">
                                  <Text
                                    numberOfLines={1}
                                    className="shrink text-base font-extrabold text-forest-900"
                                  >
                                    {b.name}
                                  </Text>
                                  {tag && (
                                    <View className="px-2 py-0.5 rounded bg-emerald-100 border border-emerald-200 shrink-0">
                                      <Text className="text-[10px] font-bold text-emerald-800">
                                        {formatBorrowerTag(tag)}
                                      </Text>
                                    </View>
                                  )}
                                </View>
                                <Text
                                  numberOfLines={1}
                                  className="text-xs text-slate-600 mt-0.5"
                                >
                                  {b.phone ||
                                    b.address ||
                                    t("loanForm.activeBorrower")}
                                </Text>
                              </View>
                            </View>
                            {isSelected ? (
                              <Ionicons
                                name="checkmark-circle"
                                size={20}
                                color="#173D35"
                              />
                            ) : (
                              <Ionicons
                                name="chevron-forward"
                                size={18}
                                color="#287A63"
                              />
                            )}
                          </Pressable>
                        );
                      })}
                    </View>
                  )}
                </ScrollView>
              </View>
              </KeyboardAvoidingView>
            </SafeAreaView>
          </Modal>

          {/* Feedback Modal for success/error alerts */}
          {feedback && (
            <FeedbackModal
              visible={feedback.visible}
              type={feedback.type}
              mood={
                feedback.mood ||
                (feedback.type === "success" ? "celebrate" : "thinking")
              }
              title={feedback.title}
              message={feedback.message}
              buttonText={
                feedback.buttonText ||
                (feedback.type === "success"
                  ? t("loanForm.done")
                  : t("loanForm.tryAgain"))
              }
              onClose={handleFeedbackClose}
            />
          )}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}