import React, { useState, useEffect, lazy, Suspense } from "react";
import { motion } from "framer-motion";
import { useNavigate } from "react-router-dom";

import TricolorBurst from "../../components/TricolorBurst";
import KPICard from "./components/KPICard";
import MetricsCard from "../reports/components/MetricsCard";
import QualifiedBreakdownPanel from "../reports/components/QualifiedBreakdownPanel";
import { useFilteredMetrics } from "../reports/hooks/useFilteredMetrics";
import ActivityFunnel from "./components/ActivityFunnel";
import InsightSheet from "./components/InsightSheet";
import DashboardSummaryAlert from "./components/DashboardSummaryAlert";
import { fetchLeads } from "services/leads.service";
import { fetchMeeting } from "services/meeting.service";
import { useLeadsCount } from "hooks/useLeads";
import { useQuery } from "@tanstack/react-query";
import { getStoredUser, formatUserDisplayName } from "utils/permission";
import Icon from "../../components/AppIcon";
import FestiveDashboardDecor from "../../components/festive/FestiveDashboardDecor";
import FestiveHeroBand from "../../components/festive/FestiveHeroBand";
import RisingCrackers from "../../components/RisingCrackers";

// Heavy chart components — lazy so the dashboard shell paints instantly.
// Each chart pulls in recharts + framer-motion + its own per-bucket
// fetch loop; loading them up front blocks first paint. Splitting into
// per-chart chunks lets Vite stream them in parallel, and Suspense
// shows a skeleton in their place until the chunk + first data arrive.
// KPICard and DashboardSummaryAlert stay eager (above the fold).
const PipelineChart = lazy(() => import("./components/PipelineChart"));
const MultiLineChart = lazy(() => import("./components/MultiLineChart"));
const RightRail = lazy(() => import("./components/RightRail"));

// Skeleton placeholder for a chart card — same outer card shape as the
// real chart so there's no layout shift when the real one slots in.
const ChartSkeleton = ({ height = 320 }) => (
  <div className="bg-card border border-border rounded-xl p-4 sm:p-6 animate-pulse">
    <div className="h-4 w-40 bg-slate-200 rounded mb-4" />
    <div className="bg-slate-100 rounded-lg" style={{ height }} />
  </div>
);
/**
 * Festive hero switch.
 *
 * The Dussehra banner is kept, not deleted, so it can be brought back for
 * Diwali or the next festival — flip this to true and the greeting, artwork and
 * scrim return exactly as they were. The plain "Dashboard" heading renders
 * otherwise.
 *
 * A flag rather than a commented-out block on purpose: the hero carries its own
 * {/* ... *\/} comments, and JSX comments do not nest — commenting the block out
 * would end at the first inner close and break the build.
 */
const FESTIVE_HERO = false;

/* Seasonal skin: artwork over the page and a festive greeting banner. One
   flag, because a seasonal theme has to come off again without unpicking the
   dashboard — set it false in January and nothing else changes. */
const FESTIVE_DASHBOARD = false;

