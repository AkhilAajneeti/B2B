import React, { memo, useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useNavigate } from "react-router-dom";
import Icon from "../../../components/AppIcon";
import { useUrgentLeads } from "../../../hooks/useUrgentLeads";
import { isMaskedUser, canOpenPage } from "utils/permission";

// Format a Date as `HH:MM` in the user's locale (24h with leading zeros).
const formatClock = (date) =>
  date
    ? date.toLocaleTimeString("en-IN", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      })
    : "";

// Per-status colour palette. Tailwind needs full class strings at build time,
// so we list them literally. Unknown statuses fall through to NEUTRAL.
const STATUS_STYLES = {
  Interested:           { bg: "bg-emerald-50", text: "text-emerald-700 dark:text-emerald-300" },
  "Follow up":          { bg: "bg-blue-50",    text: "text-blue-700 dark:text-blue-300"    },
  "Call Not Picked":    { bg: "bg-amber-50",   text: "text-amber-700 dark:text-amber-300"   },
  "Call Later":         { bg: "bg-indigo-50",  text: "text-indigo-700 dark:text-indigo-300"  },
  "Call Not Connecting":{ bg: "bg-orange-50",  text: "text-orange-700 dark:text-orange-300"  },
  "Site Visit Scheduled": { bg: "bg-cyan-50",  text: "text-cyan-700 dark:text-cyan-300"    },
  "Site Visit Done":    { bg: "bg-teal-50",    text: "text-teal-700 dark:text-teal-300"    },
  New:                  { bg: "bg-slate-100",  text: "text-slate-700"   },
  Purchased:            { bg: "bg-green-50",   text: "text-green-700 dark:text-green-300"   },
  "Not Interested":     { bg: "bg-rose-50",    text: "text-rose-700 dark:text-rose-300"    },
  "Fake Lead":          { bg: "bg-pink-50",    text: "text-pink-700 dark:text-pink-300"    },
  "Invalid Number":     { bg: "bg-gray-100",   text: "text-gray-700"    },
  "Irrelevant Lead":    { bg: "bg-stone-100",  text: "text-stone-700"   },
  "Low Budget":         { bg: "bg-yellow-50",  text: "text-yellow-700 dark:text-yellow-300"  },
  "Low Interest":       { bg: "bg-lime-50",    text: "text-lime-700 dark:text-lime-300"    },
  "Other Location":     { bg: "bg-sky-50",     text: "text-sky-700 dark:text-sky-300"     },
  "Switch Off":         { bg: "bg-neutral-100", text: "text-neutral-700" },
};
const NEUTRAL_PILL = { bg: "bg-muted/50", text: "text-muted-foreground" };
const getStatusStyle = (status) => STATUS_STYLES[status] || NEUTRAL_PILL;

// Returns hours until the due time (negative = overdue). Null for bad input.
const hoursUntil = (value) => {
  if (!value) return null;
  const d = new Date(
    typeof value === "string" && value.length > 10
      ? `${value.replace(" ", "T")}Z`
      : value,
  );
  if (Number.isNaN(d.getTime())) return null;
  return (d.getTime() - Date.now()) / 36e5;
};

// Maps overdue age -> left-edge stripe class. Today gets warm orange; overdue
// climbs from soft red to deep red as days late grow, so an aging lead pops
// even inside a wall of overdue rows.
const stripeForRow = (variant, value) => {
  if (variant !== "overdue") return "bg-orange-400";
  const h = hoursUntil(value);
  if (h === null) return "bg-red-400";
  const daysLate = -h / 24;
  if (daysLate < 1) return "bg-red-300";
  if (daysLate < 3) return "bg-red-400";
  if (daysLate < 7) return "bg-red-500";
  if (daysLate < 14) return "bg-red-600";
  return "bg-red-700";
};

// Same age scale, but for the right-rail urgency text colour.
const urgencyTextForRow = (variant, value) => {
  if (variant !== "overdue") return "text-orange-600 dark:text-orange-300";
  const h = hoursUntil(value);
  if (h === null) return "text-red-600 dark:text-red-300";
  const daysLate = -h / 24;
  if (daysLate < 1) return "text-red-500 dark:text-red-400";
  if (daysLate < 7) return "text-red-600 dark:text-red-300";
  return "text-red-700 dark:text-red-300";
};

