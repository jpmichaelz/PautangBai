import { useNetworkState } from "expo-network";

export function useIsOnline(): boolean {
  const networkState = useNetworkState();
  return (
    Boolean(networkState.isConnected) &&
    networkState.isInternetReachable !== false
  );
}