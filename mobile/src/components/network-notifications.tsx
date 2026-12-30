import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import Animated, { FadeInUp, FadeOutUp } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import * as Network from "expo-network";
import { isNetworkStateOnline } from "@/hooks/use-network-state";
import { useLanguage } from "@/i18n";

type BannerState = "hidden" | "offline" | "back-online";

const OFFLINE_TOAST_DURATION_MS = 3500;
const ONLINE_TOAST_DURATION_MS = 3000;

export function NetworkNotifications() {
  const insets = useSafeAreaInsets();
  const { t } = useLanguage();
  const prevOnline = useRef<boolean | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [banner, setBanner] = useState<BannerState>("hidden");

  const clearDismissTimer = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const dismiss = () => {
    clearDismissTimer();
    setBanner("hidden");
  };

  useEffect(() => {
    let active = true;

    const scheduleDismiss = (durationMs: number) => {
      clearDismissTimer();
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        setBanner("hidden");
      }, durationMs);
    };

    const handleNetworkState = (state: Network.NetworkState) => {
      if (!active || state.isConnected === undefined) return;

      const online = isNetworkStateOnline(state);

      if (prevOnline.current === null) {
        prevOnline.current = online;
        if (!online) {
          setBanner("offline");
          scheduleDismiss(OFFLINE_TOAST_DURATION_MS);
        }
        return;
      }

      if (prevOnline.current === online) return;
      prevOnline.current = online;

      if (!online) {
        setBanner("offline");
        scheduleDismiss(OFFLINE_TOAST_DURATION_MS);
      } else {
        setBanner("back-online");
        scheduleDismiss(ONLINE_TOAST_DURATION_MS);
      }
    };

    Network.getNetworkStateAsync().then(handleNetworkState).catch(() => {});
    const sub = Network.addNetworkStateListener(handleNetworkState);

    return () => {
      active = false;
      sub.remove();
      clearDismissTimer();
    };
  }, []);

  if (banner === "hidden") return null;

  const isOfflineBanner = banner === "offline";
  const bannerTitle = isOfflineBanner
    ? t("network.offlineTitle")
    : t("network.onlineTitle");
  const bannerBody = isOfflineBanner
    ? t("network.offlineBody")
    : t("network.onlineBody");

  return (
    <Animated.View
      entering={FadeInUp.duration(220)}
      exiting={FadeOutUp.duration(180)}
      pointerEvents="box-none"
      style={{ top: insets.top + 8 }}
      className="absolute left-4 right-4 z-50 items-center"
    >
      <Pressable
        onPress={dismiss}
        accessibilityRole="alert"
        accessibilityLiveRegion="polite"
        accessibilityLabel={`${bannerTitle}. ${bannerBody}`}
        accessibilityHint={t("network.tapToDismiss")}
        className={`w-full max-w-md flex-row items-center gap-3 px-4 py-3 rounded-2xl border shadow-md active:opacity-90 ${
          isOfflineBanner
            ? "bg-amber-50 border-amber-200"
            : "bg-emerald-50 border-emerald-200"
        }`}
      >
        <View
          className={`w-9 h-9 rounded-xl items-center justify-center ${
            isOfflineBanner ? "bg-amber-100" : "bg-emerald-100"
          }`}
        >
          <Ionicons
            name={isOfflineBanner ? "cloud-offline-outline" : "wifi-outline"}
            size={18}
            color={isOfflineBanner ? "#B45309" : "#047857"}
          />
        </View>

        <View className="flex-1">
          <Text
            className={`text-xs font-extrabold ${
              isOfflineBanner ? "text-amber-900" : "text-emerald-900"
            }`}
          >
            {bannerTitle}
          </Text>
          <Text
            className={`text-[11px] font-medium mt-0.5 ${
              isOfflineBanner ? "text-amber-700" : "text-emerald-700"
            }`}
          >
            {bannerBody}
          </Text>
        </View>
      </Pressable>
    </Animated.View>
  );
}