// Human-friendly "in 2h", "3d late", "due now". Falls back to date+time.
const relativeUrgency = (variant, value) => {
  const h = hoursUntil(value);
  if (h === null) return variant === "overdue" ? "Overdue" : "Today";
  if (variant === "overdue") {
    const late = -h;
    if (late < 1) return `${Math.max(1, Math.round(late * 60))} min late`;
    if (late < 24) return `${Math.round(late)}h late`;
    return `${Math.round(late / 24)}d late`;
  }
  if (h < 0) return "Due now";
  if (h < 1) return `In ${Math.max(1, Math.round(h * 60))} min`;
  if (h < 24) return `In ${Math.round(h)}h`;
  return "Today";
};

// Parse an ESPO-style datetime (either ISO or "YYYY-MM-DD HH:mm:ss") and
// format as e.g. "16 May, 02:30 PM". Returns "" for falsy / invalid input.
const formatDueDateTime = (value) => {
  if (!value) return "";
  const d = new Date(
    typeof value === "string" && value.length > 10
      ? `${value.replace(" ", "T")}Z`
      : value,
  );
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
};

// Tiny WebAudio chime — two soft sine notes. No external assets, no autoplay
// issues after a fresh login (the login click counts as user interaction).
const playChime = () => {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    [880, 1175].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.type = "sine";
      osc.frequency.value = freq;
      const start = now + i * 0.12;
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(0.15, start + 0.04);
      gain.gain.linearRampToValueAtTime(0, start + 0.35);
      osc.start(start);
      osc.stop(start + 0.4);
    });
  } catch {
    // Autoplay blocked / context unavailable — silent fallback, the alert
    // still renders.
  }
};

