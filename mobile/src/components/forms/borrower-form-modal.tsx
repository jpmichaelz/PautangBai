import {
  useState,
  useEffect,
  useRef,
  type ComponentProps,
  type ComponentRef,
} from "react";
import {
  AccessibilityInfo,
  View,
  Text,
  TextInput,
  Pressable,
  Modal,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Keyboard,
  StyleSheet,
} from "react-native";
import Animated from "react-native-reanimated";
import { SafeAreaView } from "react-native-safe-area-context";
import { useSQLiteContext } from "expo-sqlite";
import { Ionicons } from "@expo/vector-icons";
import { borrowerHelper } from "@/db-helpers/borrowers";
import { loanHelper } from "@/db-helpers/loans";
import { paymentHelper } from "@/db-helpers/payments";
import { calculateLoanBalance } from "@/services/balance/calculateBalance";
import { Borrower } from "@/types/database";
import { Frog, FrogMood } from "@/components/frog";
import { FeedbackModal } from "@/components/feedback-modal";
import { showFrogConfirmation } from "@/components/frog-confirmation";
import { ConfirmModal } from "@/components/confirm-modal";
import { generateUUID } from "@/services/uuid";
import { enforceImmersiveSystemBars } from "@/utils/system-bars";
import { useShake } from "@/hooks/use-shake";
import { AnimatedPressable } from "@/components/animated-pressable";
import { useLanguage } from "@/i18n";
import { formatBorrowerTag } from "@/utils/formatters";

interface BorrowerFormModalProps {
  visible: boolean;
  onClose: () => void;
  onSuccess?: (borrower: Borrower) => void;
  onAddTransaction?: (borrower: Borrower) => void;
  editingBorrower?: Borrower | null;
  onDelete?: (borrower: Borrower) => void;
}

const QUICK_TAGS: {
  label: string;
  icon: ComponentProps<typeof Ionicons>["name"];
}[] = [
  { label: "Silingan", icon: "home-outline" },
  { label: "Suki", icon: "star-outline" },
  { label: "Kaila", icon: "people-outline" },
  { label: "Pamilya", icon: "heart-outline" },
  { label: "Trabaho", icon: "briefcase-outline" },
  { label: "Classmate", icon: "school-outline" },
];

