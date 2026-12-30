import React, { useState } from "react";
import {
  View,
  Text,
  TextInput,
  Pressable,
  Modal,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "@/contexts/auth-context";
import { useLanguage } from "@/i18n";
import { Frog } from "@/components/frog";
import { getApiBaseUrl, setApiBaseUrl } from "@/services/api/apiClient";

interface AuthModalProps {
  visible: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

export function AuthModal({ visible, onClose, onSuccess }: AuthModalProps) {
  const { login, register } = useAuth();
  const { t } = useLanguage();

  const [mode, setMode] = useState<"login" | "register">("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Advanced server URL toggle
  const [showServerConfig, setShowServerConfig] = useState(false);
  const [serverUrl, setServerUrl] = useState(getApiBaseUrl());

  const resetForm = () => {
    setUsername("");
    setPassword("");
    setName("");
    setErrorMessage(null);
    setIsSubmitting(false);
  };

  const handleClose = () => {
    if (isSubmitting) return;
    resetForm();
    onClose();
  };

  const handleSubmit = async () => {
    if (!username.trim()) {
      setErrorMessage(t("auth.errorModalUsernameRequired"));
      return;
    }
    if (!password || password.length < 6) {
      setErrorMessage(t("auth.errorModalPasswordShort"));
      return;
    }

    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      let res;
      if (mode === "login") {
        res = await login(username.trim(), password);
      } else {
        res = await register(
          username.trim(),
          password,
          name.trim() || undefined,
        );
      }

      if (res.ok) {
        resetForm();
        onSuccess?.();
        onClose();
      } else {
        setErrorMessage(res.error || t("auth.errorModalAuthFailed"));
      }
    } catch {
      setErrorMessage(t("auth.errorModalUnexpected"));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveServerUrl = () => {
    if (serverUrl.trim()) {
      setApiBaseUrl(serverUrl.trim());
    }
    setShowServerConfig(false);
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={handleClose}
    >
      <KeyboardAvoidingView
        behavior="padding"
        className="flex-1 justify-end bg-black/50"
      >
        <View className="bg-paper rounded-t-3xl max-h-[92%] border-t border-border overflow-hidden shadow-2xl">
          {/* Header Bar */}
          <View className="flex-row items-center justify-between px-5 pt-4 pb-2 border-b border-border bg-white">
            <View className="flex-row items-center gap-2 flex-1 min-w-0 mr-2">
              <Frog mood="welcome" size={36} />
              <View className="flex-1 min-w-0">
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.85}
                  className="text-base font-extrabold text-forest-900"
                >
                  {mode === "login"
                    ? t("auth.modalLoginTitle")
                    : t("auth.createAccount")}
                </Text>
                <Text numberOfLines={1} className="text-xs text-slate">
                  {t("auth.modalSubtitle")}
                </Text>
              </View>
            </View>
            <Pressable
              onPress={handleClose}
              disabled={isSubmitting}
              className="w-10 h-10 items-center justify-center rounded-full bg-slate/10 active:bg-slate/20 shrink-0"
              accessibilityLabel={t("auth.closeModalA11y")}
            >
              <Ionicons name="close" size={20} color="#173D35" />
            </Pressable>
          </View>

          <ScrollView
            contentContainerStyle={{ padding: 20, paddingBottom: 40 }}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
          >
            {/* Mode Switcher */}
            <View className="flex-row bg-border/60 p-1 rounded-xl mb-5">
              <Pressable
                onPress={() => {
                  setMode("login");
                  setErrorMessage(null);
                }}
                style={[
                  {
                    flex: 1,
                    paddingVertical: 10,
                    paddingHorizontal: 8,
                    borderRadius: 8,
                    alignItems: "center",
                    justifyContent: "center",
                    minHeight: 44,
                  },
                  mode === "login" && {
                    backgroundColor: "#FFFFFF",
                    elevation: 1,
                  },
                ]}
              >
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                  style={{
                    fontSize: 14,
                    fontWeight: "700",
                    color: mode === "login" ? "#173D35" : "#66716D",
                  }}
                >
                  {t("auth.logIn")}
                </Text>
              </Pressable>

              <Pressable
                onPress={() => {
                  setMode("register");
                  setErrorMessage(null);
                }}
                style={[
                  {
                    flex: 1,
                    paddingVertical: 10,
                    paddingHorizontal: 8,
                    borderRadius: 8,
                    alignItems: "center",
                    justifyContent: "center",
                    minHeight: 44,
                  },
                  mode === "register" && {
                    backgroundColor: "#FFFFFF",
                    elevation: 1,
                  },
                ]}
              >
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                  style={{
                    fontSize: 14,
                    fontWeight: "700",
                    color: mode === "register" ? "#173D35" : "#66716D",
                  }}
                >
                  {t("auth.createAccount")}
                </Text>
              </Pressable>
            </View>

            {/* Error Banner */}
            {errorMessage && (
              <View className="flex-row items-center gap-2.5 p-3 rounded-xl bg-danger-600/10 border border-danger-600/30 mb-4">
                <Ionicons name="alert-circle" size={18} color="#B83D3D" />
                <Text className="text-xs font-semibold text-danger-600 flex-1 leading-4">
                  {errorMessage}
                </Text>
              </View>
            )}

            {/* Register: Full Name (Optional) */}
            {mode === "register" && (
              <View className="mb-3.5">
                <Text className="text-xs font-bold text-forest-900 mb-1.5 ml-1">
                  {t("auth.fullNameLabel")}{" "}
                  <Text className="text-slate font-normal">
                    ({t("common.optional")})
                  </Text>
                </Text>
                <TextInput
                  value={name}
                  onChangeText={setName}
                  placeholder={t("auth.namePlaceholder")}
                  placeholderTextColor="#94A3B8"
                  autoCapitalize="words"
                  editable={!isSubmitting}
                  className="bg-white border border-border rounded-xl px-4 py-3 text-ink text-sm min-h-[48px]"
                />
              </View>
            )}

            {/* Username Input */}
            <View className="mb-3.5">
              <Text className="text-xs font-bold text-forest-900 mb-1.5 ml-1">
                {t("auth.usernameLabel")}
              </Text>
              <View className="flex-row items-center bg-white border border-border rounded-xl px-3.5 min-h-[48px]">
                <Ionicons name="person-outline" size={18} color="#66716D" />
                <TextInput
                  value={username}
                  onChangeText={setUsername}
                  placeholder={t("auth.usernamePlaceholder")}
                  placeholderTextColor="#94A3B8"
                  autoCapitalize="none"
                  autoCorrect={false}
                  editable={!isSubmitting}
                  className="flex-1 ml-2.5 py-3 text-ink text-sm"
                />
              </View>
            </View>

            {/* Password Input */}
            <View className="mb-5">
              <Text className="text-xs font-bold text-forest-900 mb-1.5 ml-1">
                {t("auth.passwordLabel")}
              </Text>
              <View className="flex-row items-center bg-white border border-border rounded-xl px-3.5 min-h-[48px]">
                <Ionicons
                  name="lock-closed-outline"
                  size={18}
                  color="#66716D"
                />
                <TextInput
                  value={password}
                  onChangeText={setPassword}
                  placeholder={
                    mode === "register"
                      ? t("auth.passwordMinPlaceholder")
                      : t("auth.passwordPlaceholderShort")
                  }
                  placeholderTextColor="#94A3B8"
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                  autoCorrect={false}
                  editable={!isSubmitting}
                  className="flex-1 ml-2.5 py-3 text-ink text-sm"
                />
                <Pressable
                  onPress={() => setShowPassword((prev) => !prev)}
                  className="p-1.5 min-h-[40px] min-w-[40px] items-center justify-center"
                  accessibilityLabel={
                    showPassword
                      ? t("auth.hidePasswordA11y")
                      : t("auth.showPasswordA11y")
                  }
                >
                  <Ionicons
                    name={showPassword ? "eye-off-outline" : "eye-outline"}
                    size={18}
                    color="#66716D"
                  />
                </Pressable>
              </View>
            </View>

            {/* Submit Button */}
            <Pressable
              onPress={handleSubmit}
              disabled={isSubmitting}
              className="min-h-[48px] rounded-xl items-center justify-center shadow-sm flex-row gap-2 bg-forest-900"
              style={{ opacity: isSubmitting ? 0.7 : 1 }}
            >
              {isSubmitting ? (
                <ActivityIndicator color="#FFFFFF" size="small" />
              ) : (
                <>
                  <Ionicons
                    name={
                      mode === "login" ? "log-in-outline" : "person-add-outline"
                    }
                    size={20}
                    color="#FFFFFF"
                  />
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.8}
                    className="text-white font-extrabold text-sm"
                  >
                    {mode === "login"
                      ? t("auth.logIn")
                      : t("auth.createAccount")}
                  </Text>
                </>
              )}
            </Pressable>

            {/* Advanced: API Server URL Configuration */}
            <View className="mt-6 pt-4 border-t border-border/80">
              <Pressable
                onPress={() => setShowServerConfig((prev) => !prev)}
                className="flex-row items-center justify-between py-1 min-h-[44px]"
              >
                <View className="flex-row items-center gap-1.5">
                  <Ionicons name="server-outline" size={14} color="#66716D" />
                  <Text className="text-xs text-slate font-medium">
                    {t("auth.serverConfigTitle")}
                  </Text>
                </View>
                <Ionicons
                  name={showServerConfig ? "chevron-up" : "chevron-down"}
                  size={14}
                  color="#66716D"
                />
              </Pressable>

              {showServerConfig && (
                <View className="mt-2 p-3 bg-white border border-border rounded-xl">
                  <Text className="text-[11px] text-slate mb-1.5">
                    {t("auth.serverConfigHelper")}
                  </Text>
                  <TextInput
                    value={serverUrl}
                    onChangeText={setServerUrl}
                    placeholder="http://10.0.2.2:8000/api/v1"
                    placeholderTextColor="#94A3B8"
                    autoCapitalize="none"
                    autoCorrect={false}
                    className="bg-paper border border-border rounded-lg px-3 py-2 text-xs text-ink mb-2"
                  />
                  <Pressable
                    onPress={handleSaveServerUrl}
                    className="bg-emerald-700 py-2 rounded-lg items-center min-h-[36px] justify-center"
                  >
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.8}
                      className="text-white text-xs font-bold"
                    >
                      {t("auth.applyServerUrl")}
                    </Text>
                  </Pressable>
                </View>
              )}
            </View>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
