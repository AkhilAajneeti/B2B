import React, { useState, useEffect, useMemo } from "react";
import { motion } from "framer-motion";
import { Helmet } from "react-helmet";

import TricolorBurst from "../../components/TricolorBurst";
import MetricsCard from "./components/MetricsCard";
import QualifiedBreakdownPanel from "./components/QualifiedBreakdownPanel";
import FilterControls from "./components/FilterControls";
import ConversionFunnelChart from "./components/ConversionFunnelChart";
import WinRateChart from "./components/WinRateChart";
import TablePagination from "./components/TablePagination";
// import { fetchSources, fetchStatus } from "services/others.service";
import Button from "components/ui/Button";
import Icon from "../../components/AppIcon";
import DealsTable from "./components/DealsTable";
// import { fetchLeads } from "services/leads.service";
import { useNewLeads } from "hooks/useLeads";
import { useTeamUsers } from "hooks/useTeams";
import { useFilteredMetrics } from "./hooks/useFilteredMetrics";
import { isMaskedUser } from "utils/permission";

const Reports = () => {
  // Persist filters / sort / page across navigation, exactly as the Leads
  // page does (pages/deals/index.jsx, key "deals.tableState"). A rep who
  // filters a report, opens a lead to check something and comes back expects
  // the report still filtered — losing it means re-picking a project, a date
  // range and a status every single time.
  //
  // sessionStorage, not localStorage: the filters should survive navigation
  // and a refresh, but not outlive the tab. A filter restored days later,
  // with no memory of setting it, reads as "the report is broken".
  //
  // Cleared only by the Clear-all button or closing the tab.
  const REPORTS_STATE_KEY = "reports.tableState";

  const DEFAULT_FILTERS = {
    search: "",
    // Multi-select — a rep can look at e.g. ["Interested", "Follow up"]
    // together. Empty array = no status filter. leads.service already turns an
    // array into Espo's `in` operator and still accepts the legacy string, so
    // the table needed no change for this.
    status: [],
    source: "",
    assignUser: "",
    team: "",
    dateType: "",        // 👈 NEW (today, before, between, etc.)
    closeDateFrom: "",
    closeDateTo: "",
    // Project, same pair the Leads filter uses: `cProject` is the label (it
    // drives the pill and the free-text fallback) and `cProjectRef` is the
    // CProjects record behind it, which leads.service turns into an EXACT
    // match across every project field a lead can carry. Both go to the
    // backend untouched via `filtersForBackend`, so the table AND the metric
    // cards honour the filter without further wiring.
    cProject: "",
    cProjectRef: null,
  };
  const DEFAULT_SORT = { key: "createdAt", direction: "desc" };

  const loadPersistedState = () => {
    try {
      const raw = sessionStorage.getItem(REPORTS_STATE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null; // storage disabled — the page still works, just forgetful
    }
  };
  const persisted = loadPersistedState();

  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  const [source, setSource] = useState([]);
  const [status, setStatus] = useState([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);
  const [limit, setLimit] = useState(20);
  // Restored with the filters — coming back to page 3 of a filtered report
  // and landing on page 1 is the same loss of place, just smaller.
  const [page, setPage] = useState(persisted?.page || 1);
  const [selectedDeals, setSelectedDeals] = useState([]);
  const [showAnalytics, setShowAnalytics] = useState(false);

  const [sortConfig, setSortConfig] = useState(
    persisted?.sortConfig || DEFAULT_SORT,
  );
  const [filters, setFilters] = useState(() => {
    // Spread over the defaults, not used raw: a value stored before a filter
    // existed — or after one was removed — must not leave the object missing
    // keys the rest of the page reads.
    const restored = { ...DEFAULT_FILTERS, ...(persisted?.filters || {}) };

    // Restricted accounts have no Source control on this page, so a stored
    // value would keep narrowing the report with nothing on screen to clear
    // it — which reads as "leads are missing". Same guard the Leads page
    // applies to its own withheld filters.
    if (isMaskedUser()) restored.source = "";

    // Status went from single-select to multi-select. A value persisted
    // before that migration is a plain string; left alone it would reach the
    // multi-select as a string and render as one character per option.
    if (typeof restored.status === "string") {
      restored.status = restored.status ? [restored.status] : [];
    }

    return restored;
  });

  // useEffect(() => {
  //   const loadSource = async () => {
  //     try {
  //       const data = await fetchSources();
  //       setSource(data.options || []);
  //       // console.log(data.list);
  //     } catch (error) {
  //       console.log("failed to fetch data", error);
  //     } finally {

  //     }
  //   };
  //   loadSource();
  // }, []);

  const handleSidebarToggle = () => {
    setIsSidebarOpen(!isSidebarOpen);
  };
  // Write the state back on every change, so it is there after a navigation
  // or a refresh. Page is included: coming back to page 3 of a filtered report
  // and being dropped on page 1 is the same loss of place, just smaller.
  useEffect(() => {
    try {
      sessionStorage.setItem(
        REPORTS_STATE_KEY,
        JSON.stringify({ filters, sortConfig, page }),
      );
    } catch {
      /* sessionStorage full / disabled — persistence degrades silently */
    }
  }, [filters, sortConfig, page]);

  const handleClearFilters = () => {
    setFilters(DEFAULT_FILTERS);
    // Remove the persisted copy too. Without this the state effect below
    // would simply write the cleared object back, which is harmless — but an
    // explicit remove keeps "cleared" meaning cleared even if that effect
    // changes.
    try {
      sessionStorage.removeItem(REPORTS_STATE_KEY);
    } catch {
      /* storage disabled — nothing was stored to begin with */
    }
    // `page` is what the query + pagination actually bind to; clearing filters
    // previously reset only the legacy `currentPage`, stranding the user on a
    // now-empty page of the widened result set.
    setPage(1);
    setCurrentPage(1);
  };

  const handleSidebarClose = () => {
    setIsSidebarOpen(false);
  };
  const handleSelectDeal = (dealId, isSelected) => {
    if (isSelected) {
      setSelectedDeals([...selectedDeals, dealId]);
    } else {
      setSelectedDeals(selectedDeals?.filter((id) => id !== dealId));
    }
  };
  const handleFiltersChange = (newFilters) => {
    setFilters(newFilters);
    // Reset pagination so a filter change doesn't leave the user on
    // an empty page 5 of the new (smaller) result set. The query +
    // pagination component bind to `page`; `currentPage` is legacy
    // state kept in sync until removed.
    setPage(1);
    setCurrentPage(1);
  };

  // Tapping a metric card toggles that status in the page filter — the single
  // source of truth that drives BOTH the cards and the table below. Now that
  // status is multi-select, tapping a second card ADDS it rather than
  // replacing the first, so "Not Interested + Call Later" is two clicks.
  // Tapping an active card removes just that one. Reset pagination so we
  // don't land on an empty page of the newly filtered set.
  const handleMetricClick = (status) => {
    setFilters((prev) => {
      const current = Array.isArray(prev.status)
        ? prev.status
        : prev.status
          ? [prev.status]
          : [];
      return {
        ...prev,
        status: current.includes(status)
          ? current.filter((v) => v !== status)
          : [...current, status],
      };
    });
    setPage(1);
    setCurrentPage(1);
  };

  // Close sidebar on route change or outside click
  useEffect(() => {
    const handleResize = () => {
      if (window.innerWidth >= 1024) {
        setIsSidebarOpen(false);
      }
    };

    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  // fetch status
  // useEffect(() => {
  //   const loadStatus = async () => {
  //     try {
  //       const data = await fetchStatus();
  //       setStatus(data.options || []);
  //       console.log(data.list);
  //     } catch (error) {
  //       console.log("failed to fetch data", error);
  //     } finally {
  //     }
  //   };
  //   loadStatus();
  // }, []);

  // Team filter → fetch the selected team's users and expose their ids as an
  // internal `_teamUserIds` field on the filters object, which the services
  // translate into `assignedUserId IN [...]`. Same derivation the Leads page
  // uses (there is no native team attribute on Lead), so "filter by team"
  // means "leads assigned to anyone on that team". The team-users query is
  // React Query cached, so switching teams is instant after the first use.
  const { data: filterTeamUsersData } = useTeamUsers(filters.team);
  const filterTeamUserIds = useMemo(
    () =>
      filters.team ? (filterTeamUsersData?.list || []).map((u) => u.id) : null,
    [filters.team, filterTeamUsersData],
  );
  // Both the table and the metric cards read from this so their numbers can
  // never disagree about which team is in scope.
  const filtersForBackend = useMemo(
    () =>
      filters.team && filterTeamUserIds !== null
        ? { ...filters, _teamUserIds: filterTeamUserIds }
        : filters,
    [filters, filterTeamUserIds],
  );

  // Report Analytics scope. The charts stay deliberately decoupled from the
  // rest of the filter bar (they chart the full year, independent of the
  // table's status/source/date), but they DO honour the team filter — a
  // "Team: X" chip should mean the same thing everywhere on the page. Passing
  // only the team scope keeps the chart cache keyed on team alone, so it isn't
  // refetched every time an unrelated filter changes.
  const chartFilters = useMemo(
    () =>
      filters.team && filterTeamUserIds !== null
        ? { _teamUserIds: filterTeamUserIds }
        : {},
    [filters.team, filterTeamUserIds],
  );

  const { data: leadsData, isLoading } = useNewLeads({
    limit,
    page,
    filters: filtersForBackend,
    orderBy: sortConfig.key,
    order: sortConfig.direction,
  });
  const leads = leadsData?.list || [];
  const total = leadsData?.total || 0;
  const isWithinSelectedDays = (createdAt, selectedDay) => {
    if (!selectedDay) return true;

    const createdDate = new Date(`${createdAt?.replace(" ", "T")}Z`);
    const today = new Date();

    // Reset time for accurate comparison
    today.setHours(0, 0, 0, 0);

    const compareDate = new Date(createdDate);
    compareDate.setHours(0, 0, 0, 0);

    const diffInDays = (today - compareDate) / (1000 * 60 * 60 * 24);

    switch (selectedDay) {
      case "Today":
        return diffInDays === 0;

      case "Yesterday":
        return diffInDays === 1;

      case "Last 3 Days":
        return diffInDays >= 0 && diffInDays <= 2;

      case "Last 7 Days":
        return diffInDays >= 0 && diffInDays <= 6;

      case "Current Month":
        return (
          createdDate.getMonth() === today.getMonth() &&
          createdDate.getFullYear() === today.getFullYear()
        );

      default:
        return true;
    }
  };

  const handlePageChange = (page) => {
    setCurrentPage(page);
  };

  const handleItemsPerPageChange = (newItemsPerPage) => {
    setItemsPerPage(newItemsPerPage);
    setCurrentPage(1);
  };
  const totalPages = Math.ceil(total / limit);
  const handleSort = (key) => {
    setSortConfig((prevConfig) => ({
      key,
      direction:
        prevConfig?.key === key && prevConfig?.direction === "asc"
          ? "desc"
          : "asc",
    }));
    // Re-sorting reorders the whole result set, so jump back to page 1 —
    // otherwise you can land on a page that no longer exists.
    setPage(1);
    setCurrentPage(1);
  };

  // Filter-aware metrics — each card runs its own backend count against the
  // full filtered dataset, so the numbers stay correct beyond page 1.
  // Uses `filtersForBackend` (not raw `filters`) so the team filter narrows the
  // cards exactly as it narrows the table below them.
  // The qualification row is admin-only while the Reports rebuild is in
  // progress, matching the Team Performance page. Passing the flag (rather than
  // rendering and hiding) also means the four extra count queries never fire
  // for anyone who would not see them.
  // The Qualified Now card opens a drawer with its per-status split.
  // Its queries are tied to this flag, so an unopened drawer costs nothing.
  const [qualifiedOpen, setQualifiedOpen] = useState(false);

  const {
    metricsData,
    qualificationData,
    qualifyingBreakdown,
    breakdownLoading,
  } = useFilteredMetrics({
    filters: filtersForBackend,
    includeQualification: true,
    includeQualifyingBreakdown: qualifiedOpen,
  });

  const qualifiedTotal =
    qualificationData?.find((m) => m.title === "Qualified Now")?.value ?? 0;

  return (
    <>
      <Helmet>
        <meta
          name="description"
          content="Comprehensive sales analytics with interactive visualizations and export capabilities for data-driven decision making"
        />
      </Helmet>
      <div className="min-h-screen bg-background relative">
      <TricolorBurst />
        
        

        <main className="lg:ml-64 pt-16">
          <div className="p-4 lg:p-8">
            {/* Page Header */}
            <motion.div
              initial={{ opacity: 0, y: -20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3 }}
              className="mb-8"
            >
              <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between space-y-4 lg:space-y-0">
                <div>
                  <h1 className="text-3xl font-bold heading-gradient">
                    Reports & Analytics
                  </h1>
                  <p className="text-muted-foreground mt-2">
                    Comprehensive sales insights and performance metrics
                  </p>
                </div>

                <div className="flex items-center space-x-3">
                  <div className="flex items-center space-x-2 text-sm text-muted-foreground">
                    <div className="w-2 h-2 bg-success rounded-full animate-pulse" />
                    <span>Live data</span>
                  </div>
                </div>
              </div>
            </motion.div>

            {/* Key Metrics Cards */}

            {/* NOTE for whoever reads these numbers next: the two rows count
                different things and OVERLAP. The row above is a lead's journey
                (was it ever qualified); the row below is its current status. A
                lead that was Follow up and is now Not Interested appears in
                both "Qualified, Then Lost" and "Not Interested", so adding the
                rows together exceeds the total. That is correct, not a bug. */}
            {qualificationData?.length > 0 && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.5, delay: 0.1 }}
                className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-5 mb-8"
              >
                {qualificationData.map((metric) => {
                  // Only this card expands; the others are plain counts, and
                  // giving them a pointer cursor would promise an interaction
                  // that is not there.
                  const expandable = metric?.title === "Qualified Now";
                  return (
                    <MetricsCard
                      key={metric?.title}
                      title={metric?.title}
                      value={metric?.value}
                      icon={metric?.icon}
                      from={metric?.from}
                      to={metric?.to}
                      description={metric?.description}
                      share={metric?.share}
                      expandable={expandable}
                      expanded={expandable && qualifiedOpen}
                      selected={expandable && qualifiedOpen}
                      onClick={
                        expandable
                          ? () => setQualifiedOpen((open) => !open)
                          : undefined
                      }
                    />
                  );
                })}
              </motion.div>
            )}

            <QualifiedBreakdownPanel
              open={qualifiedOpen}
              rows={qualifyingBreakdown}
              total={qualifiedTotal}
              isLoading={breakdownLoading}
            />

            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.5, delay: 0.15 }}
              className="grid grid-cols-2 xl:grid-cols-3 gap-3 sm:gap-5 mb-8"
            >
              {metricsData?.map((metric) => (
                <MetricsCard
                  key={metric?.title}
                  title={metric?.title}
                  value={metric?.value}
                  icon={metric?.icon}
                  from={metric?.from}
                  to={metric?.to}
                  description={metric?.description}
                  share={metric?.share}
                  selected={
                    Array.isArray(filters.status)
                      ? filters.status.includes(metric?.status)
                      : filters.status === metric?.status
                  }
                  onClick={() => handleMetricClick(metric?.status)}
                />
              ))}
            </motion.div>

            {/* Filter Controls */}
            <FilterControls
              filters={filters}
              status={status}
              source={source}
              onFiltersChange={handleFiltersChange}
              onClearFilters={handleClearFilters}
              dealCount={total}
              selectedCount={selectedDeals?.length}
              toggleAnalytics={() => setShowAnalytics((prev) => !prev)}
            />

            {/* Charts Grid */}
            {showAnalytics && (
              <>
                <div className="flex justify-between items-center mb-4">
                  <h2 className="text-lg font-semibold">Report Analytics</h2>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => setShowAnalytics((prev) => !prev)}
                  >
                    <Icon name="X" size={20} />
                  </Button>
                </div>

                {/*
                  Charts fetch the full year's dataset independently — the
                  table's status / source / date filters deliberately do NOT
                  narrow them. The one exception is the TEAM filter, which they
                  do honour, so a "Team: X" chip scopes the whole page
                  consistently. The funnel pulls the shared record dataset;
                  the Win Rate chart counts per month server-side under its own
                  query key, so they no longer share a request — see
                  fetchMonthlyWinRateCounts for why it stopped pulling records.
                */}
                <div className="grid grid-cols-1 gap-6 mb-8">
                  <ConversionFunnelChart
                    filters={chartFilters}
                    enabled={showAnalytics}
                  />
                  <WinRateChart filters={chartFilters} enabled={showAnalytics} />
                </div>
              </>
            )}
            {/* table + pagination — one rounded card: table is the body,
                pagination is the footer, sharing border/shadow/corners. */}
            <div className="overflow-hidden rounded-2xl border border-[rgba(20,20,30,0.08)] shadow-[0_1px_2px_rgba(16,24,40,.04),0_4px_16px_rgba(16,24,40,.06)]">
              <DealsTable
                deals={leads}
                sortConfig={sortConfig}
                onSelectDeal={handleSelectDeal}
                onSort={handleSort}
                currentPage={page}
                itemsPerPage={limit}
                isLoading={isLoading}
              />
              <TablePagination
                currentPage={page}
                totalPages={totalPages}
                totalItems={total}
                itemsPerPage={limit}
                onPageChange={(p) => setPage(p)}
                onItemsPerPageChange={(val) => {
                  setLimit(val);
                  setPage(1);
                }}
              />
            </div>

            {/* Revenue Forecasting - Full Width */}
            {/* <div className="mb-8">
              
              <RevenueChart />
            </div> */}

            {/* Export Controls */}
            {/* <ExportControls /> */}

            {/* Additional Insights */}
            {/* <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: 0.4 }}
              className="mt-8 bg-card border border-border rounded-xl p-6"
            >
              <h3 className="text-lg font-semibold text-foreground mb-4">
                Key Insights
              </h3>

              {monthlyInsights && (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
      
                  <div className="space-y-2">
                    <h4 className="font-medium text-foreground">
                      Top Performing Month
                    </h4>
                    <p className="text-sm text-muted-foreground">
                      {monthlyInsights.bestMonth.month} achieved the highest win
                      rate at {monthlyInsights.bestMonth.winRate}% with{" "}
                      {monthlyInsights.bestMonth.won} deals closed
                    </p>
                  </div>

          
                  <div className="space-y-2">
                    <h4 className="font-medium text-foreground">
                      Overall Conversion Rate
                    </h4>
                    <p className="text-sm text-muted-foreground">
                      The team closed {monthlyInsights.totalDeals} leads with an
                      overall win rate of {monthlyInsights.overallWinRate}%
                    </p>
                  </div>

             
                  <div className="space-y-2">
                    <h4 className="font-medium text-foreground">
                      Conversion Opportunity
                    </h4>
                    <p className="text-sm text-muted-foreground">
                      Increasing win rate by just 5% could significantly improve
                      monthly performance.
                    </p>
                  </div>
                </div>
              )}
            </motion.div> */}
          </div>
        </main>
      </div>
    </>
  );
};

export default Reports;
