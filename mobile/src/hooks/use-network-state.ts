import { type NetworkState, useNetworkState } from "expo-network";

export function isNetworkStateOnline(networkState: NetworkState): boolean {
  if (networkState.isConnected === undefined) {
    return true;
  }
  return (
    Boolean(networkState.isConnected) &&
    networkState.isInternetReachable !== false
  );
}

export function useIsOnline(): boolean {
  return isNetworkStateOnline(useNetworkState());
}