const NotificationRow = ({ deal, variant, onClick, hideDueTime = false }) => {
  const masked = isMaskedUser();
  const fullTitle = deal.title || "Untitled Lead";

  const phone =
    deal.raw?.phoneNumber ||
    deal.raw?.phoneNumberMobile ||
    deal.raw?.cAlternateNumber ||
    "";
  const projectName = deal.project || deal.company || "";
  const dueDateTime = formatDueDateTime(deal.nextContactDate);

  const statusStyle = getStatusStyle(deal.status);
  const stripeClass = stripeForRow(variant, deal.nextContactDate);
  const urgencyClass = urgencyTextForRow(variant, deal.nextContactDate);
  const urgencyLabel = relativeUrgency(variant, deal.nextContactDate);

  const initials =
    fullTitle
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0] || "")
      .join("")
      .toUpperCase() || "?";

  const waNumber = (phone || "").replace(/\D/g, "");

  // `div role="button"` instead of a real <button> so we can legally nest
  // the <a href="tel:…"> / wa.me actions inside it.
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onClick?.();
        }
      }}
      // The colour lives in a single left stripe (severity); the rest of the
      // row stays neutral so 24 overdue rows read as 24 distinct rows instead
      // of a wall of red.
      /* Hover echoes the Activity Funnel's stage tiles: a 1px lift and a
         warm glow rather than a grey drop shadow, so the two blocks feel
         like one system. The glow is brand-tinted, which also makes the
         hovered row obviously the active one in a list of ten. */
      className="group relative flex w-full cursor-pointer items-center gap-3 overflow-hidden rounded-xl border border-border bg-card py-2.5 pl-4 pr-2.5 text-left transition-all duration-200 ease-premium hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-[0_14px_30px_-16px_rgba(172,35,52,0.55)] motion-reduce:transition-none motion-reduce:hover:translate-y-0"
      title={fullTitle}
    >
      <span
        aria-hidden
        className={`absolute bottom-0 left-0 top-0 w-1 ${stripeClass}`}
      />

      {/* Initials, so a list of ten rows is scannable by shape before it is
          read. Hidden on the narrowest phones, where the width is better
          spent on the name. */}
      {/* Tinted to match the row's severity stripe rather than flat grey, so
          a scan down the avatars alone reads the urgency gradient. */}
      <span
        className={`hidden h-9 w-9 shrink-0 place-items-center rounded-full text-[11px] font-bold ring-1 ring-inset sm:grid ${
          variant === "overdue"
            ? "bg-red-50 text-red-700 ring-red-100 dark:text-red-300"
            : "bg-orange-50 text-orange-700 ring-orange-100 dark:text-orange-300"
        }`}
      >
        {initials}
      </span>

      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="break-words text-sm font-semibold leading-snug text-foreground line-clamp-2 sm:line-clamp-none sm:truncate">
          {fullTitle}
        </div>

        {/* Status pill, project, and the due time — one line on desktop. */}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
          {deal.status && (
            <span
              className={`rounded px-1.5 py-px text-[10px] font-semibold uppercase tracking-wider ${statusStyle.bg} ${statusStyle.text}`}
            >
              {deal.status}
            </span>
          )}
          {projectName && <span className="truncate">{projectName}</span>}
          {/* Hidden when every visible row shares this time — the header
              states it once instead. The `title` on the urgency chip still
              carries the exact value for anyone who wants it. */}
          {dueDateTime && !hideDueTime && (
            <span className="inline-flex items-center gap-1">
              <Icon name="CalendarClock" size={10} />
              {dueDateTime}
            </span>
          )}
        </div>
      </div>

      {/* Actions. Call and WhatsApp are the two things anyone does with an
          overdue follow-up, and they were previously phone-only — on desktop
          the row could only be opened, so reaching the lead meant opening the
          drawer first. stopPropagation on both, or the row navigates away
          underneath the tap. */}
      <div className="flex shrink-0 items-center gap-1.5 self-center">
        <span
          className={`hidden whitespace-nowrap text-[11px] font-semibold sm:inline-block ${urgencyClass}`}
          title={dueDateTime}
        >
          {urgencyLabel}
        </span>

        {phone && (
          masked ? (
            // Restricted users keep tap-to-call but get no href, aria-label or
            // title carrying the number — all three are readable without ever
            // placing the call.
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                window.location.href = `tel:${phone}`;
              }}
              aria-label="Call lead"
              title="Call lead"
              className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-sky-50 text-sky-600 dark:text-sky-300 transition-all hover:scale-105 hover:bg-sky-100 active:scale-95"
            >
              <Icon name="Phone" size={14} />
            </button>
          ) : (
            <a
              href={`tel:${phone}`}
              onClick={(e) => e.stopPropagation()}
              aria-label={`Call ${phone}`}
              title={`Call ${phone}`}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-sky-50 text-sky-600 dark:text-sky-300 transition-all hover:scale-105 hover:bg-sky-100 active:scale-95"
            >
              <Icon name="Phone" size={14} />
            </a>
          )
        )}

        {/* No WhatsApp for a restricted user: wa.me puts the number in the
            URL, which is exactly what masking exists to prevent. */}
        {waNumber && !masked && (
          <a
            href={`https://wa.me/${waNumber}`}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            aria-label="Open WhatsApp chat"
            title="WhatsApp"
            className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-emerald-50 text-emerald-600 dark:text-emerald-300 transition-all hover:scale-105 hover:bg-emerald-100 active:scale-95"
          >
            <Icon name="MessageCircle" size={14} />
          </a>
        )}

        <Icon
          name="ChevronRight"
          size={14}
          className="text-muted-foreground transition-transform group-hover:translate-x-0.5"
        />
      </div>
    </div>
  );
};

/**
 * DashboardSummaryAlert — first-visit alert for the Dashboard.
 *
 * Pulls overdue + due-today leads from the shared pipeline data hook (no extra
 * network call if the user has already visited the Pipeline page this session).
 * Lists each urgent lead as a clickable row that navigates to /leads with the
 * lead id in router state — the deals page reads `location.state.leadId`,
 * fetches by id, and opens the drawer automatically.
 *
 * Freshness is left to React Query rather than forced on every mount.
 *
 * This widget reads the whole pipeline dataset, which the service fetches by
 * fanning out one request per 200 leads — around 65 parallel requests on a
 * busy month. Forcing a refetch on mount re-fired all of them on every single
 * visit to the dashboard, even one seconds after the last.
 *
 * Dropping the force costs very little: `refetchOnMount` defaults to true, so
 * React Query still refetches whenever the data is older than
 * PIPELINE_STALE_TIME (2 minutes). The only behaviour that changes is a mount
 * INSIDE that two-minute window, which now paints instantly from cache instead
 * of re-running the fan-out. Plays a
 * soft chime once per visit when there's urgent work, dismissible via the X
 * (only for the current view — navigating away and back shows it again).
 */
