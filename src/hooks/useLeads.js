import { keepPreviousData, useQuery } from "@tanstack/react-query"
import { fetchLeads, fetchLeadsCount, fetchNewLeads } from "services/leads.service"

export const useLeads = ({ limit, page }) => {
    return useQuery({
        queryKey: ["leads", limit, page],
        queryFn: () => fetchLeads({ limit, page }),
        placeholderData: keepPreviousData,
        staleTime: 1000 * 60 * 2,
        gcTime: 1000 * 60 * 10,

        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
        refetchOnMount: false,
    })
}

export const useLeadsCount = (filters) => {
    // Include the current user id in the queryKey so React Query treats
    // different users' counts as different cache entries. The previous
    // key `["leads-count", filters]` was filter-only: after logout +
    // login as a different user (same tab, no full reload), the new
    // user saw the previous user's cached number until the React
    // Query cache aged out — that's the "dashboard shows wrong count
    // after switching users" bug.
    let userId = "guest";
    try {
        userId = JSON.parse(localStorage.getItem("login_object"))?.id || "guest";
    } catch {
        userId = "guest";
    }
    return useQuery({
        queryKey: ["leads-count", userId, filters], // 🔥 user-scoped
        queryFn: () => fetchLeadsCount(filters),
        keepPreviousData: true,
        staleTime: 1000 * 60 * 5, // cache 5 min
        cacheTime: 1000 * 60 * 30, // keep in memory 30 min
    });
};
// `enabled` (default true) lets a component that is mounted but hidden — the
// parent picker inside the task/meeting forms — skip the request until shown.
export const useNewLeads = ({ limit, page, filters, orderBy = "createdAt", order = "desc", enabled = true }) => {
    return useQuery({
        queryKey: ["leads", limit, page, filters, orderBy, order],
        enabled,
        queryFn: () => fetchNewLeads({ limit, page, filters, orderBy, order }),
        placeholderData: keepPreviousData,
        staleTime: 1000 * 60 * 2,
        gcTime: 1000 * 60 * 10,
        retry: 1,
        // Leads change from under the user (other reps, imports), so this list
        // has to self-refresh. `placeholderData` above keeps the previous rows
        // on screen during a background refetch, so none of this flickers.
        refetchOnWindowFocus: true,
        refetchOnReconnect: true,
        refetchOnMount: true,
        // Poll every 30 minutes. Only the mounted page+filter combo polls, and
        // `refetchIntervalInBackground: false` stops hidden tabs from firing.
        // The list also refetches on mount/focus/reconnect above, so the user
        // still sees fresh rows whenever they return to the tab.
        refetchInterval: 30 * 60 * 1000,
        refetchIntervalInBackground: false,
    })
}
