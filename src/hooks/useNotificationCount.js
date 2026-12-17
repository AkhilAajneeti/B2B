// hooks/useNotificationCount.js

import { useQuery } from "@tanstack/react-query";
import { fetchUnreadCount } from "services/notification.service";

export const useNotificationCount = (enabled) => {
  return useQuery({
    queryKey: ["notification-count"],
    queryFn: fetchUnreadCount,
    enabled,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    staleTime: 30000,
    // Poll, so a notification that arrives while the page is open is noticed
    // (the bell shakes and chimes). Without this the count was read once per
    // page load and the chime could never fire. Background tabs keep polling
    // on purpose: the chime is most useful while the user is in another tab.
    refetchInterval: 60 * 1000,
    refetchIntervalInBackground: true,
  });
};