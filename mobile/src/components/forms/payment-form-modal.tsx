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
import { Loan, Payment } from "@/types/database";
import { paymentHelper } from "@/db-helpers/payments";
import {
  formatPHP,
  allocatePayment,
} from "@/services/interest/calculateInterest";
import { calculateLoanBalance } from "@/services/balance/calculateBalance";
import {
  getLocalDateString,
  addDays,
  isValidDateString,
} from "@/services/date/dateUtils";
import { Frog, FrogMood } from "@/components/frog";
import { FeedbackModal } from "@/components/feedback-modal";
import { showFrogConfirmation } from "@/components/frog-confirmation";
import { generateUUID } from "@/services/uuid";
import { enforceImmersiveSystemBars } from "@/utils/system-bars";
import { useShake } from "@/hooks/use-shake";
import { AnimatedPressable } from "@/components/animated-pressable";

interface PaymentFormModalProps {
  visible: boolean;
  loan: Loan | null;
  borrowerName?: string;
  allPayments?: Payment[];
  onClose: () => void;
  onSuccess?: () => void;
}

export function PaymentFormModal({
  visible,
  loan,
  borrowerName,
  allPayments = [],
  onClose,
  onSuccess,
}: PaymentFormModalProps) {
  const db = useSQLiteContext();
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const amountInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const customDateInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const fieldYRef = useRef<{ amount: number; customDate: number }>({
    amount: 0,
    customDate: 0,
  });
  const focusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const amountShake = useShake();
  const customDateShake = useShake();

  const [payAmountInput, setPayAmountInput] = useState("");
  const [paymentDateMode, setPaymentDateMode] = useState<
    "today" | "yesterday" | "custom"
  >("today");
  const [customPaymentDate, setCustomPaymentDate] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<"Cash" | "GCash" | "Bank">(
    "Cash",
  );
  const [paymentReference, setPaymentReference] = useState("");
  const [paymentNotes, setPaymentNotes] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{
    amount?: string;
    customDate?: string;
  }>({});
  const [feedback, setFeedback] = useState<{
    visible: boolean;
    type: "success" | "error";
    mood?: FrogMood;
    title: string;
    message: string;
    buttonText?: string;
  } | null>(null);

  const modalKey = visible ? (loan?.id ?? "open") : "closed";
  const [prevModalKey, setPrevModalKey] = useState(modalKey);
  if (modalKey !== prevModalKey) {
    setPrevModalKey(modalKey);
    if (visible) {
      setPayAmountInput("");
      setPaymentDateMode("today");
      setCustomPaymentDate("");
      setPaymentMethod("Cash");
      setPaymentReference("");
      setPaymentNotes("");
      setFieldErrors({});
      setFeedback(null);
      setIsSubmitting(false);
    }
  }

  const clearFocusTimer = () => {
    if (focusTimerRef.current) {
      clearTimeout(focusTimerRef.current);
      focusTimerRef.current = null;
    }
  };

  useEffect(() => clearFocusTimer, []);

  const focusInvalidField = (
    field: "amount" | "customDate",
    triggerShake: () => void,
    inputRef: React.RefObject<ComponentRef<typeof TextInput> | null> | null,
    message: string,
  ) => {
    clearFocusTimer();
    scrollRef.current?.scrollTo({
      y: Math.max(0, fieldYRef.current[field] - 24),
      animated: true,
    });
    AccessibilityInfo.announceForAccessibility(message);
    focusTimerRef.current = setTimeout(() => {
      focusTimerRef.current = null;
      triggerShake();
      inputRef?.current?.focus();
    }, 180);
  };

  const loanPayments = loan
    ? allPayments.filter((p) => p.loan_id === loan.id)
    : [];
  const balance = loan
    ? calculateLoanBalance(loan, loanPayments)
    : {
        remainingBalanceMinor: 0,
        interestRemainingMinor: 0,
        principalRemainingMinor: 0,
        isOverdue: false,
      };

  const parsedPay = parseFloat(payAmountInput.replace(/,/g, "")) || 0;
  const payAmountMinor = Math.round(parsedPay * 100);

  const isOverpaid = payAmountMinor > balance.remainingBalanceMinor;

  const resetForm = () => {
    clearFocusTimer();
    setPayAmountInput("");
    setPaymentDateMode("today");
    setCustomPaymentDate("");
    setPaymentMethod("Cash");
    setPaymentReference("");
    setPaymentNotes("");
    setFieldErrors({});
    setIsSubmitting(false);
  };

  const handleClose = () => {
    if (isSubmitting) return;
    resetForm();
    onClose();
  };

  const handleFeedbackClose = () => {
    const wasSuccess = feedback?.type === "success";
    setFeedback(null);
    if (wasSuccess) {
      resetForm();
      onClose();
      onSuccess?.();
    }
  };

  const handleSave = async () => {
    if (!loan || isSubmitting) return;

    if (payAmountMinor <= 0) {
      const msg = "Please enter the payment amount.";
      setFieldErrors((prev) => ({ ...prev, amount: msg }));
      focusInvalidField("amount", amountShake.triggerShake, amountInputRef, msg);
      return;
    }

    if (isOverpaid) {
      const msg = `Amount cannot exceed balance (${formatPHP(balance.remainingBalanceMinor)}).`;
      focusInvalidField("amount", amountShake.triggerShake, amountInputRef, msg);
      return;
    }

    const todayStr = getLocalDateString();
    let paymentDateStr = todayStr;
    if (paymentDateMode === "yesterday") {
      paymentDateStr = addDays(todayStr, -1);
    } else if (paymentDateMode === "custom") {
      const trimmed = customPaymentDate.trim();
      if (!isValidDateString(trimmed)) {
        const msg = "Please use YYYY-MM-DD format (example: 2026-10-15).";
        setFieldErrors((prev) => ({ ...prev, customDate: msg }));
        focusInvalidField(
          "customDate",
          customDateShake.triggerShake,
          customDateInputRef,
          msg,
        );
        return;
      }
      paymentDateStr = trimmed;
    }

    if (loan.loan_date && paymentDateStr < loan.loan_date) {
      const msg = `Payment date (${paymentDateStr}) cannot be earlier than loan date (${loan.loan_date}).`;
      setFieldErrors((prev) => ({ ...prev, customDate: msg }));
      focusInvalidField(
        "customDate",
        customDateShake.triggerShake,
        paymentDateMode === "custom" ? customDateInputRef : null,
        msg,
      );
      return;
    }

    setFieldErrors({});
    Keyboard.dismiss();
    setIsSubmitting(true);
    try {
      // Allocate against remaining uncollected interest
      const allocation = allocatePayment(
        payAmountMinor,
        balance.interestRemainingMinor,
      );
      const id = generateUUID();

      await paymentHelper.create(db, {
        id,
        loan_id: loan.id,
        amount_minor: payAmountMinor,
        payment_date: paymentDateStr,
        payment_method: paymentMethod,
        reference: paymentReference.trim() || null,
        notes: paymentNotes.trim() || null,
        allocation_json: JSON.stringify(allocation),
        sync_status: "pending",
      });

      const remainingAfter = Math.max(
        0,
        balance.remainingBalanceMinor - payAmountMinor,
      );

      if (remainingAfter === 0) {
        setFeedback({
          visible: true,
          type: "success",
          mood: "celebrate",
          title: "Impas Na! Fully Paid",
          message: `${borrowerName || "Borrower"}'s loan is completely settled (${formatPHP(
            payAmountMinor,
          )} paid).`,
          buttonText: "Awesome!",
        });
      } else {
        resetForm();
        onClose();
        onSuccess?.();
        showFrogConfirmation({
          type: "success",
          mood: "payment",
          title: "Payment Recorded!",
          message: `${formatPHP(payAmountMinor)} paid · ${formatPHP(remainingAfter)} left`,
          delayMs: Platform.OS === "ios" ? 320 : 180,
        });
      }
    } catch (err) {
      console.error("Failed to record payment:", err);
      setFeedback({
        visible: true,
        type: "error",
        mood: "thinking",
        title: "Error",
        message: "There was a problem saving this payment. Please try again.",
        buttonText: "Try Again",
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
              className="flex-row items-center gap-1.5 py-2 px-3 rounded-full bg-white/80 border border-border shadow-xs"
              accessibilityLabel="Back"
              accessibilityRole="button"
            >
              <Ionicons name="arrow-back" size={18} color="#173D35" />
              <Text className="text-xs font-extrabold text-forest-900">Back</Text>
            </AnimatedPressable>

            <Text
              numberOfLines={1}
              className="flex-1 text-center text-base font-black text-forest-900 tracking-tight"
            >
              Record Payment
            </Text>

            <View style={{ width: 64 }} />
          </View>

          <ScrollView
            ref={scrollRef}
            className="flex-1 px-5"
            contentContainerStyle={{ paddingTop: 8, paddingBottom: 24 }}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
          >
            {/* Mascot Header */}
            <View className="items-center mb-4">
              <Frog
                mood={
                  isOverpaid
                    ? "warning"
                    : payAmountMinor > 0
                    ? "celebrate"
                    : "payment"
                }
                size={88}
              />
              <Text className="text-xs font-medium text-slate-700 mt-2 text-center">
                Record payment to deduct from remaining balance.
              </Text>
            </View>

            {/* Borrower & Balance Info Card */}
            {loan && (
              <View
                className="rounded-2xl bg-white border mb-4 overflow-hidden"
                style={{
                  borderColor: balance.isOverdue ? "#E5A8A8" : "#95CCA7",
                }}
              >
                <View className="px-4 py-3 flex-row items-center justify-between gap-2 bg-white">
                  <Text
                    numberOfLines={1}
                    className="text-base font-black text-forest-900 flex-1 min-w-0"
                  >
                    {borrowerName || "Borrower"}
                  </Text>
                  <View
                    className="px-2.5 py-0.5 rounded-full shrink-0"
                    style={{
                      backgroundColor: balance.isOverdue
                        ? "#FEE2E2"
                        : "#DCFCE7",
                    }}
                  >
                    <Text
                      className="text-[11px] font-extrabold"
                      style={{
                        color: balance.isOverdue ? "#991B1B" : "#14532D",
                      }}
                    >
                      {balance.isOverdue ? "Overdue" : "Active"}
                    </Text>
                  </View>
                </View>
                <View
                  className="px-4 py-3 border-t flex-row justify-between items-center gap-2"
                  style={{
                    backgroundColor: balance.isOverdue ? "#FFF7F7" : "#F1FAF4",
                    borderTopColor: balance.isOverdue ? "#F3D5D5" : "#D5ECDD",
                  }}
                >
                  <Text
                    className="text-xs font-semibold shrink-0"
                    style={{
                      color: balance.isOverdue ? "#6E4B4B" : "#4A6157",
                    }}
                  >
                    Remaining Balance
                  </Text>
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.75}
                    style={{ fontVariant: ["tabular-nums"] }}
                    className={`flex-1 min-w-0 text-right text-base font-black ${
                      balance.isOverdue ? "text-danger" : "text-forest-900"
                    }`}
                  >
                    {formatPHP(balance.remainingBalanceMinor)}
                  </Text>
                </View>
              </View>
            )}

            {/* Payment Amount Input */}
            <View
              onLayout={(e) => {
                fieldYRef.current.amount = e.nativeEvent.layout.y;
              }}
            >
              <Text className="text-xs font-bold text-ink uppercase tracking-wider mb-2">
                Payment Amount (₱) *
              </Text>
              <Animated.View style={amountShake.animatedStyle}>
                <View
                  className={`flex-row items-center rounded-2xl border bg-white px-4 py-3 shadow-xs mb-1.5 ${
                    isOverpaid || fieldErrors.amount
                      ? "border-danger bg-red-50/20"
                      : "border-border"
                  }`}
                >
                  <Text className="text-2xl font-black text-forest-900 mr-2">₱</Text>
                  <TextInput
                    ref={amountInputRef}
                    placeholder="0.00"
                    placeholderTextColor="#9CA3AF"
                    value={payAmountInput}
                    onChangeText={(text) => {
                      setPayAmountInput(text);
                      if (fieldErrors.amount) {
                        setFieldErrors((prev) => ({
                          ...prev,
                          amount: undefined,
                        }));
                      }
                    }}
                    maxLength={11}
                    keyboardType="numeric"
                    className="flex-1 text-2xl font-black text-ink p-0"
                    autoFocus
                  />
                  {payAmountInput.length > 0 && (
                    <Pressable
                      onPress={() => {
                        setPayAmountInput("");
                        if (fieldErrors.amount) {
                          setFieldErrors((prev) => ({
                            ...prev,
                            amount: undefined,
                          }));
                        }
                      }}
                      hitSlop={12}
                      accessibilityRole="button"
                      accessibilityLabel="Clear payment amount"
                    >
                      <Ionicons name="close-circle" size={20} color="#9CA3AF" />
                    </Pressable>
                  )}
                </View>
              </Animated.View>
              {fieldErrors.amount && (
                <View
                  accessibilityRole="alert"
                  accessibilityLiveRegion="polite"
                  className="flex-row items-center gap-1 mb-3 ml-1"
                >
                  <Ionicons name="alert-circle" size={13} color="#B83D3D" />
                  <Text className="text-xs font-semibold text-danger flex-1">
                    {fieldErrors.amount}
                  </Text>
                </View>
              )}
              {isOverpaid && (
                <View
                  accessibilityRole="alert"
                  accessibilityLiveRegion="polite"
                  className="flex-row items-center justify-between gap-2 mb-3 ml-1"
                >
                  <View className="flex-row items-center gap-1 flex-1 min-w-0">
                    <Ionicons name="alert-circle" size={13} color="#B83D3D" />
                    <Text className="text-xs font-semibold text-danger flex-1">
                      Amount cannot exceed balance ({formatPHP(balance.remainingBalanceMinor)})
                    </Text>
                  </View>
                  <Pressable
                    onPress={() => {
                      setPayAmountInput(
                        (balance.remainingBalanceMinor / 100).toFixed(2),
                      );
                      if (fieldErrors.amount) {
                        setFieldErrors((prev) => ({
                          ...prev,
                          amount: undefined,
                        }));
                      }
                    }}
                    hitSlop={10}
                    accessibilityRole="button"
                    accessibilityLabel="Cap payment to remaining balance"
                    className="py-1 px-2.5 rounded-full bg-forest-900/10 active:bg-forest-900/20 flex-row items-center gap-1 shrink-0"
                  >
                    <Ionicons name="sparkles" size={12} color="#173D35" />
                    <Text
                      numberOfLines={1}
                      className="text-[11px] font-bold text-forest-900"
                    >
                      Cap to Max
                    </Text>
                  </Pressable>
                </View>
              )}
            </View>
            {!isOverpaid && payAmountMinor > 0 && (
              <View className="flex-row items-center gap-1.5 mb-3 ml-1">
                {balance.remainingBalanceMinor - payAmountMinor === 0 ? (
                  <Text className="text-xs font-bold text-emerald-700">
                    New Balance: ₱0.00 · Fully Paid
                  </Text>
                ) : (
                  <Text className="text-xs font-semibold text-slate-600">
                    New Balance:{" "}
                    {formatPHP(balance.remainingBalanceMinor - payAmountMinor)}
                  </Text>
                )}
              </View>
            )}
            {!isOverpaid && !fieldErrors.amount && !(payAmountMinor > 0) && (
              <View className="mb-3" />
            )}

            {/* Quick full-pay button */}
            {balance.remainingBalanceMinor > 0 && (
              <AnimatedPressable
                variant="chip"
                containerClassName="self-start max-w-full mb-4"
                onPress={() => {
                  setPayAmountInput(
                    (balance.remainingBalanceMinor / 100).toFixed(2),
                  );
                  if (fieldErrors.amount) {
                    setFieldErrors((prev) => ({ ...prev, amount: undefined }));
                  }
                }}
                className="py-1.5 px-3 rounded-full bg-forest-900/10 flex-row items-center gap-1.5"
              >
                <Ionicons name="checkmark-done" size={14} color="#173D35" />
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                  className="shrink text-xs font-bold text-forest-900"
                >
                  Pay Full Balance ({formatPHP(balance.remainingBalanceMinor)})
                </Text>
              </AnimatedPressable>
            )}

            {/* Payment Date */}
            <View
              onLayout={(e) => {
                fieldYRef.current.customDate = e.nativeEvent.layout.y;
              }}
            >
              <Text className="text-xs font-bold text-ink uppercase tracking-wider mb-2">
                Payment Date
              </Text>
              <Animated.View
                style={
                  paymentDateMode !== "custom"
                    ? customDateShake.animatedStyle
                    : undefined
                }
              >
                <View className="flex-row gap-2 mb-2">
                  {[
                    { key: "today", label: "Today", icon: "calendar" },
                    { key: "yesterday", label: "Yesterday", icon: "time-outline" },
                    { key: "custom", label: "Pick Date", icon: "calendar-outline" },
                  ].map((opt) => (
                    <AnimatedPressable
                      key={opt.key}
                      variant="chip"
                      containerClassName="flex-1"
                      className={`min-h-[40px] py-2.5 px-1.5 rounded-xl border flex-row items-center justify-center gap-1 ${
                        paymentDateMode === opt.key
                          ? fieldErrors.customDate && opt.key !== "custom"
                            ? "bg-danger border-danger"
                            : "bg-forest-900 border-forest-900"
                          : "bg-white border-border"
                      }`}
                      onPress={() => {
                        setPaymentDateMode(opt.key as any);
                        setFieldErrors((prev) => ({
                          ...prev,
                          customDate: undefined,
                        }));
                        if (opt.key === "custom" && !customPaymentDate) {
                          setCustomPaymentDate(getLocalDateString());
                        }
                      }}
                    >
                      <Ionicons
                        name={opt.icon as any}
                        size={14}
                        color={paymentDateMode === opt.key ? "#FFFFFF" : "#66716D"}
                      />
                      <Text
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.78}
                        className={`shrink text-xs font-bold ${
                          paymentDateMode === opt.key ? "text-white" : "text-ink"
                        }`}
                      >
                        {opt.label}
                      </Text>
                    </AnimatedPressable>
                  ))}
                </View>
              </Animated.View>
              {paymentDateMode !== "custom" && fieldErrors.customDate && (
                <View
                  accessibilityRole="alert"
                  accessibilityLiveRegion="polite"
                  className="flex-row items-center gap-1 mb-3 ml-1"
                >
                  <Ionicons name="alert-circle" size={13} color="#B83D3D" />
                  <Text className="text-xs font-semibold text-danger flex-1">
                    {fieldErrors.customDate}
                  </Text>
                </View>
              )}
              {paymentDateMode === "custom" && (
                <View className="mb-4">
                  <Animated.View style={customDateShake.animatedStyle}>
                    <TextInput
                      ref={customDateInputRef}
                      placeholder="YYYY-MM-DD (e.g. 2026-10-15)"
                      placeholderTextColor="#9CA3AF"
                      value={customPaymentDate}
                      onChangeText={(text) => {
                        setCustomPaymentDate(text);
                        if (fieldErrors.customDate) {
                          setFieldErrors((prev) => ({
                            ...prev,
                            customDate: undefined,
                          }));
                        }
                      }}
                      maxLength={10}
                      className={`rounded-xl border bg-white px-3.5 py-2.5 text-sm text-ink ${
                        fieldErrors.customDate
                          ? "border-danger bg-red-50/20"
                          : "border-border"
                      }`}
                    />
                  </Animated.View>
                  {fieldErrors.customDate ? (
                    <View
                      accessibilityRole="alert"
                      accessibilityLiveRegion="polite"
                      className="flex-row items-center gap-1 mt-1.5 ml-1"
                    >
                      <Ionicons name="alert-circle" size={13} color="#B83D3D" />
                      <Text className="text-xs font-semibold text-danger flex-1">
                        {fieldErrors.customDate}
                      </Text>
                    </View>
                  ) : (
                    <Text className="text-[11px] text-slate-500 mt-1">
                      Format: YYYY-MM-DD (Year-Month-Day)
                    </Text>
                  )}
                </View>
              )}
            </View>

            {/* Payment Method */}
            <Text className="text-xs font-bold text-ink uppercase tracking-wider mb-2">
              Payment Method
            </Text>
            <View className="flex-row gap-2 mb-3">
              {[
                { key: "Cash", label: "Cash", icon: "cash-outline" },
                { key: "GCash", label: "GCash", icon: "phone-portrait-outline" },
                { key: "Bank", label: "Bank", icon: "business-outline" },
              ].map((m) => (
                <AnimatedPressable
                  key={m.key}
                  variant="chip"
                  containerClassName="flex-1"
                  className={`min-h-[40px] py-2.5 px-1.5 rounded-xl border flex-row items-center justify-center gap-1 ${
                    paymentMethod === m.key
                      ? "bg-forest-900 border-forest-900"
                      : "bg-white border-border"
                  }`}
                  onPress={() => setPaymentMethod(m.key as any)}
                >
                  <Ionicons
                    name={m.icon as any}
                    size={15}
                    color={paymentMethod === m.key ? "#FFFFFF" : "#66716D"}
                  />
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.78}
                    className={`shrink text-xs font-bold ${
                      paymentMethod === m.key ? "text-white" : "text-ink"
                    }`}
                  >
                    {m.label}
                  </Text>
                </AnimatedPressable>
              ))}
            </View>

            {(paymentMethod === "GCash" || paymentMethod === "Bank") && (
              <View className="mb-3">
                <Text className="text-xs font-bold text-ink uppercase tracking-wider mb-1.5">
                  Reference Number (Optional)
                </Text>
                <TextInput
                  placeholder="e.g. Ref # or last 4 digits"
                  placeholderTextColor="#9CA3AF"
                  value={paymentReference}
                  onChangeText={setPaymentReference}
                  className="rounded-xl border border-border bg-white px-3.5 py-2.5 text-sm text-ink"
                />
              </View>
            )}

            {/* Notes */}
            <Text className="text-xs font-bold text-ink uppercase tracking-wider mb-2">
              Notes (Optional)
            </Text>
            <TextInput
              placeholder="e.g. Paid in cash at store"
              placeholderTextColor="#9CA3AF"
              value={paymentNotes}
              onChangeText={setPaymentNotes}
              className="rounded-xl border border-border bg-white px-3.5 py-3 text-sm text-ink mb-6"
            />
          </ScrollView>

          {/* Pinned Bottom Submit Bar */}
          <View className="p-5 pt-3 bg-paper border-t border-border/40">
            <AnimatedPressable
              variant="button"
              haptic="none"
              disabled={isSubmitting}
              className={`min-h-[52px] py-3.5 px-4 rounded-2xl items-center justify-center shadow-xs ${
                payAmountMinor <= 0 || isOverpaid
                  ? "bg-slate-300"
                  : "bg-forest-900"
              }`}
              onPress={handleSave}
              accessibilityRole="button"
            >
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.75}
                className={`font-extrabold text-base text-center ${
                  payAmountMinor <= 0 || isOverpaid
                    ? "text-slate-600"
                    : "text-white"
                }`}
              >
                {isSubmitting
                  ? "Saving..."
                  : isOverpaid
                  ? "Amount Exceeds Balance"
                  : payAmountMinor > 0
                  ? `Save Payment — ${formatPHP(payAmountMinor)}`
                  : "Save Payment"}
              </Text>
            </AnimatedPressable>
          </View>

          {/* Branded Feedback Modal */}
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
                (feedback.type === "success" ? "Done" : "Try Again")
              }
              onClose={handleFeedbackClose}
            />
          )}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}