const Dashboard = () => {
  const navigate = useNavigate();
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [activeInsight, setActiveInsight] = useState(null);
  const [insightData, setInsightData] = useState([]);

  // update by filter

  const getTodayRange = () => {
    const now = new Date();

    const start = new Date();
    start.setHours(0, 0, 0, 0);

    return {
      start: start.toISOString(),
      end: now.toISOString(),
    };
  };
  const { start, end } = getTodayRange();
  // ✅ 1. HOOKS FIRST
  const thisMonthQuery = useLeadsCount([
    { type: "currentMonth", attribute: "createdAt" }
  ]);

  const todayQuery = useLeadsCount([
    {
      type: "today",
      attribute: "createdAt",
    },
  ]);

  const interestedQuery = useLeadsCount([
    {
      type: "in",
      attribute: "status",
      value: ["Interested"],
    },
    {
      type: "currentMonth",
      attribute: "createdAt",
    },
  ]);

  const lastMonthQuery = useLeadsCount([
    { type: "lastMonth", attribute: "createdAt" }
  ]);
  // yesterday 
  const yesterdayDate = new Date();
  yesterdayDate.setDate(yesterdayDate.getDate() - 1);

  const yesterdayStart = new Date(yesterdayDate);
  yesterdayStart.setHours(0, 0, 0, 0);

  const yesterdayEnd = new Date(yesterdayDate);
  yesterdayEnd.setHours(23, 59, 59, 999);

  const yesterdayQuery = useLeadsCount([
    {
      type: "between",
      attribute: "createdAt",
      value: [
        yesterdayStart.toISOString(),
        yesterdayEnd.toISOString(),
      ],
      dateTime: true,
    },
  ]);

  const interestedLastMonthQuery = useLeadsCount([
    { type: "lastMonth", attribute: "createdAt" },
    { type: "equals", attribute: "status", value: "Interested" }
  ]);

  // ✅ 2. EXTRACT DATA
  const thisMonth = thisMonthQuery.data || 0;
  const today = todayQuery.data || 0;
  const interested = interestedQuery.data || 0;

  const lastMonth = lastMonthQuery.data || 0;
  const yesterday = yesterdayQuery.data || 0;
  const interestedLastMonth = interestedLastMonthQuery.data || 0;

  // ✅ 3. CALCULATIONS
  const monthGrowth =
    lastMonth === 0
      ? 0
      : Math.round(((thisMonth - lastMonth) / lastMonth) * 100);

  const todayDiff = today - yesterday;

  const interestedGrowth =
    interestedLastMonth === 0
      ? 0
      : Math.round(
        ((interested - interestedLastMonth) / interestedLastMonth) * 100
      );

  // leads
  const { data, isLoading } = useQuery({
    queryKey: ["dashboard-leads"],
    queryFn: () => fetchLeads({ limit: 200, page: 1 }),

    staleTime: 1000 * 60 * 5,
    gcTime: 1000 * 60 * 10,

    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: 1,
  });
  const leads = data?.list || [];

  const { data: meetingData = [] } = useQuery({
    queryKey: ["meetings"],
    queryFn: fetchMeeting
  });

  const meetingsList = meetingData?.list || [];
  const isSameMonth = (date1, date2) => {
    const d1 = new Date(date1);
    return (
      d1.getMonth() === date2.getMonth() &&
      d1.getFullYear() === date2.getFullYear()
    );
  };
  // EspoCRM transports datetimes as "YYYY-MM-DD HH:mm:ss" in UTC.
  // Append Z so JS interprets as UTC, then format/compare in local tz.
  const toLocalDate = (value) => {
    if (!value) return null;
    const s = typeof value === "string" ? value.trim() : value;
    if (typeof s === "string" && s.length > 10) {
      return new Date(`${s.replace(" ", "T")}Z`);
    }
    return new Date(s);
  };
  const formatDate = (date) => {
    if (!date) return "—"; // null / undefined / empty

    const parsedDate = toLocalDate(date);

    if (!parsedDate || isNaN(parsedDate.getTime())) return "—"; // invalid date
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    })?.format(parsedDate);
  };
  const formatTime = (value) => {
    if (!value) return "—";

    const date = toLocalDate(value);
    if (!date) return "—";

    if (isNaN(date.getTime())) return "—";

    return date.toLocaleString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
    });
  };
  const isToday = (date) => {
    const d = toLocalDate(date);
    if (!d || isNaN(d.getTime())) return false;
    const now = new Date();
    return (
      d.getDate() === now.getDate() &&
      d.getMonth() === now.getMonth() &&
      d.getFullYear() === now.getFullYear()
    );
  };

  const isYesterday = (date) => {
    const d = toLocalDate(date);
    if (!d || isNaN(d.getTime())) return false;
    const y = new Date();
    y.setDate(y.getDate() - 1);
    return d.toDateString() === y.toDateString();
  };
  // calculate
  const now = new Date();

  const handleMenuToggle = () => {
    setIsSidebarOpen(!isSidebarOpen);
  };

  const handleSidebarClose = () => {
    setIsSidebarOpen(false);
  };

  const meetings = meetingsList.filter((m) => {
    const createdToday =
      m.createdAt &&
      isToday(m.createdAt);

    const scheduledToday =
      m.dateStart &&
      isToday(m.dateStart);

    return createdToday || scheduledToday;
  }).length;

  // Leads whose status was set to "Purchased" today — a closed-won counter.
  const purchased = leads.filter(
    (l) => l.status === "Purchased" && isToday(l.modifiedAt),
  ).length;

  const siteVisits = leads.filter(
    (l) => l.status === "Site Visit Done" && isToday(l.modifiedAt),
  ).length;

  // Leads moved into "Site Visit Scheduled" today — new bookings counter.
  const siteVisitsScheduled = leads.filter(
    (l) => l.status === "Site Visit Scheduled" && isToday(l.modifiedAt),
  ).length;
  // Close sidebar on escape key
  useEffect(() => {
    const handleEscape = (e) => {
      if (e?.key === "Escape") {
        setIsSidebarOpen(false);
      }
    };

    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
  }, []);

  // Opens the drill-down sheet for a funnel stage. Each stage filters a
  // different source (meetings vs. leads-by-status), all scoped to today.
  const openInsight = (key) => {
    let filtered = [];
    if (key === "meetings") {
      filtered = meetingsList
        .filter((m) => {
          const createdToday = m.createdAt && isToday(m.createdAt);
          const scheduledToday = m.dateStart && isToday(m.dateStart);
          return createdToday || scheduledToday;
        })
        .map((m) => {
          const createdToday = m.createdAt && isToday(m.createdAt);
          const scheduledToday = m.dateStart && isToday(m.dateStart);
          return {
            ...m,
            insightType:
              createdToday && scheduledToday
                ? "Created & Scheduled Today"
                : createdToday
                  ? "Created Today"
                  : "Scheduled Today",
          };
        });
    } else if (key === "purchased") {
      filtered = leads.filter(
        (l) => l.status === "Purchased" && isToday(l.modifiedAt),
      );
    } else if (key === "visits") {
      filtered = leads.filter(
        (l) => l.status === "Site Visit Done" && isToday(l.modifiedAt),
      );
    } else if (key === "siteVisitsScheduled") {
      filtered = leads.filter(
        (l) => l.status === "Site Visit Scheduled" && isToday(l.modifiedAt),
      );
    }
    setInsightData(filtered);
    setActiveInsight(key);
  };

  /**
   * "See details" on an insight record — open that lead's drawer.
   *
   * Uses the same route state the Pipeline cards use, so the Leads page's
   * existing deep-link effect does the work: it fetches the lead BY ID
   * (bypassing the list's pagination and filters, so this works even when the
   * lead is nowhere near page one) and opens the drawer on Overview.
   *
   * The sheet is closed first so its body-scroll lock is released before the
   * route changes, rather than relying on unmount ordering to undo it.
   */
  const openLeadFromInsight = (leadId) => {
    if (!leadId) return;
    setActiveInsight(null);
    navigate("/leads", { state: { leadId } });
  };

  // Qualification cards, shared with the Reports page rather than duplicated —
  // one definition of what "qualified" means, so the two pages can never drift
  // apart and quietly disagree.
  //
  // No filters here: the Dashboard has no filter bar, so these are all-time
  // totals. `includeStatusCards: false` skips the three current-status count
  // queries the Reports page needs and this one does not.
  const [qualifiedOpen, setQualifiedOpen] = useState(false);

  const {
    qualificationData,
    qualifyingBreakdown,
    breakdownLoading,
  } = useFilteredMetrics({
    filters: {},
    includeQualification: true,
    includeStatusCards: false,
    includeQualifyingBreakdown: qualifiedOpen,
  });

  const qualifiedTotal =
    qualificationData?.find((m) => m.title === "Qualified Now")?.value ?? 0;

  const kpiData = [
    {
      title: "This Month Leads",
      value: thisMonth,
      change: `${monthGrowth}%`,
      changeType: monthGrowth >= 0 ? "positive" : "negative",
      icon: "Users",
      iconBg: "bg-blue-100",
      iconColor: "#3B82F6",
      comparisonLabel: "last month",
    },
    {
      title: "Today Leads",
      value: today,
      // Day-over-day is an absolute count, not a %: daily percentages are too
      // noisy to be meaningful. The "vs yesterday" label marks it as a count.
      change: todayDiff >= 0 ? `+${todayDiff}` : `${todayDiff}`,
      changeType: todayDiff >= 0 ? "positive" : "negative",
      icon: "Calendar",
      iconBg: "bg-green-100",
      iconColor: "#10B981",
      comparisonLabel: "yesterday",
    },
    {
      // Shortened from "Interested Leads (This Month)" — the parenthetical
      // forced a 3-line wrap on the compact card and knocked the number off
      // the row's baseline. "vs last month" already implies the period.
      title: "Interested",
      value: interested,
      change: `${interestedGrowth}%`,
      changeType: interestedGrowth >= 0 ? "positive" : "negative",
      icon: "Star",
      iconBg: "bg-yellow-100",
      iconColor: "#F59E0B",
      comparisonLabel: "last month",
    },
  ];

  // "Good Morning / Afternoon / Evening" from the clock, and the first name
  // from the stored login. formatUserDisplayName turns "akhil_aajneeti_admin"
  // into "Akhil Aajneeti Admin"; only the first word belongs in a greeting.
  const greetingHour = new Date().getHours();
  const greeting =
    greetingHour < 12
      ? "Good Morning"
      : greetingHour < 17
        ? "Good Afternoon"
        : "Good Evening";
  const firstName = formatUserDisplayName(
    getStoredUser()?.username,
    "there",
  ).split(" ")[0];

  return (
    <div className="min-h-screen bg-background relative">
      <TricolorBurst />
      {FESTIVE_DASHBOARD && <FestiveDashboardDecor />}
      {/* A short show on arrival, not a permanent one: the login page runs
          its crackers continuously because you are there for seconds, while
          this is a working screen. Twelve seconds, then the loop stops
          scheduling frames entirely. */}
      {FESTIVE_DASHBOARD && <RisingCrackers showMs={12000} />}
      
      
      <main className="lg:ml-64 pt-16">
        {/* Festive hero. The artwork already carries "Happy Dussehra" and its
            blessing on the RIGHT, so the greeting takes the left, where the
            banner is open sky and garlands.

            The scrim matters: this is text over a photograph, and the area
            behind the greeting shifts as the banner is cropped at different
            widths. A cream gradient fading to transparent keeps the words
            legible at every size without hiding the art — without it the
            greeting would wash out over the bright sun at some breakpoints.

            The source PNG was 2131px and 2.4MB with a uniform 216-252 alpha
            (semi-transparent throughout rather than masked). Flattened to JPEG
            and resized to 1600px: 125KB, a 95% saving on a decorative image.

            Height is a straight trade against crop. The artwork is 2131x738,
            i.e. 2.89:1, and the dashboard's content column is ~1600px wide, so
            showing the composition WHOLE would mean a 550px-tall hero — far
            too much of the fold for a decorative band. At h-52 (208px) about 40%
            survives, and WHICH 40% is set by object-position rather than left
            to centre. Measured on the asset (554px tall): "Happy" occupies
            y=162-204 and "Dussehra" y=216-294, so 46% is the highest the frame
            can ride before it starts shaving the top off "Happy". That window
            keeps the full lockup, the archer's head, arms and bow, and the
            temple line; what it loses is dead sky above and the hem of his
            robe below. Pushing further up trades the lockup for his legs. */}
        {FESTIVE_HERO ? (
          <div className="m-4 sm:m-6">
            <section className="relative overflow-hidden rounded-2xl border border-border shadow-sm">
              <img
                src="/assets/images/festive-banner.jpg"
                alt=""
                aria-hidden="true"
                className="h-32 w-full select-none object-cover object-[50%_46%] sm:h-44 lg:h-52"
              />

              {/* Legibility wash for the greeting, and only the greeting.
                  Two failure modes to sit between. Originally this ran cream at
                  80% across the whole middle and only cleared at the far right,
                  which is where the artwork's content lives — the archer came
                  through as a ghost and the maroon "Happy Dussehra" lettering
                  flattened to pale pink. Pulled back to /30 clearing at 38%, the
                  opposite happened: the archer's hair starts around x=15%, well
                  inside the text column, so the subtitle's second line ran into
                  it with nothing behind to separate them.

                  So: opaque at the left edge, still 75% at 26% across — enough to
                  carry text over his hair — and completely clear by 46%, which
                  is short of the bow. The artwork keeps its full saturation from
                  the figure rightward; only the strip the words occupy is
                  lifted.

                  The stops MUST be bracketed — `via-[26%]`, not `via-26%`.
                  Tailwind's gradient stop-position scale only has multiples of
                  5, so `via-26%`/`to-46%` are not classes at all; they compile to
                  nothing and the gradient silently falls back to its defaults
                  (50% and 100%), which puts 75% cream across the entire banner.
                  That is exactly how this washed out the whole artwork twice. */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#FFF4E2] from-0% via-[#FFF4E2]/75 via-[26%] to-transparent to-[46%] dark:from-background dark:via-background/75"
              />

              <div className="absolute inset-y-0 left-0 flex max-w-[58%] flex-col justify-center px-5 sm:max-w-[34%] sm:px-8">
                <p className="text-xs font-semibold text-[#9F1239] sm:text-sm">
                  {greeting},
                </p>
                <h1 className="mt-0.5 truncate text-xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
                  {firstName} 👋
                </h1>
                <p className="mt-1 text-[11px] leading-snug text-slate-600 sm:text-sm">
                  Let's continue building stronger connections this Dussehra.
                </p>
              </div>
            </section>
          </div>
        ) : (
          <div className="relative z-10 m-6">
            {FESTIVE_DASHBOARD ? (
              <FestiveHeroBand
                title="Dashboard"
                subtitle="Welcome back! Here's what's happening with your sales today."
              />
            ) : (
              <>
                <h1 className="text-2xl lg:text-3xl font-bold heading-gradient mb-2">
                  Dashboard
                </h1>
                <p className="text-muted-foreground">
                  Welcome back! Here&apos;s what&apos;s happening with your
                  sales today.
                </p>
              </>
            )}
          </div>
        )}

        {/* Summary alert — overdue + follow-up-today leads. Plays a chime,
            lists clickable leads that open the lead drawer. Tighter mobile
            margin so the inner card has more breathing room. */}
        <div className="mx-2 sm:mx-5">
          <DashboardSummaryAlert />
        </div>

        {/* KPI Cards — responsive by design, never orphans the 3rd card:
              • md+  : 3 equal columns (hero drops to col-span-1)
              • < md : 2-col grid; hero (index 0) spans full width on top,
                       the two secondary metrics share the row below. */}
        <div className="grid grid-cols-2 md:grid-cols-3 gap-3 sm:gap-5 m-3 sm:m-5">
          {kpiData?.map((kpi, index) => (
            <motion.div
              key={index}
              className={`h-full ${index === 0 ? 'col-span-2 md:col-span-1' : 'col-span-1'}`}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: index * 0.1 }}
            >
              <KPICard {...kpi} festive={FESTIVE_DASHBOARD} featured={index === 0} isLoading={
                thisMonthQuery.isLoading ||
                todayQuery.isLoading ||
                interestedQuery.isLoading
              } />
            </motion.div>
          ))}
        </div>

        {/* Lead qualification — the same four cards as the Reports page.
            Below the KPI row because those answer "how are we doing this
            month"; these answer "what happened to all our leads". */}
        {qualificationData?.length > 0 && (
          <div className="m-3 sm:m-5">
            <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-5">
              {qualificationData.map((metric) => {
                const expandable = metric?.title === "Qualified Now";
                return (
                  <MetricsCard
                    key={metric?.title}
                    festive={FESTIVE_DASHBOARD}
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
            </div>

            {/* Takes the card grid's own gutter (gap-3 sm:gap-5) as its top
                margin, so the drawer sits in the same rhythm as the cards it
                belongs to instead of an arbitrary value. */}
            <QualifiedBreakdownPanel
              open={qualifiedOpen}
              rows={qualifyingBreakdown}
              total={qualifiedTotal}
              isLoading={breakdownLoading}
              className="mt-3 sm:mt-5"
            />
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between mb-4">
          {/* Main Content */}
          <div className="flex-1 p-4 lg:p-0 xl:pr-0">
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5 }}
            >

              {/* Pipeline Chart — lazy. Suspense shows a skeleton card
                  until the chunk downloads + the chart's first render. */}
              <div className="sm:m-5 py-3">
                <Suspense fallback={<ChartSkeleton />}>
                  <PipelineChart leads={leads} />
                </Suspense>
              </div>
              <div className="sm:m-5 py-3">
                <Suspense fallback={<ChartSkeleton />}>
                  <MultiLineChart leads={leads} />
                </Suspense>
              </div>

              {/* Today's Activity funnel */}
              <div className="sm:m-5 py-3">
                <ActivityFunnel
                  values={{
                    meetings,
                    siteVisitsScheduled,
                    visits: siteVisits,
                    purchased,
                  }}
                  activeInsight={activeInsight}
                  onSelect={openInsight}
                />
                {/* <RecentActivities activities={activities} /> */}
              </div>
              <InsightSheet
                activeInsight={activeInsight}
                data={insightData}
                onClose={() => setActiveInsight(null)}
                onOpenLead={openLeadFromInsight}
                formatDate={formatDate}
                formatTime={formatTime}
              />
            </motion.div>
          </div>

          {/* Right Rail — lazy. Contains StatusChart + IndustryChart
              which each fire ~17 and ~30 per-bucket fetches respectively;
              keeping them out of the initial chunk is a big TTI win. */}
          <div className="hidden xl:block max-w-96 p-6 border-l border-border bg-background">
            <Suspense fallback={<ChartSkeleton height={420} />}>
              <RightRail leads={leads} />
            </Suspense>
          </div>
        </div>
      </main>
    </div>
  );
};

export default Dashboard;