export function BorrowerFormModal({
  visible,
  onClose,
  onSuccess,
  onAddTransaction,
  editingBorrower,
  onDelete,
}: BorrowerFormModalProps) {
  const { t } = useLanguage();
  const db = useSQLiteContext();
  const isEditing = Boolean(editingBorrower);

  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const nameInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const phoneInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const fieldYRef = useRef<{ name: number; phone: number }>({
    name: 0,
    phone: 0,
  });
  const focusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const nameShake = useShake();
  const phoneShake = useShake();

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [notes, setNotes] = useState("");
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [showMoreDetails, setShowMoreDetails] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{
    name?: string;
    phone?: string;
  }>({});
  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false);
  const [feedback, setFeedback] = useState<{
    visible: boolean;
    type: "success" | "error";
    mood?: FrogMood;
    title: string;
    message: string;
    buttonText?: string;
    savedBorrower?: Borrower;
  } | null>(null);

  const clearFocusTimer = () => {
    if (focusTimerRef.current) {
      clearTimeout(focusTimerRef.current);
      focusTimerRef.current = null;
    }
  };

  useEffect(() => clearFocusTimer, []);

  const focusInvalidField = (
    field: "name" | "phone",
    triggerShake: () => void,
    inputRef: React.RefObject<ComponentRef<typeof TextInput> | null>,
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
      inputRef.current?.focus();
    }, 180);
  };

  const resetForm = () => {
    setName("");
    setPhone("");
    setAddress("");
    setNotes("");
    setSelectedTag(null);
    setShowMoreDetails(false);
    setFieldErrors({});
    setIsDeleteConfirmOpen(false);
    setIsSubmitting(false);
  };

  useEffect(() => {
    if (!visible) return;

    if (editingBorrower) {
      setName(editingBorrower.name || "");
      setPhone(editingBorrower.phone || "");
      setAddress(editingBorrower.address || "");
      setFieldErrors({});
      setIsDeleteConfirmOpen(false);
      setFeedback(null);

      const rawNotes = editingBorrower.notes || "";
      const tagMatch = rawNotes.match(/^\[(.*?)\]\s*(.*)$/s);
      if (tagMatch) {
        setSelectedTag(tagMatch[1]);
        const strippedNotes = tagMatch[2] || "";
        setNotes(strippedNotes);
        setShowMoreDetails(
          Boolean(editingBorrower.address || strippedNotes.trim()),
        );
      } else {
        setSelectedTag(null);
        setNotes(rawNotes);
        setShowMoreDetails(Boolean(editingBorrower.address || rawNotes.trim()));
      }
    } else {
      resetForm();
    }
  }, [visible, editingBorrower]);

  const handleClose = () => {
    if (isSubmitting) return;
    clearFocusTimer();
    resetForm();
    onClose();
  };

  const handleFeedbackClose = () => {
    const wasSuccess = feedback?.type === "success";
    const saved = feedback?.savedBorrower;
    setFeedback(null);
    if (wasSuccess) {
      resetForm();
      onClose();
      if (saved) {
        onSuccess?.(saved);
      }
    }
  };

  const handleAddTransaction = () => {
    const saved = feedback?.savedBorrower;
    setFeedback(null);
    resetForm();
    onClose();
    if (saved) {
      onAddTransaction?.(saved);
    }
  };

  const toggleTag = (tag: string) => {
    setSelectedTag((prev) => (prev === tag ? null : tag));
  };

  const handleSave = async () => {
    if (isSubmitting) return;

    if (!name.trim()) {
      const msg = t("borrowerForm.errorNameRequired");
      setFieldErrors((prev) => ({ ...prev, name: msg }));
      focusInvalidField("name", nameShake.triggerShake, nameInputRef, msg);
      return;
    }

    const trimmedPhone = phone.trim();
    if (trimmedPhone) {
      const digitsOnly = trimmedPhone.replace(/[^0-9]/g, "");
      if (digitsOnly.length < 10 || digitsOnly.length > 12) {
        const msg = t("borrowerForm.errorPhoneInvalid");
        setFieldErrors((prev) => ({ ...prev, phone: msg }));
        focusInvalidField("phone", phoneShake.triggerShake, phoneInputRef, msg);
        return;
      }
    }

    setFieldErrors({});

    Keyboard.dismiss();
    setIsSubmitting(true);
    try {
      let combinedNotes = notes.trim();
      if (selectedTag) {
        combinedNotes = `[${selectedTag}] ${combinedNotes}`.trim();
      }

      if (editingBorrower) {
        const updates = {
          name: name.trim(),
          phone: phone.trim() || null,
          address: address.trim() || null,
          notes: combinedNotes || null,
        };
        await borrowerHelper.update(db, editingBorrower.id, updates);

        const updatedBorrower: Borrower = {
          ...editingBorrower,
          ...updates,
          updated_at: new Date().toISOString(),
        };

        resetForm();
        onClose();
        onSuccess?.(updatedBorrower);
        showFrogConfirmation({
          type: "success",
          mood: "happy",
          title: t("borrowerForm.updatedTitle"),
          message: t("borrowerForm.updatedMessage", {
            name: updatedBorrower.name,
          }),
          delayMs: Platform.OS === "ios" ? 320 : 180,
        });
      } else {
        const id = generateUUID();

        const savedBorrower = await borrowerHelper.create(db, {
          id,
          name: name.trim(),
          phone: phone.trim() || null,
          email: null,
          address: address.trim() || null,
          notes: combinedNotes || null,
          status: "active",
        });

        if (onAddTransaction) {
          setFeedback({
            visible: true,
            type: "success",
            mood: "celebrate",
            title: t("borrowerForm.addedTitle"),
            message: t("borrowerForm.addedMessage", {
              name: savedBorrower.name,
            }),
            buttonText: t("borrowerForm.done"),
            savedBorrower,
          });
        } else {
          resetForm();
          onClose();
          onSuccess?.(savedBorrower);
          showFrogConfirmation({
            type: "success",
            mood: "celebrate",
            title: t("borrowerForm.addedTitle"),
            message: t("borrowerForm.addedMessage", {
              name: savedBorrower.name,
            }),
            delayMs: Platform.OS === "ios" ? 320 : 180,
          });
        }
      }
    } catch (err) {
      console.error("Failed to save borrower:", err);
      setFeedback({
        visible: true,
        type: "error",
        mood: "thinking",
        title: t("borrowerForm.saveFailedTitle"),
        message: t("borrowerForm.saveFailedMessage"),
        buttonText: t("borrowerForm.tryAgain"),
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteBorrower = async () => {
    if (!editingBorrower || isSubmitting) return;

    try {
      const borrowerLoans = await loanHelper.getByBorrowerId(
        db,
        editingBorrower.id,
      );
      const nonCancelledLoans = borrowerLoans.filter(
        (l) => l.status !== "cancelled",
      );

      let activeUnpaidCount = 0;
      for (const loan of nonCancelledLoans) {
        const loanPayments = await paymentHelper.getByLoanId(db, loan.id);
        const balance = calculateLoanBalance(loan, loanPayments);
        if (balance.remainingBalanceMinor > 0) {
          activeUnpaidCount++;
        }
      }

      if (activeUnpaidCount > 0) {
        setFeedback({
          visible: true,
          type: "error",
          mood: "thinking",
          title: t("borrowerForm.cannotDeleteTitle"),
          message: t(
            activeUnpaidCount === 1
              ? "borrowerForm.cannotDeleteMessageOne"
              : "borrowerForm.cannotDeleteMessageMany",
            {
              name: editingBorrower.name,
              count: activeUnpaidCount,
            },
          ),
          buttonText: t("borrowerForm.cannotDeleteButton"),
        });
        return;
      }

      setIsDeleteConfirmOpen(true);
    } catch (err) {
      console.error("Error checking borrower loans before delete:", err);
    }
  };

  const showAddTransaction = Boolean(
    feedback &&
    feedback.type === "success" &&
    !isEditing &&
    feedback.savedBorrower &&
    onAddTransaction,
  );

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
          {/* Top Back Action Bar */}
          <View className="px-5 pt-5 pb-2 flex-row items-center">
            <AnimatedPressable
              variant="chip"
              haptic="light"
              onPress={handleClose}
              hitSlop={12}
              className="flex-row items-center gap-1.5 py-2 px-3 rounded-full bg-white/80 border border-border shadow-xs"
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
          </View>

          <ScrollView
            ref={scrollRef}
            className="flex-1 px-5"
            contentContainerStyle={{ paddingTop: 8, paddingBottom: 40 }}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
          >
            {/* Natural Mascot Header (no box-in-box) */}
            <View className="items-center mb-6">
              <Frog mood="borrower" size={130} />
              <Text className="text-2xl font-black text-forest-900 mt-3 text-center tracking-tight">
                {isEditing
                  ? t("borrowerForm.editTitle")
                  : t("borrowerForm.addTitle")}
              </Text>
              <Text className="text-sm font-medium text-slate-700 mt-1 text-center max-w-[280px]">
                {isEditing
                  ? t("borrowerForm.editSubtitle")
                  : t("borrowerForm.addSubtitle")}
              </Text>
            </View>

            {/* Full Name */}
            <View
              className="mb-4"
              onLayout={(e) => {
                fieldYRef.current.name = e.nativeEvent.layout.y;
              }}
            >
              <Text className="text-xs font-bold text-ink uppercase tracking-wider mb-2">
                {t("borrowerForm.nameLabel")}{" "}
                <Text className="text-rose-600">*</Text>
              </Text>
              <Animated.View style={nameShake.animatedStyle}>
                <View
                  className={`flex-row items-center rounded-xl border bg-white px-3.5 shadow-xs mb-1 ${
                    fieldErrors.name
                      ? "border-danger bg-red-50/20"
                      : "border-border"
                  }`}
                >
                  <Ionicons
                    name="person-outline"
                    size={18}
                    color={fieldErrors.name ? "#B83D3D" : "#287A63"}
                  />
                  <TextInput
                    ref={nameInputRef}
                    placeholder={t("borrowerForm.namePlaceholder")}
                    placeholderTextColor="#9CA3AF"
                    value={name}
                    onChangeText={(text) => {
                      setName(text);
                      if (fieldErrors.name) {
                        setFieldErrors((prev) => ({ ...prev, name: undefined }));
                      }
                    }}
                    className="flex-1 px-2.5 py-3 text-base text-ink"
                    autoFocus={!isEditing}
                  />
                  {name.length > 0 && (
                    <Pressable
                      onPress={() => {
                        setName("");
                        if (fieldErrors.name) {
                          setFieldErrors((prev) => ({
                            ...prev,
                            name: undefined,
                          }));
                        }
                      }}
                      hitSlop={12}
                      accessibilityRole="button"
                      accessibilityLabel={t("borrowerForm.clearNameA11y")}
                    >
                      <Ionicons name="close-circle" size={18} color="#9CA3AF" />
                    </Pressable>
                  )}
                </View>
              </Animated.View>
              {fieldErrors.name && (
                <View
                  accessibilityRole="alert"
                  accessibilityLiveRegion="polite"
                  className="flex-row items-center gap-1 mt-1 ml-1"
                >
                  <Ionicons name="alert-circle" size={13} color="#B83D3D" />
                  <Text className="text-xs font-semibold text-danger flex-1">
                    {fieldErrors.name}
                  </Text>
                </View>
              )}
            </View>

            {/* Phone Number */}
            <View
              className="mb-4"
              onLayout={(e) => {
                fieldYRef.current.phone = e.nativeEvent.layout.y;
              }}
            >
              <View className="flex-row items-center justify-between mb-2">
                <Text className="text-xs font-bold text-ink uppercase tracking-wider">
                  {t("borrowerForm.phoneLabel")}
                </Text>
                <Text className="text-[11px] font-semibold text-slate/70">
                  {t("common.optional")}
                </Text>
              </View>
              <Animated.View style={phoneShake.animatedStyle}>
                <View
                  className={`flex-row items-center rounded-xl border bg-white px-3.5 shadow-xs ${
                    fieldErrors.phone
                      ? "border-danger bg-red-50/20"
                      : "border-border"
                  }`}
                >
                  <Ionicons
                    name="call-outline"
                    size={18}
                    color={fieldErrors.phone ? "#B83D3D" : "#287A63"}
                  />
                  <TextInput
                    ref={phoneInputRef}
                    placeholder={t("borrowerForm.phonePlaceholder")}
                    placeholderTextColor="#9CA3AF"
                    value={phone}
                    onChangeText={(text) => {
                      const cleaned = text.replace(/[^0-9+]/g, "").slice(0, 13);
                      setPhone(cleaned);
                      if (fieldErrors.phone) {
                        setFieldErrors((prev) => ({
                          ...prev,
                          phone: undefined,
                        }));
                      }
                    }}
                    maxLength={13}
                    keyboardType="phone-pad"
                    className="flex-1 px-2.5 py-3 text-base text-ink"
                  />
                  {phone.length > 0 && (
                    <Pressable
                      onPress={() => {
                        setPhone("");
                        if (fieldErrors.phone) {
                          setFieldErrors((prev) => ({
                            ...prev,
                            phone: undefined,
                          }));
                        }
                      }}
                      hitSlop={12}
                      accessibilityRole="button"
                      accessibilityLabel={t("borrowerForm.clearPhoneA11y")}
                    >
                      <Ionicons name="close-circle" size={18} color="#9CA3AF" />
                    </Pressable>
                  )}
                </View>
              </Animated.View>
              {fieldErrors.phone && (
                <View
                  accessibilityRole="alert"
                  accessibilityLiveRegion="polite"
                  className="flex-row items-center gap-1 mt-1.5 ml-1"
                >
                  <Ionicons name="alert-circle" size={13} color="#B83D3D" />
                  <Text className="text-xs font-semibold text-danger flex-1">
                    {fieldErrors.phone}
                  </Text>
                </View>
              )}
            </View>

            {/* Quick Category Chips (3x2 Equal Bento Grid) */}
            <View className="mb-4">
              <View className="flex-row items-center justify-between mb-2">
                <Text className="text-xs font-bold text-ink uppercase tracking-wider">
                  {t("borrowerForm.tagLabel")}
                </Text>
                <Text className="text-[11px] font-semibold text-slate/70">
                  {t("common.optional")}
                </Text>
              </View>
              <View className="flex-row flex-wrap justify-between gap-y-2.5">
                {QUICK_TAGS.map(({ label, icon }) => {
                  const isSelected = selectedTag === label;
                  return (
                    <AnimatedPressable
                      key={label}
                      variant="chip"
                      onPress={() => toggleTag(label)}
                      containerStyle={styles.tagSlot}
                      style={[
                        styles.tagButton,
                        isSelected
                          ? styles.tagButtonSelected
                          : styles.tagButtonUnselected,
                      ]}
                    >
                      <Ionicons
                        name={isSelected ? "checkmark-circle" : icon}
                        size={15}
                        color={isSelected ? "#FFFFFF" : "#287A63"}
                      />
                      <Text
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.68}
                        style={[
                          styles.tagText,
                          isSelected
                            ? styles.tagTextSelected
                            : styles.tagTextUnselected,
                        ]}
                      >
                        {formatBorrowerTag(label)}
                      </Text>
                    </AnimatedPressable>
                  );
                })}
              </View>
            </View>

            {/* + Add address or note toggle */}
            {!showMoreDetails ? (
              <Pressable
                onPress={() => setShowMoreDetails(true)}
                className="mb-6 py-3 px-4 rounded-xl border border-dashed border-border bg-white/60 flex-row items-center justify-center gap-2 active:bg-white"
              >
                <Ionicons name="add-circle-outline" size={18} color="#287A63" />
                <Text className="text-xs font-extrabold text-forest-900">
                  {t("borrowerForm.addMoreDetails")}
                </Text>
              </Pressable>
            ) : (
              <>
                {/* Address / Location */}
                <View className="mb-4">
                  <View className="flex-row items-center justify-between mb-2">
                    <Text className="text-xs font-bold text-ink uppercase tracking-wider">
                      {t("borrowerForm.addressLabel")}
                    </Text>
                    <Pressable
                      onPress={() => setShowMoreDetails(false)}
                      hitSlop={8}
                    >
                      <Text className="text-xs font-bold text-bai">
                        {t("borrowerForm.hideMoreDetails")}
                      </Text>
                    </Pressable>
                  </View>
                  <View className="flex-row items-center rounded-xl border border-border bg-white px-3.5 shadow-xs">
                    <Ionicons
                      name="location-outline"
                      size={18}
                      color="#287A63"
                    />
                    <TextInput
                      placeholder={t("borrowerForm.addressPlaceholder")}
                      placeholderTextColor="#9CA3AF"
                      value={address}
                      onChangeText={setAddress}
                      className="flex-1 px-2.5 py-3 text-base text-ink"
                    />
                  </View>
                </View>

                {/* Notes */}
                <View className="mb-6">
                  <Text className="text-xs font-bold text-ink uppercase tracking-wider mb-2">
                    {t("borrowerForm.notesLabel")}
                  </Text>
                  <View className="flex-row items-start rounded-xl border border-border bg-white px-3.5 py-2 shadow-xs">
                    <Ionicons
                      name="create-outline"
                      size={18}
                      color="#287A63"
                      style={{ marginTop: 2 }}
                    />
                    <TextInput
                      placeholder={t("borrowerForm.notesPlaceholder")}
                      placeholderTextColor="#9CA3AF"
                      value={notes}
                      onChangeText={setNotes}
                      multiline
                      numberOfLines={3}
                      className="flex-1 px-2.5 py-1 text-base text-ink min-h-[72px]"
                      textAlignVertical="top"
                    />
                  </View>
                </View>
              </>
            )}

            {/* Primary Save Button */}
            <AnimatedPressable
              variant="button"
              haptic="none"
              disabled={isSubmitting}
              className="flex-row items-center justify-center gap-2 py-4 px-4 rounded-xl shadow-sm bg-forest"
              style={{ opacity: isSubmitting ? 0.6 : 1 }}
              onPress={handleSave}
              accessibilityRole="button"
            >
              <Ionicons name="checkmark-circle" size={20} color="#FFFFFF" />
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.78}
                className="text-white font-extrabold text-base"
              >
                {isSubmitting
                  ? t("borrowerForm.submitSaving")
                  : isEditing
                    ? t("borrowerForm.submitSaveChanges")
                    : t("borrowerForm.submitSaveBorrower")}
              </Text>
            </AnimatedPressable>

            {/* Delete Borrower Button (Edit Mode Only) */}
            {isEditing && (
              <AnimatedPressable
                variant="button"
                haptic="none"
                disabled={isSubmitting}
                containerClassName="mt-3"
                className="flex-row items-center justify-center gap-2 py-3.5 px-4 rounded-xl bg-red-50 border border-red-200"
                onPress={handleDeleteBorrower}
                accessibilityRole="button"
                accessibilityLabel={t("borrowerForm.deleteButton")}
              >
                <Ionicons name="trash-outline" size={18} color="#DC2626" />
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.78}
                  className="text-danger font-extrabold text-sm"
                >
                  {t("borrowerForm.deleteButton")}
                </Text>
              </AnimatedPressable>
            )}
          </ScrollView>

          {/* Delete Confirmation Modal */}
          <ConfirmModal
            visible={isDeleteConfirmOpen && Boolean(editingBorrower)}
            title={
              editingBorrower
                ? t("borrowerForm.deleteConfirmTitle", {
                    name: editingBorrower.name,
                  })
                : ""
            }
            message={t("borrowerForm.deleteConfirmMessage")}
            cancelText={t("common.cancel")}
            confirmText={t("borrowerForm.deleteConfirmButton")}
            loading={isSubmitting}
            onCancel={() => setIsDeleteConfirmOpen(false)}
            onConfirm={async () => {
              if (!editingBorrower) return;
              setIsDeleteConfirmOpen(false);
              setIsSubmitting(true);
              try {
                await borrowerHelper.softDelete(db, editingBorrower.id);
                const deleted = editingBorrower;
                resetForm();
                onClose();
                onDelete?.(deleted);
                showFrogConfirmation({
                  type: "success",
                  mood: "happy",
                  title: t("borrowerForm.removedTitle"),
                  message: t("borrowerForm.removedMessage", {
                    name: deleted.name,
                  }),
                  delayMs: Platform.OS === "ios" ? 320 : 180,
                });
              } catch (err) {
                console.error("Failed to delete borrower:", err);
                setFeedback({
                  visible: true,
                  type: "error",
                  mood: "thinking",
                  title: t("borrowerForm.deleteFailedTitle"),
                  message: t("borrowerForm.deleteFailedMessage"),
                  buttonText: t("borrowerForm.tryAgain"),
                });
              } finally {
                setIsSubmitting(false);
              }
            }}
          />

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
                showAddTransaction
                  ? t("borrowerForm.addLoanCta")
                  : feedback.buttonText ||
                    (feedback.type === "success"
                      ? t("borrowerForm.done")
                      : t("borrowerForm.tryAgain"))
              }
              onPrimaryPress={
                showAddTransaction ? handleAddTransaction : undefined
              }
              primaryIcon={showAddTransaction ? "add-circle" : undefined}
              secondaryButtonText={
                showAddTransaction ? t("borrowerForm.doneLaterCta") : undefined
              }
              onSecondaryPress={
                showAddTransaction ? handleFeedbackClose : undefined
              }
              onClose={handleFeedbackClose}
            />
          )}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  tagSlot: {
    width: "31.5%",
  },
  tagButton: {
    width: "100%",
    paddingVertical: 10,
    paddingHorizontal: 4,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  tagButtonSelected: {
    backgroundColor: "#173D35",
    borderColor: "#173D35",
  },
  tagButtonUnselected: {
    backgroundColor: "#FFFFFF",
    borderColor: "#A6D9B6",
  },
  tagText: {
    fontSize: 12,
    fontWeight: "800",
    flexShrink: 1,
  },
  tagTextSelected: {
    color: "#FFFFFF",
  },
  tagTextUnselected: {
    color: "#173D35",
  },
});
