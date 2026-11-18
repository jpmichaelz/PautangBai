import { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import Animated, { FadeInUp, FadeOutUp } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useIsOnline } from "@/hooks/use-network-state";

type BannerState = "hidden" | "offline" | "back-online";

export function NetworkNotifications() {
  const isOnline = useIsOnline();
  const insets = useSafeAreaInsets();
  const prevOnline = useRef<boolean | null>(null);
  const [banner, setBanner] = useState<BannerState>("hidden");

  useEffect(() => {
    if (prevOnline.current === null) {
      prevOnline.current = isOnline;
      if (!isOnline) {
        setBanner("offline");
      }
      return;
    }

    if (prevOnline.current === isOnline) return;
    prevOnline.current = isOnline;

    if (!isOnline) {
      setBanner("offline");
      return;
    }

    setBanner("back-online");
    const timer = setTimeout(() => {
      setBanner("hidden");
    }, 3000);
    return () => clearTimeout(timer);
  }, [isOnline]);

  if (banner === "hidden") return null;

  const isOfflineBanner = banner === "offline";

  return (
    <Animated.View
      entering={FadeInUp.duration(220)}
      exiting={FadeOutUp.duration(180)}
      pointerEvents="none"
      style={{ top: insets.top + 8 }}
      className="absolute left-4 right-4 z-50 items-center"
    >
      <View
        className={`w-full max-w-md flex-row items-center gap-3 px-4 py-3 rounded-2xl border shadow-md ${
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
            {isOfflineBanner ? "No Internet Connection" : "Back Online"}
          </Text>
          <Text
            className={`text-[11px] font-medium mt-0.5 ${
              isOfflineBanner ? "text-amber-700" : "text-emerald-700"
            }`}
          >
            {isOfflineBanner
              ? "Changes are saved locally and will sync later."
              : "Connection restored. Ready to sync."}
          </Text>
        </View>
      </View>
    </Animated.View>
  );
}
