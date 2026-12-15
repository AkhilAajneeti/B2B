import React, { useState, useEffect, useLayoutEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import Icon from "../AppIcon";
import Button from "./Button";
import {
  isElevated,
  isSupAdmin,
  isMaskedUser,
  canManageTeamMembers,
  canOpenPage,
  canSeeVerifiedLeads,
  canSeeTasks,
  canSeeTeamPerformance,
} from "../../utils/permission";
import Diya from "../festive/Diya";
import { readCollapsed, subscribeCollapsed } from "utils/sidebarCollapse";

/* Seasonal footer panel on the sidebar. One flag, off in January. */
const FESTIVE_SIDEBAR = false;


// Per-item icon colour. Keyed by route so the navigationItems array stays
// about navigation and this stays about appearance.
//
// Hues are semantic where the item allows it — Inactive Leads is deliberately
// the only grey one, Site Visits green for "go", Campaigns amber for outbound
// — and otherwise spaced around the wheel so adjacent rows never share a tone.
//
// Full literal class strings, not composed ones: Tailwind's JIT scans source
// text, so `text-${hue}-500` would never be generated and the icon would ship
// unstyled.
const NAV_ICON_STYLES = {
  "/dashboard": {
    icon: "text-indigo-500 dark:text-indigo-400",
    row: "hover:bg-indigo-50",
    tile: "group-hover:bg-indigo-100",
    bar: "bg-indigo-500",
  },
  "/leads": {
    icon: "text-rose-500 dark:text-rose-400",
    row: "hover:bg-rose-50",
    tile: "group-hover:bg-rose-100",
    bar: "bg-rose-500",
  },
  "/verified-leads": {
    icon: "text-emerald-500 dark:text-emerald-400",
    row: "hover:bg-emerald-50",
    tile: "group-hover:bg-emerald-100",
    bar: "bg-emerald-500",
  },
  "/inactive-leads": {
    icon: "text-slate-400",
    row: "hover:bg-slate-100",
    tile: "group-hover:bg-slate-200",
    bar: "bg-slate-400",
  },
  "/campaigns": {
    icon: "text-amber-500 dark:text-amber-400",
    row: "hover:bg-amber-50",
    tile: "group-hover:bg-amber-100",
    bar: "bg-amber-500",
  },
  "/pipeline": {
    icon: "text-violet-500 dark:text-violet-400",
    row: "hover:bg-violet-50",
    tile: "group-hover:bg-violet-100",
    bar: "bg-violet-500",
  },
  "/sitevisite": {
    icon: "text-emerald-500 dark:text-emerald-400",
    row: "hover:bg-emerald-50",
    tile: "group-hover:bg-emerald-100",
    bar: "bg-emerald-500",
  },
  "/tasks": {
    icon: "text-blue-500 dark:text-blue-400",
    row: "hover:bg-blue-50",
    tile: "group-hover:bg-blue-100",
    bar: "bg-blue-500",
  },
  "/activities": {
    icon: "text-fuchsia-500 dark:text-fuchsia-400",
    row: "hover:bg-fuchsia-50",
    tile: "group-hover:bg-fuchsia-100",
    bar: "bg-fuchsia-500",
  },
  "/reports": {
    icon: "text-cyan-600 dark:text-cyan-300",
    row: "hover:bg-cyan-50",
    tile: "group-hover:bg-cyan-100",
    bar: "bg-cyan-600",
  },
  "/team-performance": {
    icon: "text-teal-600 dark:text-teal-300",
    row: "hover:bg-teal-50",
    tile: "group-hover:bg-teal-100",
    bar: "bg-teal-600",
  },
  "/team-members": {
    icon: "text-orange-500 dark:text-orange-400",
    row: "hover:bg-orange-50",
    tile: "group-hover:bg-orange-100",
    bar: "bg-orange-500",
  },
  "/import": {
    icon: "text-sky-500 dark:text-sky-400",
    row: "hover:bg-sky-50",
    tile: "group-hover:bg-sky-100",
    bar: "bg-sky-500",
  },
  "/settings": {
    icon: "text-zinc-500",
    row: "hover:bg-zinc-100",
    tile: "group-hover:bg-zinc-200",
    bar: "bg-zinc-500",
  },
  "/help": {
    icon: "text-teal-500 dark:text-teal-400",
    row: "hover:bg-teal-50",
    tile: "group-hover:bg-teal-100",
    bar: "bg-teal-500",
  },
};

const DEFAULT_NAV_ICON_STYLE = {
  icon: "text-slate-500",
  row: "hover:bg-slate-100",
  tile: "group-hover:bg-slate-200",
  bar: "bg-slate-400",
};

/**
 * The dashboard's hero gradient, reused VERBATIM.
 *
 * Same three stops and the same 135° angle as the "needs you today" count
 * tile, so the sidebar and the dashboard are visibly the same product rather
 * than two palettes that happen to share a red.
 *
 * Two strengths, and the pairing is the point: thirteen fully saturated tiles
 * would be a wall of colour — the exact problem the eleven-hue rainbow had.
 * Idle rows wear a 15%-alpha wash of the same ramp, and the full gradient
 * arrives only under the pointer, so the colour marks intent instead of
 * shouting continuously.
 */
/**
 * The panel background: an ORANGE wash.
 *
 * Deliberately orange only. The first pass carried the dashboard tile's full
 * ramp (amber -> red -> brand maroon); the maroon stop made the lower half of
 * the panel read as a second brand surface competing with the #8D022E footer
 * directly beneath it.
 *
 * Runs BOTTOM to TOP: white at the head, deepening to orange at the foot.
 * The white stop is opaque enough to cover the cream base, so the logo area
 * reads as clean white and the colour builds as the eye travels down into the
 * maroon footer.
 *
 * Alphas are low because the nav labels are dark text. At full strength
 * orange puts `text-slate-600` at roughly 2:1, which is unreadable; the whole
 * sidebar would have to flip to white text, and the cream logo and the
 * maroon footer were both drawn for a light panel. At these values every
 * label stays above 7:1.
 */
const SIDEBAR_GRADIENT_BG = [
  "linear-gradient(180deg,",
  "#FFFFFF 0%,",
  "rgba(255,255,255,0.75) 18%,",
  "rgba(255,255,255,0.15) 38%,",
  "rgba(245,158,11,0.12) 68%,",
  "rgba(249,115,22,0.22) 100%)",
].join(" ");

/**
 * Which group each row belongs to.
 *
 * Thirteen flat items overflowed the panel and forced a scrollbar for the
 * sake of two rows. Grouping gives the eye three short lists instead of one
 * long one, and the headings double as the vertical rhythm that the removed
 * icon tiles used to provide.
 *
 * Keyed by path rather than written onto the items so the nav array — with
 * its per-item permission flags and its commented-out entries — stays
 * untouched. A path missing from here simply gets no heading.
 */
const NAV_SECTIONS = {
  "/dashboard": "Work",
  "/leads": "Work",
  "/verified-leads": "Work",
  "/inactive-leads": "Work",
  "/campaigns": "Work",
  "/pipeline": "Work",
  "/sitevisite": "Work",
  "/tasks": "Work",
  "/activities": "Insights",
  "/reports": "Insights",
  "/team-performance": "Insights",
  "/team-members": "Account",
  "/import": "Account",
  "/settings": "Account",
  "/help": "Account",
};
const Sidebar = ({ isOpen = false, onClose }) => {
  const location = useLocation();
  const navigate = useNavigate();
  const [isUpgradeCardVisible, setIsUpgradeCardVisible] = useState(true);

  // Desktop-only collapse: shrink the sidebar down to an icon rail and back.
  // Persisted so the choice survives reloads + page navigation. A
  // `sidebar-collapsed` class on <body> lets the page-content margins
  // (lg:ml-64) and header offset (ml-64) follow — see index.css. Mobile keeps
  // the full drawer regardless (all collapse styles are `lg:`-scoped).
  //
  // THE STATE IS NO LONGER OWNED HERE. The control that collapses the sidebar
  // moved to the header, which is a sibling under AppLayout and cannot reach
  // this component's useState — so the value lives in utils/sidebarCollapse
  // and this subscribes to it. A control that hides the sidebar must not be
  // able to disappear with it, which is what the old chevron did: it shrank
  // into the rail it was collapsing.
  const [collapsed, setCollapsed] = useState(readCollapsed);

  useEffect(() => subscribeCollapsed(setCollapsed), []);

  // The body class stays this component's job: it describes the sidebar, and
  // the CSS that reads it is the sidebar's layout contract with the pages.
  // Persistence is the store's job, so it is deliberately not repeated here.
  //
  // useLayoutEffect, NOT useEffect. The rail's own width comes from React
  // state and is right on the first render, but the page margins come from
  // this body class — so with useEffect a collapsed session painted one frame
  // with a 4rem rail and 16rem content margins before snapping into place.
  // useLayoutEffect runs before the browser paints the mounted tree, which is
  // enough here because #root is empty until React mounts.
  useLayoutEffect(() => {
    document.body.classList.toggle("sidebar-collapsed", collapsed);
  }, [collapsed]);

  // Items marked `adminOnly` are visible to elevated users only.
  // "Elevated" = type=admin OR the Owner / Manager role.
  //
  // This now calls the SHARED helper instead of re-deriving roles here. The
  // local copy read the same four role shapes (`role`, `roles`, `rolesNames`,
  // `roleNames`) and lowercased them, but omitted a role literally named
  // "admin", so it could disagree with permission.isElevated() for such a
  // user. That matters as of 2026-12-01: /sitevisite's route guard uses
  // isElevated, and if the two predicates differ the sidebar hides a button
  // for a page the URL still opens (or vice versa).
  const isAdmin = isElevated();

  const navigationItems = [
    {
      label: "Dashboard",
      path: "/dashboard",
      icon: "LayoutDashboard",
      badge: null,
    },
    // {
    //   label: "Sales Team",
    //   path: "/sales-team",
    //   icon: "Users",
    //   badge: null,
    // },
    {
      label: "Leads",
      path: "/leads",
      icon: "Target",

    },
    {
      // Leads the verification team has checked (cLeadVerificationStatus set).
      // TeleCaller, admin type and the aajneeti account — same predicate as
      // the route.
      label: "Verified Leads",
      path: "/verified-leads",
      icon: "BadgeCheck",
      badge: null,
      canSee: canSeeVerifiedLeads,
    },
    {
      label: "Inactive Leads",
      path: "/inactive-leads",
      // Was "Recycle", which reads as re-engagement rather than "out of play".
      icon: "UserX",
    },
    {
      // Two lines on purpose. "My Campaigns" alone never told anyone that
      // lead distribution lives here, and a single-line label long enough to
      // say both would just truncate at this rail width.
      label: "My Projects / Lead Distribution",
      labelLines: ["My Projects /", "Lead Distribution"],
      path: "/campaigns",
      // Was "Layers" — generic stacking, nothing to do with campaigns.
      icon: "Megaphone",
      // Visible only to elevated users — type=admin, role=owner, or
      // role=manager. The check happens via the `isAdmin` flag computed
      // at the top of this component (see the comment there for the full
      // truth table).
      // adminOnly: true,
    },
    
        {
      label: "Pipeline",
      path: "/pipeline",
      icon: "Filter",
      badge: null,
      // Internal-team surface — restricted accounts don't work leads through
      // the pipeline, so the section is hidden from them. The /pipeline route
      // is guarded too (see Routes.jsx); hiding the button alone would leave
      // the page one typed URL away.
      hideWhenMasked: true,
    },
    {
      label: "Site Visits",
      path: "/sitevisite",
      icon: "CalendarCheck",
      // Temporarily hidden from reps while the section is being built —
      // visible to admin / owner / manager only. Remove this once done.
      adminOnly: true,
    },
    // {
    //   label: "Meeting",
    //   path: "/meeting",
    //   icon: "Projector",

    // },
    {
      label: "Task",
      path: "/tasks",
      icon: "ListChecks",
      // Internal-team surface — see Pipeline above — but open to the aajneeti
      // account (canSeeTasks). Same predicate as the route.
      canSee: canSeeTasks,
    },
    // {
    //   label: "Training",
    //   path: "/call",
    //   icon: "Phone",

    // },
    {
      label: "Activities",
      path: "/activities",
      // Was "Calendar", a near-duplicate of Site Visits' CalendarCheck two rows
      // above — two calendar glyphs in one list are hard to tell apart at 18px.
      icon: "Activity",
      badge: null,
      // Internal-team surface — see Pipeline above. Route guarded to match.
      hideWhenMasked: true,
    },
    {
      label: "Reports",
      path: "/reports",
      icon: "BarChart3",
      badge: null,
    },
    {
      label: "Team Performance",
      path: "/team-performance",
      icon: "Trophy",
      badge: null,
      // Owner role or admin-by-type. `canSee` holds the SAME predicate the
      // route uses, so the button and the URL can never disagree about who may
      // open this — the failure mode a separate boolean flag invites.
      canSee: canSeeTeamPerformance,
    },
    {
      // Owners add and manage their own team's logins here (CUserProfile).
      // `canSee` is the route's own predicate, so the entry and the URL
      // always agree.
      label: "Team Members",
      path: "/team-members",
      icon: "UserCog",
      badge: null,
      canSee: canManageTeamMembers,
    },
    {
      label: "Import",
      path: "/import",
      icon: "Upload",
      // Same elevated-only gate as My Campaigns — type=admin, role=owner,
      // or role=manager. Reps shouldn't see the bulk-import surface.
      isSupAdmin: true,
    },
    {
      label: "Settings",
      path: "/settings",
      icon: "Settings",
      badge: null,
      // Restricted accounts don't get Settings. The /settings route is guarded
      // too (see Routes.jsx) — hiding the button alone would still leave the
      // page reachable by typing the URL.
      hideWhenMasked: true,
    },
    {
      label: "Help Center",
      path: "/help",
      // LifeBuoy is the near-universal help affordance; a notebook reads as
      // documentation or notes.
      icon: "LifeBuoy",
      badge: null,
    },

    // {  
    //   label: "Integrations",
    //   path: "/integrations",
    //   icon: "Puzzle",
    //   badge: null,
    // },
  ];

  const handleNavigation = (path) => {
    navigate(path);
    if (onClose) {
      onClose();
    } 
  };

  const handleUpgradeClick = () => {
    navigate("/billing");
    if (onClose) {
      onClose();
    }
  };

  const handleUpgradeClose = () => {
    setIsUpgradeCardVisible(false);
  };

  return (
    <>
      {/* Mobile Backdrop */}
      {isOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-40 lg:hidden"
          onClick={onClose}
        />
      )}
      {/* Sidebar */}
      <aside
        id="app-sidebar"
        className={`
          fixed top-0 left-0 h-full w-64 ${collapsed ? "lg:w-16" : "lg:w-64"} border-r border-border z-50 lg:z-30
          ${/* Cream BASE. The dashboard's gradient goes on top of it, in the
               layer below — as a background it has to be a wash rather than
               a paint, or the dark nav labels stop being readable. */ ""}
          bg-[#FFFDF8] dark:bg-sidebar
          ${/* isolate + overflow-hidden so the decorative bursts below can
               bleed past the panel edges without escaping it, and so their
               -z-10 sits above the panel background but under the nav. */ ""}
          isolate overflow-hidden
          transform transition-all duration-300 ease-out
          ${isOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"}
        `} >
        {/* The collapse chevron that used to straddle this edge is GONE. It
            is now the hamburger in the header — one control, and one that
            cannot shrink into the rail it collapses. Its 0.75rem overhang is
            why .header-brand in index.css reserved 6rem of padding; that
            reservation went with it. */}
        {/* BURST LAYER — purely decorative, painted behind the nav.
            Two soft radial glows, both orange-family and both in the LOWER
            half: amber at mid-right, deeper orange at the foot. A third sat
            top-left behind the logo and has been removed — the gradient now
            runs to white at the head, and a glow there fought it.

            At the edges and at low alpha on purpose: a glow across the middle
            would reproduce the muddiness of the original cream gradient.
            These give the panel depth where nothing is written.

            Scales with the collapsed rail for free, because every position is
            a percentage. Dimmed in dark mode, where the same alphas read far
            hotter against #121620. */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-10 dark:opacity-50"
        >
          {/* THE GRADIENT — white at the head, orange at the foot. Sits
              under the glows, which read as highlights on it rather than as
              blobs on a flat panel. */}
          <div
            className="absolute inset-0"
            style={{ backgroundImage: SIDEBAR_GRADIENT_BG }}
          />
          <div
            className="absolute -right-20 top-1/3 h-56 w-56 rounded-full blur-3xl"
            style={{
              background:
                "radial-gradient(circle, rgba(245,158,11,0.14), transparent 70%)",
            }}
          />
          <div
            className="absolute -bottom-24 -left-10 h-60 w-60 rounded-full blur-3xl"
            style={{
              background:
                "radial-gradient(circle, rgba(249,115,22,0.22), transparent 70%)",
            }}
          />
        </div>

        <div className="relative flex flex-col h-full">
          {/* Header */}
          <div
            className={`flex items-center justify-between p-6 border-b border-border ${
              collapsed ? "lg:px-3" : ""
            }`}
          >
            {/* Brand stacks in two rows: mark + "CRM" together on top, the
                byline centred beneath. Keeping the byline on the same line as
                "CRM" forced the pill to wrap inside the 16rem rail, which
                deformed it. */}
            <div className="flex min-w-0 flex-1 flex-col items-center gap-2">
              <div className="flex items-center gap-3">
                {/* The real mark, rendered clean rather than boxed.
                    aajneeti-favicon.png is a cluster of small hexagons, so it
                    needs its full footprint to be legible: inside a tinted tile
                    at 24px it collapsed into unreadable specks and stopped
                    looking like the brand at all. No background, no inset —
                    the artwork carries its own colour.
                    Absolute src: a relative one resolves against the current
                    path and 404s on nested routes like
                    /help/:category/:article. */}
                <img
                  src="/assets/images/aajneeti-favicon.png"
                  alt="Aajneeti"
                  className="w-9 h-9 shrink-0 object-contain"
                />
                <span
                  className={`text-lg font-semibold flag-flow ${
                    collapsed ? "lg:hidden" : ""
                  }`}
                >
                  CRM
                </span>
              </div>

              <span
                className={`whitespace-nowrap rounded-full bg-accent px-2.5 py-0.5 text-[11px] font-medium text-accent-foreground ${
                  collapsed ? "lg:hidden" : ""
                }`}
              >
                By Aajneeti Connect ltd.
              </span>
            </div>

            {/* Close button for mobile */}
            <Button
              variant="ghost"
              size="icon"
              onClick={onClose}
              className="lg:hidden"
              aria-label="Close navigation menu"
            >
              <Icon name="X" size={20} />
            </Button>
          </div>

          {/* Navigation */}
          {/* Thin scrollbar, matching the lists elsewhere in the app. The
              default chrome one was a full-width grey trough running the
              height of the panel — a lot of furniture for the two rows that
              actually overflow. */}
          <nav className="flex-1 overflow-y-auto py-4 [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-slate-300/70 [&::-webkit-scrollbar-track]:bg-transparent">
            <div className="px-3 space-y-1">
              {navigationItems
                ?.filter((item) => {
                  // `adminOnly` — visible to admin / owner / manager.
                  // `isSupAdmin` — visible ONLY to type=admin (stricter
                  //   than adminOnly; owner / manager are hidden too).
                  // Both flags can coexist on an item; the strictest one
                  //   wins.
                  if (item.adminOnly && !isAdmin) return false;
                  if (item.isSupAdmin && !isSupAdmin()) return false;
                  // `canSee` — an arbitrary predicate from utils/permission,
                  // shared with the matching route guard.
                  if (typeof item.canSee === "function" && !item.canSee()) {
                    return false;
                  }
                  // `hideWhenMasked` — hidden from restricted accounts.
                  if (item.hideWhenMasked && isMaskedUser()) return false;
                  // Role page allow-list (TeleCaller) — same check as the route guard.
                  if (!canOpenPage(item.path)) return false;
                  return true;
                })
                .map((item, i, visible) => {
                const isActive = location?.pathname === item?.path;
                const iconStyle =
                  NAV_ICON_STYLES[item?.path] || DEFAULT_NAV_ICON_STYLE;

                // Heading whenever the group changes. Derived from the
                // FILTERED list, so a section whose only rows are hidden by
                // permission never leaves a heading stranded above nothing.
                const section = NAV_SECTIONS[item?.path];
                const showSection =
                  section && section !== NAV_SECTIONS[visible[i - 1]?.path];

                return (
                  <React.Fragment key={item?.path}>
                  {showSection && (
                    <>
                      {/* A hairline above every group but the first, so the
                          three lists are separated whether or not the words
                          are on screen. */}
                      <div
                        className="mx-3 mt-3 border-t border-slate-900/[0.06] first:hidden"
                        aria-hidden="true"
                      />
                      {/* The word itself needs width, so the collapsed rail
                          drops it and keeps only the rule above. The mobile
                          drawer is never a rail, hence lg: and not a bare
                          hidden. */}
                      <p
                        className={`px-3 pb-1 pt-2 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400 ${
                          collapsed ? "lg:hidden" : ""
                        }`}
                      >
                        {section}
                      </p>
                    </>
                  )}
                  <button
                    onClick={() => handleNavigation(item?.path)}
                    title={item?.label}
                    className={`
                      group relative w-full flex items-center gap-2
                      rounded-xl py-2.5 text-sm font-medium
                      transition-all duration-200 ease-out
                      ${/* justify-between was unconditional, so with the label
                           hidden the lone icon was pushed to the START of a
                           full-width row rather than centred — and the
                           lg:justify-center override only applied above lg.
                           Collapsed now owns its own justification and
                           padding outright. */ ""}
                      ${/* No horizontal padding when collapsed. The rail is
                           lg:w-16 (64px) and the nav container already spends
                           24px of that on its own px-3, leaving 40px. A px-2
                           here took 16px more, so the 32px icon tile had only
                           24px to sit in — and being shrink-0 it couldn't
                           compress, so it overflowed to one side instead of
                           centring. With px-0 the tile gets the full 40px and
                           lands dead centre with 4px either side. */ ""}
                      ${/* SCOPED TO lg. Collapse is a DESKTOP-only idea — the
                           rail is lg:w-16 and the mobile drawer is always the
                           full w-64 — but these two classes carried no
                           breakpoint, so a session collapsed on desktop
                           centred every row of the MOBILE drawer too: full
                           width, labels showing, icons and text floating in
                           the middle. The base classes now always describe
                           the full-width sidebar, and lg: overrides them only
                           where the rail actually exists. */ ""}
                      ${collapsed
                        ? "justify-between px-3 lg:justify-center lg:px-0"
                        : "justify-between px-3"}
                      ${isActive
                        ? "linearbg-1 text-white shadow-[0_6px_18px_-8px_rgba(172,35,52,0.75)]"
                        : `text-slate-600 hover:text-slate-900 ${iconStyle.row} ${
                            /* The hover nudge reads as motion in the full
                               sidebar, but in the narrow rail it just knocks a
                               centred icon off centre. Same breakpoint bug as
                               the justification above: dropping it outright
                               also removed it from the mobile drawer, which
                               is never a rail. Keep it, cancel it at lg. */
                            collapsed
                              ? "motion-safe:hover:translate-x-0.5 lg:hover:translate-x-0"
                              : "motion-safe:hover:translate-x-0.5"
                          }`
                      }
                    `}
                    aria-current={isActive ? "page" : undefined}
                  >
                    {/* Accent bar — wipes in from the left on hover. Gives the
                        row a direction of travel instead of just a colour
                        change, and costs nothing when idle because it is
                        scaled to zero rather than unmounted. Suppressed on the
                        active row, which already carries the gradient. */}
                    {!isActive && (
                      <span
                        className={`pointer-events-none absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 origin-center scale-y-0 rounded-r-full transition-transform duration-200 ease-out group-hover:scale-y-100 ${iconStyle.bar}`}
                      />
                    )}

                    <div className="flex items-center gap-3 min-w-0">
                      {/* Icon tile. Giving the glyph its own surface makes the
                          list read as designed rows rather than floating
                          icons, and gives the hover somewhere to land. The
                          tile is slightly translucent so the orange gradient
                          behind the panel shows through rather than being
                          blocked out by thirteen opaque white squares. */}
                      <span
                        className={`
                          grid h-8 w-8 shrink-0 place-items-center rounded-lg
                          transition-colors duration-200
                          ${isActive
                            ? "bg-white/15"
                            : `bg-card/70 ring-1 ring-slate-900/[0.04] shadow-[0_1px_2px_rgba(16,24,40,0.07)] backdrop-blur-sm ${iconStyle.tile} group-hover:shadow-[0_2px_6px_rgba(16,24,40,0.10)]`
                          }
                        `}
                      >
                        <Icon
                          name={item?.icon}
                          size={18}
                          className={`
                            transition-transform duration-200 motion-safe:group-hover:scale-110
                            ${isActive ? "text-white" : iconStyle.icon}
                          `}
                        />
                      </span>
                      <span
                        className={
                          /* The label's OWN layout classes always apply — the
                             mobile drawer shows labels whatever the desktop
                             rail is doing. Collapsing only adds lg:hidden on
                             top. Previously `collapsed` replaced them, so a
                             collapsed session lost truncation and line
                             tightening in the mobile drawer, where every
                             label is still on screen. */
                          (item?.labelLines
                            ? "min-w-0 leading-tight"
                            : "truncate") + (collapsed ? " lg:hidden" : "")
                        }
                      >
                        {item?.labelLines
                          ? item.labelLines.map((line) => (
                              <span key={line} className="block truncate">
                                {line}
                              </span>
                            ))
                          : item?.label}
                      </span>
                    </div>
                    {item?.badge > 0 && (
                      <span
                        className={`
                          px-2 py-0.5 text-xs font-semibold rounded-full tabular-nums
                          ${collapsed ? "lg:hidden" : ""}
                          ${isActive
                            ? "bg-white/20 text-white"
                            : "bg-primary/10 text-primary"
                          }
                        `}
                      >
                        {item?.badge}
                      </span>
                    )}
                  </button>
                  </React.Fragment>
                );
              })}
            </div>
          </nav>

          {/* Footer */}
          <div
            className={`relative ${
              collapsed ? "lg:hidden" : ""
            }`}
          >
            {/* Seasonal footer panel.
                The curve, the gold trim and the three diyas come from the
                supplied artwork, keyed to transparency by
                scripts/clean-festive-assets.py so it sits on the sidebar's
                own gradient instead of carrying a cream block with it.
                #8D022E is sampled from the artwork's bottom row, so the
                block below continues it with no seam. */}
            {FESTIVE_SIDEBAR ? (
              <div className="relative mt-6">
                <img
                  src="/festive/sidebar-cap.png"
                  alt=""
                  aria-hidden="true"
                  className="block w-full select-none"
                />

                {/* The credit stays LIVE TEXT rather than being baked into
                    the artwork: the year has to keep up, and a screen reader
                    has to be able to read it. */}
                <div className="-mt-px bg-[#8D022E] px-4 pb-4 pt-1 text-center text-[11px] leading-relaxed text-[#F7D9C4]">
                  Developed by Aajneeti connect ltd.
                  <br />© {new Date().getFullYear()} All rights reserved.
                </div>
              </div>
            ) : (
              <div className="border-t border-border px-4 py-4 text-xs text-muted-foreground text-center">
                Developed by Aajneeti connect ltd.
                <br />© 2026 All rights reserved.
              </div>
            )}
          </div>
        </div>
      </aside>
    </>
  );
};

export default Sidebar;