const DashboardSummaryAlert = () => {
  const navigate = useNavigate();

  // Restricted accounts: used below to withhold the "View pipeline" buttons,
  // since /pipeline is closed to them in Routes.jsx. NotificationRow computes
  // its own copy of this — they are separate components and neither is nested
  // inside the other, so the value does not carry across.
  const masked = isMaskedUser();

  // Local dismiss + chime-played state — reset on every mount, so each
  // dashboard visit starts fresh (alert visible, chime ready to play once).
  const [dismissed, setDismissed] = useState(false);
  const [lastRefreshedAt, setLastRefreshedAt] = useState(null);
  const playedRef = useRef(false);

  // Shared with the Header notification dropdown — both surfaces stay synced
  // because they read from the same pipeline dataset via React Query cache.
  const { refetch, isFetching, dataUpdatedAt, ...urgent } = useUrgentLeads();

  // Track when the data was actually fetched rather than when this mounted.
  // React Query refreshes it on mount once it's older than staleTime, so this
  // follows the real fetch instead of claiming a refresh that didn't happen.
  useEffect(() => {
    if (dataUpdatedAt) setLastRefreshedAt(new Date(dataUpdatedAt));
  }, [dataUpdatedAt]);

  // Chime plays once per visit when urgent data actually lands. The ref
  // guards against re-firing if the urgent count changes during the visit.
  useEffect(() => {
    if (dismissed || urgent.total === 0 || playedRef.current) return;
    playChime();
    playedRef.current = true;
  }, [dismissed, urgent.total]);

  const handleDismiss = () => setDismissed(true);

  // Restricted accounts get no follow-up summary. This card is built entirely
  // from next-contact dates — the due-today and overdue lists — and it plays a
  // chime when they land. Next Contact is hidden from these accounts in the
  // table and the filters, so announcing it here, with a sound, would be the
  // same information arriving through a louder door.
  //
  // Placed after the hooks above, not before them: an early return ahead of
  // useUrgentLeads / useEffect would change the hook order between renders and
  // React would throw.
  if (masked || dismissed || urgent.total === 0) return null;

  const openLead = (leadId) => {
    if (!leadId) return;
    navigate("/leads", { state: { leadId } });
  };

  // Render at most 10 rows (today's first, then overdue). The counts above
  // intentionally keep using the full `.length`, so they show the real totals.
  const LIST_LIMIT = 10;
  const dueTodayShown = urgent.dueToday.slice(0, LIST_LIMIT);
  const overdueShown = urgent.overdue.slice(
    0,
    Math.max(0, LIST_LIMIT - dueTodayShown.length),
  );

  // When every visible row falls due at the SAME time — which is the normal
  // case, because follow-ups get set on the hour — printing "02 Dec, 05:00 pm"
  // on all ten rows is ten copies of one fact. Say it once, in the header, and
  // let the rows carry only what differs between them.
  const shownDeals = [...dueTodayShown, ...overdueShown];
  const distinctDueTimes = new Set(
    shownDeals.map((d) => formatDueDateTime(d.nextContactDate)).filter(Boolean),
  );
  const sharedDueTime =
    distinctDueTimes.size === 1 ? [...distinctDueTimes][0] : null;

  // The counts above are the real totals; the list is capped at LIST_LIMIT.
  // Without this the header said "28 follow-ups" over four rows and left the
  // gap unexplained.
  const totalUrgent = urgent.dueToday.length + urgent.overdue.length;
  const isTruncated = shownDeals.length < totalUrgent;

  // Both buckets present → the per-bucket counts tell the reader something
  // the hero total cannot. Only one → they would restate it.
  const hasSplit = urgent.dueToday.length > 0 && urgent.overdue.length > 0;

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0, y: -8 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -8 }}
        /* A PLAIN CARD, like everything else on this dashboard.
           It used to be washed in `primary/10` — the brand red — which made a
           routine list of today's follow-ups read as an error bar across the
           top of the page, every day. Red now appears only where it carries
           meaning: the per-row severity stripe and the urgency text. The tint
           was also a second surface underneath the white rows, the only place
           on the dashboard with two stacked backgrounds. */
        className="relative rounded-xl border border-border bg-card p-2.5 shadow-[0_1px_2px_rgba(16,24,40,.04),0_2px_8px_rgba(16,24,40,.05)] sm:p-4"
      >
        {/* Mobile reserves space only for the X (8 = 2rem). Desktop also makes
            room for the absolute-positioned View pipeline pill (36 = 9rem). */}
        <div className="flex items-start gap-2 sm:gap-3 pr-9 sm:pr-36">
          {/* HERO COUNT.
              The focal point of the panel, and deliberately the only
              saturated thing in it: a burst-gradient tile in the same
              language as the Activity Funnel's stage tiles directly below —
              two-stop 135° gradient, radial glow behind it, white glyph.
              Putting the colour HERE rather than on the card means the panel
              reads as "one important number" instead of as a warning bar, and
              the rows stay legible against a white surface.
              The number, not the bell, is the thing worth looking at. */}
          <div className="relative h-14 w-14 shrink-0 sm:h-[4.5rem] sm:w-[4.5rem]">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -inset-3 rounded-full opacity-70 blur-2xl"
              style={{
                background:
                  "radial-gradient(circle, rgba(249,115,22,0.45), transparent 70%)",
              }}
            />
            <div
              className="relative grid h-full w-full place-items-center rounded-2xl text-white shadow-[0_10px_24px_-10px_rgba(172,35,52,0.75)]"
              style={{
                backgroundImage:
                  "linear-gradient(135deg, #F59E0B 0%, #EF4444 45%, #AC2334 100%)",
              }}
            >
              <span className="text-xl font-extrabold leading-none tabular-nums tracking-tight sm:text-[1.75rem]">
                {totalUrgent}
              </span>
              <span className="mt-0.5 text-[8px] font-bold uppercase tracking-[0.12em] opacity-90 sm:text-[9px]">
                Today
              </span>
            </div>
            {/* The bell survives as a small badge — it still says "this is a
                reminder" without taking the lead role. */}
            <span className="absolute -right-1 -top-1 grid h-5 w-5 place-items-center rounded-full bg-card shadow-sm ring-1 ring-black/5">
              <Icon name="BellRing" size={11} className="text-primary" />
            </span>
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-semibold text-foreground">
                Here's what needs you today
              </h3>
              {/* Freshness indicator: shows the time of the last successful
                  fetch, or a "Refreshing…" pill while a refetch is in flight. */}
              {isFetching ? (
                <span className="inline-flex items-center gap-1 text-[10px] font-medium text-primary bg-primary/10 px-2 py-0.5 rounded-full">
                  <Icon name="Loader2" size={10} className="animate-spin" />
                  Refreshing…
                </span>
              ) : lastRefreshedAt ? (
                <span className="inline-flex items-center gap-1 text-[10px] font-medium text-muted-foreground bg-muted/40 px-2 py-0.5 rounded-full">
                  <Icon name="Clock" size={10} />
                  Updated {formatClock(lastRefreshedAt)}
                </span>
              ) : null}
            </div>
            {/* The hero tile already states the total, so the split is only
                worth printing when there IS a split. With one category it
                would just say 28 twice. */}
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 mt-1 mb-3">
              {hasSplit && urgent.dueToday.length > 0 && (
                <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
                  <Icon
                    name="CalendarClock"
                    size={14}
                    className="text-orange-600 dark:text-orange-300"
                  />
                  <span className="font-bold text-orange-600 dark:text-orange-300">
                    {urgent.dueToday.length}
                  </span>
                  {urgent.dueToday.length === 1
                    ? "follow-up today"
                    : "follow-ups today"}
                </span>
              )}
              {hasSplit && urgent.overdue.length > 0 && (
                <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
                  <Icon name="AlertCircle" size={14} className="text-red-600 dark:text-red-300" />
                  <span className="font-bold text-red-600 dark:text-red-300">
                    {urgent.overdue.length}
                  </span>
                  {urgent.overdue.length === 1
                    ? "overdue lead"
                    : "overdue leads"}
                </span>
              )}
              {/* With no split the hero carries the figure, so this names
                  what the figure counts — without repeating it. */}
              {!hasSplit && totalUrgent > 0 && (
                <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
                  <Icon
                    name={urgent.overdue.length > 0 ? "AlertCircle" : "CalendarClock"}
                    size={14}
                    className={
                      urgent.overdue.length > 0
                        ? "text-red-600 dark:text-red-300"
                        : "text-orange-600 dark:text-orange-300"
                    }
                  />
                  {urgent.overdue.length > 0
                    ? `overdue lead${totalUrgent === 1 ? "" : "s"}`
                    : `follow-up${totalUrgent === 1 ? "" : "s"} today`}
                </span>
              )}
              {/* Said once here rather than on every row below. */}
              {sharedDueTime && (
                <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
                  <Icon name="Clock" size={14} className="text-muted-foreground" />
                  all due {sharedDueTime}
                </span>
              )}
            </div>

            {/* Clickable lead list — today's follow-ups first (most immediately
                actionable), then overdue. Capped height so a busy day doesn't
                push the rest of the dashboard down. */}
            <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1 [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:bg-slate-300 [&::-webkit-scrollbar-thumb]:rounded-full">
              {dueTodayShown.map((deal) => (
                <NotificationRow
                  key={`t-${deal.id}`}
                  deal={deal}
                  variant="dueToday"
                  hideDueTime={Boolean(sharedDueTime)}
                  onClick={() => openLead(deal.id)}
                />
              ))}
              {overdueShown.map((deal) => (
                <NotificationRow
                  key={`o-${deal.id}`}
                  deal={deal}
                  variant="overdue"
                  hideDueTime={Boolean(sharedDueTime)}
                  onClick={() => openLead(deal.id)}
                />
              ))}
            </div>

            {/* The header counts the real totals, the list is capped at ten.
                Without this line the panel said "28 follow-ups" above four
                rows and left the reader to wonder where the rest went. */}
            {isTruncated && (
              <p className="mt-2 text-[11px] text-muted-foreground">
                Showing {shownDeals.length} of {totalUrgent}
              </p>
            )}

            {/* Mobile-only View pipeline button. On sm+ this lives in the
                top-right action cluster instead.
                Hidden for restricted accounts: /pipeline is closed to them in
                Routes.jsx, so leaving the button would send them to a guard
                that bounces them back to the dashboard — a dead end that reads
                as a broken button rather than as a withheld section. */}
            {!masked && canOpenPage("/pipeline") && (
            <button
              type="button"
              onClick={() => navigate("/pipeline")}
              className="sm:hidden mt-3 w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-lg bg-card border border-primary/30 text-primary text-xs font-semibold shadow-sm hover:bg-primary hover:text-white transition-colors"
              aria-label="Open pipeline"
            >
              <Icon name="Kanban" size={14} />
              <span>View overdue leads</span>
              <Icon name="ArrowRight" size={12} />
            </button>
            )}
          </div>
        </div>

        {/* Top-right actions — View pipeline pill (desktop only) + dismiss X.
            On mobile the pill moves to a full-width button below the list so
            the title and lead names get the full card width to themselves. */}
        <div className="absolute top-3 right-3 flex items-center gap-2">
          {/* Desktop View pipeline pill — hidden for restricted accounts for
              the same reason as the mobile button above. */}
          {!masked && canOpenPage("/pipeline") && (
          <button
            type="button"
            onClick={() => navigate("/pipeline")}
            /* Hover glow was indigo (99,102,241) — a stray colour that
               belongs to no part of this palette. Now the brand red. */
            className="hidden sm:inline-flex items-center gap-1.5 pl-2.5 pr-3 py-1.5 rounded-full bg-card border border-primary/30 text-primary text-xs font-semibold shadow-sm hover:bg-primary hover:text-white hover:border-primary hover:shadow-[0_6px_20px_-8px_rgba(172,35,52,0.45)] transition-all"
            aria-label="Open pipeline"
          >
            <Icon name="Kanban" size={14} />
            <span>View overdue leads</span>
            <Icon name="ArrowRight" size={12} className="ml-0.5" />
          </button>
          )}
          <button
            type="button"
            onClick={handleDismiss}
            className="w-7 h-7 inline-flex items-center justify-center rounded-full text-muted-foreground hover:text-foreground hover:bg-black/5 transition-colors"
            aria-label="Dismiss summary"
          >
            <Icon name="X" size={16} />
          </button>
        </div>
      </motion.div>
    </AnimatePresence>
  );
};

export default memo(DashboardSummaryAlert);
