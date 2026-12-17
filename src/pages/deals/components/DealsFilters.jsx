import React, { useEffect, useState } from "react";
import Icon from "../../../components/AppIcon";
import Button from "../../../components/ui/Button";
import Input from "../../../components/ui/Input";
import Select from "../../../components/ui/Select";
import { fetchUser } from "services/user.service";
import RoleGuard from "components/RoleGuard";
import { useTeams } from "hooks/useTeams";
import { useProjectOptions } from "hooks/useProjects";
import { todayLocal } from "../../../utils/dateFilter";
// canExportLeads gates the "Export Selected" bulk entry
// below. Kept imported on purpose, so restoring that entry is one uncomment.
import { isSupAdmin, isMaskedUser, canSeeStatusHistory, canExportLeads, isLeadVerifierOnly, canSendToVerification } from "utils/permission";

// Full status list — the default the Leads page uses (it passes no override, so
// its behaviour is unchanged). Other pages (e.g. Inactive Leads) pass a narrowed
// `statusOptions` so the dropdown only offers statuses relevant to that page.
const DEFAULT_STATUS_OPTIONS = [
  // "All" is a pseudo-option (not a real status) — picking it tells the Leads
  // page to drop its default junk-status exclusion and show every lead. Pages
  // that pass their own `statusOptions` (e.g. Inactive Leads) don't get it.
  { value: "All", label: "All Leads" },
  { value: "Broker", label: "Broker" },
  { value: "Duplicate", label: "Duplicate" },
  { value: "QDTD", label: "Qualify Due To Delay" },
  { value: "Call Later", label: "Call Later" },
  { value: "Call Not Connecting", label: "Call Not Connecting" },
  { value: "Call Not Picked", label: "Call Not Picked" },
  { value: "Dead", label: "Dead" },
  { value: "Fake Lead", label: "Fake Lead" },
  { value: "Follow up", label: "Follow up" },
  { value: "Interested", label: "Interested" },
  { value: "Invalid Number", label: "Invalid Number" },
  { value: "Irrelevant Lead", label: "Irrelevant Lead" },
  { value: "Low Budget", label: "Low Budget" },
  { value: "Low Interest", label: "Low Interest" },
  { value: "New", label: "New" },
  { value: "Not Interested", label: "Not Interested" },
  { value: "Other Location", label: "Other Location" },
  { value: "Purchased", label: "Purchased" },
  { value: "Site Visit Done", label: "Site Visit Done" },
  { value: "Site Visit Scheduled", label: "Site Visit Scheduled" },
  { value: "Invitation Sent", label: "Invitation Sent" },
  { value: "Event Attend", label: "Event Attend" },
  { value: "Future Prospect", label: "Future Prospect" },
  { value: "Switch Off", label: "Switch Off" },
];

// Options for the "Previously in status" filter.
//
// Deliberately built from DEFAULT_STATUS_OPTIONS rather than the `statusOptions`
// prop: a page may narrow which statuses a lead can currently BE (Inactive
// Leads offers only the 7 inactive ones), but a lead's HISTORY can contain any
// status at all — it's the active ones you most want to compare against, since
// "was Follow up, now Dead" is the whole point. Inheriting the narrowed list
// left Inactive Leads able to compare dead statuses against other dead ones.
//
// "All" is dropped: it's a pseudo-value meaning "drop the status filter", which
// has no meaning as a historical status.
const PREVIOUS_STATUS_OPTIONS = DEFAULT_STATUS_OPTIONS.filter(
  (o) => o.value !== "All",
);

// One-tap quick date filters. Each drives the SAME `dateType` value as the
// "Filter by date" dropdown, so the pill and the dropdown stay in sync; tapping
// the already-active pill clears it. Hue per window (matches the app's pill
// style): a coloured dot + soft tinted background, deepening when active.
const QUICK_DATE_PILLS = [
  {
    value: "today",
    label: "Today",
    dot: "bg-emerald-500",
    idle: "border-emerald-200 bg-emerald-50 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100",
    active: "border-emerald-400 bg-emerald-100 text-emerald-800 dark:text-emerald-300 ring-1 ring-emerald-300",
  },
  {
    value: "yesterday",
    label: "Yesterday",
    dot: "bg-amber-500",
    idle: "border-amber-200 bg-amber-50 text-amber-700 dark:text-amber-300 hover:bg-amber-100",
    active: "border-amber-400 bg-amber-100 text-amber-800 dark:text-amber-300 ring-1 ring-amber-300",
  },
  {
    value: "lastSevenDays",
    label: "Last 7 Days",
    dot: "bg-sky-500",
    idle: "border-sky-200 bg-sky-50 text-sky-700 dark:text-sky-300 hover:bg-sky-100",
    active: "border-sky-400 bg-sky-100 text-sky-800 dark:text-sky-300 ring-1 ring-sky-300",
  },
  {
    value: "currentMonth",
    label: "Current Month",
    dot: "bg-violet-500",
    idle: "border-violet-200 bg-violet-50 text-violet-700 dark:text-violet-300 hover:bg-violet-100",
    active: "border-violet-400 bg-violet-100 text-violet-800 dark:text-violet-300 ring-1 ring-violet-300",
  },
  {
    value: "lastMonth",
    label: "Last Month",
    dot: "bg-rose-500",
    idle: "border-rose-200 bg-rose-50 text-rose-700 dark:text-rose-300 hover:bg-rose-100",
    active: "border-rose-400 bg-rose-100 text-rose-800 dark:text-rose-300 ring-1 ring-rose-300",
  },
];

const DealsFilters = ({
  filters,
  onFiltersChange,
  onClearFilters,
  total,
  onBulkAction,
  selectedCount,
  // Optional — pages that don't pass it simply don't show the button.
  onClearSelection,
  toggleAnalytics,
  statusOptions = DEFAULT_STATUS_OPTIONS,
  // Verified Leads filters on the verifier's status; it says so here.
  statusLabel = "Status",
  // Pages that handle the "send-verification" bulk action opt in here.
  allowSendToVerification = false,
}) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const [showBulkActions, setShowBulkActions] = useState(false);
  const [assignUser, setAssignUser] = useState([]);

  // Restricted accounts: hides the Next Contact filter and its pill — when a
  // lead is due to be worked is an internal-team view of the pipeline.
  //
  // ASSIGN USER IS NO LONGER AMONG THEM. It was, on the reasoning that the
  // Assigned pill would print a rep's name back out; that reasoning lapsed
  // when the Assigned User column itself was made visible to these accounts.
  // Hiding the filter after that only meant they could see the owner and not
  // search by it.
  //
  // The stored filter values are cleared for these accounts in
  // pages/deals/index.jsx. Without that, a value persisted in sessionStorage
  // before this gate existed would keep narrowing the list with no visible
  // control to clear it — which looks like missing leads, not like a filter.
  const masked = isMaskedUser();

  // Delete action is destructive and irreversible — admin-only. The
  // `isSupAdmin()` check returns true only when user.type === "admin"
  // (owners/managers don't qualify). Builds the list conditionally so
  // non-admins never see the Delete button at all.
  const bulkActions = [
    // "Send to verification team" — the aajneeti account only, on pages that
    // handle it (Leads, Inactive Leads). Sets cLeadVerification = true.
    ...(allowSendToVerification && canSendToVerification()
      ? [{ value: "send-verification", label: "Send to Verification", icon: "BadgeCheck" }]
      : []),
    // TeleCaller edits nothing in bulk (only the verification card).
    ...(isLeadVerifierOnly()
      ? []
      : [{ value: "mass-update", label: "Mass Update", icon: "GitBranch" }]),
    // EXPORT SELECTED — restored 2026-11-25, by request.
    //
    // Identical to Export All apart from WHICH ids it sends: both POST to
    // /Export, the server builds the file, and the gateway applies the user's
    // own ACL to the contents. Export All sends the page; this sends the
    // selection.
    //
    // THE OTP IS NOT ASKED TWICE. Both paths go through exportLeadsByIds ->
    // ensureStepUp(), and elevation is a time window on the session
    // (utils/elevation, 5 minutes, sessionStorage) rather than a per-action
    // token. So Export All followed by Export Selected inside that window
    // verifies once; past it, whichever comes first asks again.
    //
    // This bar is SHARED by the Leads page and Inactive Leads, so this one
    // entry puts the action on both. The handlers are live and gated on both
    // sides (action === "export" in pages/deals/index.jsx and
    // pages/inactive-leads/index.jsx).
    //
    // The rule stays in canExportLeads() rather than being inlined here,
    // because the two handlers have to agree with it; see the note there.
    ...(canExportLeads()
      ? [{ value: "export", label: "Export Selected", icon: "Download" }]
      : []),
    ...(isSupAdmin()
      ? [{ value: "delete", label: "Delete Selected", icon: "Trash2", destructive: true }]
      : []),
  ];


  const sourceOptions = [
    { value: "Call", label: "Call" },
    { value: "Email", label: "Email" },
    { value: "Existing Customer", label: "Existing Customer" },
    { value: "Partner", label: "Partner" },
    { value: "Public Relations", label: "Public Relations" },

    { value: "Web Site", label: "Web Site" },
    { value: "Campaign", label: "Campaign" },
    { value: "Aajneeti", label: "Aajneeti" },
    { value: "Meta", label: "Meta" },
    { value: "Other", label: "Other" },
  ];
  const ACTIVITY_DATE_FILTERS = [
    { label: "Today", value: "today" },
    { label: "Yesterday", value: "yesterday" },
    { label: "Last 7 Days", value: "lastSevenDays" },
    { label: "Current Month", value: "currentMonth" },
    { label: "Last Month", value: "lastMonth" },
    // { label: "Next Month", value: "nextMonth" },
    { label: "Current Quarter", value: "currentQuarter" },
    { label: "Last Quarter", value: "lastQuarter" },


    // special — user-driven date pickers. Values stay the same so the
    // backend filter builder and showDateInputs logic don't change.
    { label: "Specific Day", value: "on" },
    { label: "Before a Date", value: "before" },
    { label: "After a Date", value: "after" },
    { label: "Date Range", value: "between" },
    { label: "Last X Days", value: "lastXDays" },
    { label: "Current Year", value: "currentYear" },
    { label: "Last Year", value: "lastYear" },
    { label: "Past", value: "past" },
    { label: "Future", value: "future" },
    // { label: "Ever", value: "ever" },
    // { label: "Is Empty", value: "isEmpty" },
    // { label: "After X Days", value: "afterXDays" },
  ];
  // showDateInputs is still used by the Lead Analytics button's col-span
  // logic below. The detailed X-days / DateInputs flags moved into
  // renderDateConditional; the only outer gate we still need is the
  // wrapping-grid one for Next Contact (so an empty grid doesn't render
  // when no extra inputs apply).
  //
  // Both filter keys are kept independent so a rep can have BOTH active at
  // once (e.g. "leads created this month AND next contact scheduled this
  // week"). Backend maps `nextContactType` to the `cNextContact` attribute.
  const showDateInputs = ["on", "before", "after", "between"].includes(filters?.dateType);
  // Wrapper-grid gate for the activity-date conditional inputs (so an empty
  // grid doesn't render when no extra inputs apply).
  const showDateConditional =
    showDateInputs || ["lastXDays", "afterXDays"].includes(filters?.dateType);
  // `!masked` as well as the type check: the Next Contact select is hidden for
  // restricted accounts, so its From / To / X-days inputs must never appear
  // either — otherwise a stale persisted type would render orphaned date boxes
  // with no filter above them to explain what they belong to.
  const showNextContactConditional =
    !masked &&
    (["on", "before", "after", "between"].includes(filters?.nextContactType) ||
      ["lastXDays", "afterXDays"].includes(filters?.nextContactType));
  const handleFilterChange = (key, value) => {
    let updated = {
      ...filters,
      [key]: value,
    };

    // 🔥 reset dependent fields when dateType changes
    if (key === "dateType") {
      updated.closeDateFrom = "";
      updated.closeDateTo = "";
      updated.xDays = "";
    }

    // Same reset logic for the Next Contact filter's dependents.
    if (key === "nextContactType") {
      updated.nextContactFrom = "";
      updated.nextContactTo = "";
      updated.nextContactXDays = "";
    }

    onFiltersChange(updated);
  };

  const renderDateConditional = ({
    type,
    fromKey,
    toKey,
    xDaysKey,
    maxToday,
  }) => {
    const showXDays = ["lastXDays", "afterXDays"].includes(type);
    const showRange = ["on", "before", "after", "between"].includes(type);
    if (!showXDays && !showRange) return null;

    const maxAttr = maxToday ? todayLocal() : undefined;

    return (
      <>
        {/* `lg:col-start-1` on both: a date input always begins a new grid row
            rather than tucking into whatever cell the filters above happen to
            leave free. "Date Range" already did this by accident — its
            col-span-2 couldn't fit in a single leftover cell, so it wrapped —
            while a single date (Before / After / Specific day) needs only one
            cell and so landed stranded at the right of the filter row. Forcing
            column 1 makes every date mode sit the same way, under a label,
            below the filter it belongs to. */}
        {showXDays && (
          <Input
            type="number"
            placeholder="Enter days"
            className="lg:col-start-1"
            value={filters?.[xDaysKey] || ""}
            onChange={(e) => handleFilterChange(xDaysKey, e.target.value)}
          />
        )}

        {showRange && (
          <div
            className={`flex gap-2 lg:col-start-1 ${type === "between" ? "lg:col-span-2" : ""}`}
          >
            <div className="flex-1 min-w-0">
              <Input
                type="date"
                label={
                  {
                    on: "Pick a date",
                    before: "Before this date",
                    after: "From this date",
                    between: "From",
                  }[type]
                }
                max={maxAttr}
                value={filters?.[fromKey] || ""}
                onChange={(e) =>
                  handleFilterChange(fromKey, e.target.value)
                }
              />
            </div>

            {type === "between" && (
              <div className="flex-1 min-w-0">
                <Input
                  type="date"
                  label="To"
                  max={maxAttr}
                  min={filters?.[fromKey] || undefined}
                  value={filters?.[toKey] || ""}
                  onChange={(e) =>
                    handleFilterChange(toKey, e.target.value)
                  }
                />
              </div>
            )}
          </div>
        )}
      </>
    );
  };

  useEffect(() => {
    fetchUser()
      .then((res) => setAssignUser(res.list || []))
      .catch((err) => console.error("User fetch failed", err));
  }, []);

  const handleBulkActionSelect = (action) => {
    onBulkAction(action);
    setShowBulkActions(false);
  };

  const activeFiltersCount = Object.values(filters)?.filter((value) => {
    if (value === "" || value === null || value === undefined) return false;
    // Multi-select fields (e.g. status) carry an array — empty array
    // means no filter applied, so don't count it as active.
    if (Array.isArray(value) && value.length === 0) return false;
    return true;
  })?.length;
  const assignUserOptions = assignUser.map((acc) => ({
    value: acc.id, // 👈 important (ID use karo)
    label: acc.name,
  }));

  // Project list for the Project dropdown — the canonical CProjects records,
  // fetched once and cached (see useProjectOptions for why this can't come from
  // the leads already on screen).
  const { options: projectOptions, isLoading: projectsLoading } =
    useProjectOptions();

  // Picking a project stores TWO things:
  //   - `cProject`: the label. Drives the pill, survives in sessionStorage, and
  //     is what a free-typed search falls back to.
  //   - `cProjectRef`: the CProjects record behind that label, which the
  //     service turns into an EXACT match across the project fields a lead can
  //     carry. That's what keeps "MigsunRohini" from returning
  //     "MigsunRohiniCentral" leads.
  // Free text typed into the box matches no option, so the ref is cleared and
  // the loose `contains` search applies instead.
  const handleProjectChange = (value) => {
    const match = projectOptions.find((option) => option.value === value);
    onFiltersChange({
      ...filters,
      cProject: value || "",
      cProjectRef: match?.project || null,
    });
  };

  // Teams list — cached via React Query, only fetched once until staleTime expires.
  const { data: teamsData } = useTeams();
  const teamOptions = (teamsData?.list || []).map((t) => ({
    value: t.id,
    label: t.name,
  }));

  // Build a flat list of "pills" — one per active filter — so the
  // header can show actual filter values + per-pill X to remove them,
  // instead of an opaque "3 filters active" count. Each pill has its
  // own `onRemove` closure so removing one doesn't touch the others.
  //
  // Status is a multi-select: emit ONE pill per selected value so the
  // rep can drop "Follow up" while keeping "Interested" applied.
  //
  // The two date filters (dateType for createdAt, nextContactType for
  // cNextContact) compose with multiple dependent fields (from/to/
  // xDays). Removing the date pill clears all of its dependents in
  // one onFiltersChange so the form doesn't end up with an orphaned
  // "From" date and no date type.
  const activePills = (() => {
    const pills = [];

    if (filters?.search) {
      pills.push({
        key: "search",
        label: "Search",
        value: filters.search,
        onRemove: () => handleFilterChange("search", ""),
      });
    }

    // Status — array → one pill per value
    if (Array.isArray(filters?.status) && filters.status.length > 0) {
      filters.status.forEach((s) => {
        pills.push({
          key: `status-${s}`,
          label: statusLabel,
          value: s,
          onRemove: () =>
            handleFilterChange(
              "status",
              filters.status.filter((x) => x !== s),
            ),
        });
      });
    } else if (typeof filters?.status === "string" && filters.status) {
      // Legacy string shape (saved tabState from before multi-select).
      pills.push({
        key: "status",
        label: statusLabel,
        value: filters.status,
        onRemove: () => handleFilterChange("status", []),
      });
    }

    // One pill per value, same as Status — so a rep can drop "Follow up"
    // while keeping "Interested" applied.
    if (
      Array.isArray(filters?.previousStatus) &&
      filters.previousStatus.length > 0
    ) {
      filters.previousStatus.forEach((prev) => {
        pills.push({
          key: `previousStatus-${prev}`,
          label: "Previously",
          value: prev,
          onRemove: () =>
            handleFilterChange(
              "previousStatus",
              filters.previousStatus.filter((x) => x !== prev),
            ),
        });
      });
    }

    if (filters?.cProject) {
      // Show the same short name the dropdown and the leads table use. Falls
      // back to the stored string for a free-typed search, which has no option.
      const projectMatch = projectOptions.find(
        (o) => o.value === filters.cProject,
      );
      pills.push({
        key: "cProject",
        label: "Project",
        value: projectMatch?.label || filters.cProject,
        // Clears the ref alongside the label, otherwise the backend would keep
        // matching on an orphaned project reference with no pill to show it.
        onRemove: () =>
          onFiltersChange({ ...filters, cProject: "", cProjectRef: null }),
      });
    }

    if (filters?.source && !masked) {
      const labelMatch = sourceOptions.find(
        (o) => o.value === filters.source,
      );
      pills.push({
        key: "source",
        label: "Source",
        value: labelMatch?.label || filters.source,
        onRemove: () => handleFilterChange("source", ""),
      });
    }

    // No `!masked` here any more: the filter is available to restricted
    // accounts, and a filter with no pill is a filter nobody can see is on.
    if (filters?.assignUser) {
      const userMatch = assignUserOptions.find(
        (o) => o.value === filters.assignUser,
      );
      pills.push({
        key: "assignUser",
        label: "Assigned",
        value: userMatch?.label || filters.assignUser,
        onRemove: () => handleFilterChange("assignUser", ""),
      });
    }

    if (filters?.team) {
      const teamMatch = teamOptions.find((o) => o.value === filters.team);
      pills.push({
        key: "team",
        // Label only — the filter key, the state field and the EspoCRM
        // attribute behind it are all still `team`. Renaming those would mean
        // a migration of every persisted filter in sessionStorage and a
        // matching change in the service layer, for no gain: this is a
        // vocabulary change, not a data change.
        label: "Client",
        value: teamMatch?.label || filters.team,
        onRemove: () => handleFilterChange("team", ""),
      });
    }

    // Helper — formats a date-filter group (dateType + from/to/xDays)
    // into a human-readable value string. Returns just the date-type
    // label when no dependent fields are set yet.
    const formatDateValue = (typeKey, fromKey, toKey, xDaysKey) => {
      const dateLabel =
        ACTIVITY_DATE_FILTERS.find((o) => o.value === filters[typeKey])
          ?.label || filters[typeKey];
      if (
        filters[xDaysKey] &&
        ["lastXDays", "afterXDays"].includes(filters[typeKey])
      ) {
        return `${dateLabel}: ${filters[xDaysKey]} days`;
      }
      if (
        filters[fromKey] &&
        filters[toKey] &&
        filters[typeKey] === "between"
      ) {
        return `${filters[fromKey]} → ${filters[toKey]}`;
      }
      if (filters[fromKey]) {
        return `${dateLabel}: ${filters[fromKey]}`;
      }
      return dateLabel;
    };

    if (filters?.dateType) {
      pills.push({
        key: "dateType",
        label: "Created",
        value: formatDateValue(
          "dateType",
          "closeDateFrom",
          "closeDateTo",
          "xDays",
        ),
        onRemove: () =>
          onFiltersChange({
            ...filters,
            dateType: "",
            closeDateFrom: "",
            closeDateTo: "",
            xDays: "",
          }),
      });
    }

    if (filters?.nextContactType && !masked) {
      pills.push({
        key: "nextContactType",
        label: "Next Contact",
        value: formatDateValue(
          "nextContactType",
          "nextContactFrom",
          "nextContactTo",
          "nextContactXDays",
        ),
        onRemove: () =>
          onFiltersChange({
            ...filters,
            nextContactType: "",
            nextContactFrom: "",
            nextContactTo: "",
            nextContactXDays: "",
          }),
      });
    }

    return pills;
  })();

  // No `overflow-hidden` on the wrapper — that was clipping the Select
  // dropdown panels. Header strip below gets its own `rounded-t-xl` so
  // the tinted gradient still hugs the outer card's rounded top corners.
  return (
    <div className="bg-card border border-border rounded-xl mb-6 shadow-sm">
      {/* Header strip — soft slate gradient + Target icon + count.
          Active filter pills wrap onto the second visual row inside
          the strip so even 10+ pills don't break the layout. */}
      <div className="px-5 py-3 bg-gradient-to-r from-slate-50/80 via-slate-50/30 to-transparent border-b border-border rounded-t-xl">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3">
          <div className="flex items-start gap-3 flex-wrap flex-1 min-w-0">
            <div className="flex items-center gap-2 shrink-0">
              <div className="w-7 h-7 rounded-lg bg-primary/10 flex items-center justify-center">
                <Icon name="Target" size={14} className="text-primary" />
              </div>
              <h2 className="text-base font-semibold text-foreground">
                Leads
                <span className="ml-1.5 text-sm font-medium text-muted-foreground tabular-nums">
                  ({total?.toLocaleString?.() ?? total})
                </span>
              </h2>
            </div>
            {/* Active filter pills — one per applied filter (or per
                array value for Status). Each pill has an X that removes
                that specific filter without touching the others. */}
            {activePills.length > 0 && (
              <div className="flex items-center gap-1.5 flex-wrap">
                {activePills.map((pill) => (
                  <span
                    key={pill.key}
                    className="inline-flex items-center gap-1.5 pl-2.5 pr-1 py-0.5 bg-primary/10 text-primary text-xs font-medium rounded-full border border-primary/20"
                  >
                    <span className="text-primary/60">{pill.label}:</span>
                    <span className="text-primary font-semibold">
                      {pill.value}
                    </span>
                    <button
                      type="button"
                      onClick={pill.onRemove}
                      className="ml-0.5 hover:bg-primary/20 rounded-full p-0.5 transition-colors"
                      aria-label={`Remove ${pill.label} filter`}
                    >
                      <Icon name="X" size={10} />
                    </button>
                  </span>
                ))}
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={onClearFilters}
                  className="text-xs h-7 px-2 text-muted-foreground hover:text-foreground"
                >
                  Clear all
                </Button>
              </div>
            )}
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={() => setIsExpanded(!isExpanded)}
            className="lg:hidden w-full shrink-0"
          >
            <Icon name="SlidersHorizontal" size={14} className="mr-1.5" />
            Filters
            <Icon
              name="ChevronDown"
              size={14}
              className={`ml-1 transition-transform ${isExpanded ? "rotate-180" : ""}`}
            />
          </Button>
        </div>
      </div>

      {/* Selection toolbar — slides in when checkboxes are selected.
          Soft pastel violet so it reads as "active mode" without neon
          saturation. Destructive actions get a rose treatment so reps
          don't fire delete by accident; Mass Update keeps the neutral
          white-on-violet pill. */}
      {/* No bar when no action is open to this user (e.g. TeleCaller):
          "Pick an action" over an empty row is a dead end. */}
      {selectedCount > 0 && bulkActions.length > 0 && (
        <div className="relative px-4 sm:px-5 py-3 bg-gradient-to-r from-violet-100/80 via-fuchsia-100/70 to-pink-100/80 border-b border-violet-200/60">
          <div className="relative flex flex-wrap items-center justify-between gap-3">
            {/* min-w-0 so this block can shrink: a flex child defaults to
                min-width:auto, which means the text refuses to wrap and sets
                a floor on the row's width. */}
            <div className="flex min-w-0 items-center gap-3">
              <div className="w-9 h-9 shrink-0 rounded-full bg-card/80 ring-1 ring-violet-200 flex items-center justify-center text-violet-600 dark:text-violet-300">
                <Icon name="CheckCircle2" size={18} />
              </div>
              <div>
                <p className="text-sm font-semibold leading-tight text-violet-900 dark:text-violet-300">
                  {selectedCount} lead{selectedCount !== 1 ? "s" : ""} selected
                </p>
                <p className="text-[11px] text-violet-700/70 dark:text-violet-300/70 leading-tight mt-0.5">
                  Pick an action to apply to all
                </p>
              </div>
            </div>
            {/* flex-wrap is the fix for the mobile overflow: without it the
                four buttons are one unbreakable row, wider than a phone, and
                the page scrolls sideways rather than the bar wrapping.
                Full width below sm so the wrapped rows align to the edges
                instead of hanging off the right. */}
            <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
              {bulkActions?.map((action) => (
                <Button
                  key={action.value}
                  size="sm"
                  onClick={() => handleBulkActionSelect(action.value)}
                  className={
                    action.destructive
                      ? "bg-rose-50 hover:bg-rose-100 text-rose-700 dark:text-rose-300 hover:text-rose-800 dark:hover:text-rose-300 border border-rose-300 shadow-sm"
                      : "bg-card/90 hover:bg-card text-violet-700 dark:text-violet-300 hover:text-violet-800 dark:hover:text-violet-300 border border-violet-300 shadow-sm"
                  }
                >
                  <Icon name={action.icon} size={14} className="mr-1.5" />
                  {action.label}
                </Button>
              ))}

              {/* Clear selection — deliberately last and visually quietest of
                  the three, so it doesn't compete with the actions. Ticking
                  across several pages is easy; un-ticking them one by one is
                  not, and a refresh no longer does it either. */}
              {onClearSelection && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={onClearSelection}
                  className="text-violet-700 dark:text-violet-300 hover:text-violet-900 dark:hover:text-violet-300 hover:bg-card/70"
                >
                  <Icon name="X" size={14} className="mr-1.5" />
                  Clear selection
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Quick date pills — one-tap shortcuts for the common windows. Kept
          outside the collapsible grid so they stay visible on mobile too. They
          set the same `dateType` as the "Filter by date" dropdown (in sync);
          tapping the active pill clears it. */}
      <div className="flex flex-wrap items-center gap-2.5 px-4 pt-4 pb-3 lg:pb-1">
        <span className="text-xs font-medium text-muted-foreground mr-0.5 w-full lg:w-auto">
          Quick:
        </span>
        {QUICK_DATE_PILLS.map((pill) => {
          const isActive = filters?.dateType === pill.value;
          return (
            <button
              key={pill.value}
              type="button"
              onClick={() =>
                handleFilterChange("dateType", isActive ? "" : pill.value)
              }
              aria-pressed={isActive}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-smooth ${
                isActive ? pill.active : pill.idle
              }`}
            >
              <span className={`w-2 h-2 rounded-full ${pill.dot}`} />
              {pill.label}
            </button>
          );
        })}
      </div>

      {/* Filters grid — same controls, tighter spacing in its own zone. */}
      <div
        className={`grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3 p-4 ${isExpanded ? "" : "hidden lg:grid"}`}
      >
        <Input
          type="search"
          placeholder="Search leads..."
          value={filters?.search || ""}
          onChange={(e) => handleFilterChange("search", e?.target?.value)}
          className="lg:col-span-2"
        />

        <Select
          // Displayed as "Client"; the underlying filter is still `team`.
          // See the matching note on the pill label above.
          placeholder="Client"
          options={teamOptions}
          value={filters?.team || ""}
          onChange={(value) => handleFilterChange("team", value)}
          searchable
          clearable
          // Allow long team names to wrap in the dropdown list, give the
          // panel a touch more breathing room, and surface the full name on
          // hover (the trigger stays clean via the existing truncate).
          wrapOptions
          dropdownClassName="min-w-[260px]"
        />

        <Select
          placeholder={statusLabel}
          options={statusOptions}
          // Multi-select — rep can pick more than one status (e.g.
          // Interested + Follow up) without losing the other one.
          // Normalize legacy string-shaped persisted value into an
          // array at render time so older saved tabState still works.
          multiple
          searchable
          clearable
          value={
            Array.isArray(filters?.status)
              ? filters.status
              : filters?.status
                ? [filters.status]
                : []
          }
          onChange={(value) => handleFilterChange("status", value || [])}
        />

        {/* Previously in status — filters on `cStatusObj`, the list of statuses
            the lead has passed through, so it answers "was it ever X" no matter
            what it is now. Combined with the Status box above this expresses
            any was-X-now-Y question: Status=Dead + Previously=Follow up finds
            leads that were nurtured and then written off.

            Admin or Owner, matching the status trail on each row of the leads
            table — both read the same canSeeStatusHistory() helper, so nobody
            can filter on a history they are not allowed to read.

            Always offers the FULL status list (see PREVIOUS_STATUS_OPTIONS),
            not the page's narrowed `statusOptions` — history can hold any
            status, whatever the page currently filters to. */}
        {canSeeStatusHistory() && (
          <Select
            placeholder="Previously in status"
            options={PREVIOUS_STATUS_OPTIONS}
            multiple
            searchable
            clearable
            value={
              Array.isArray(filters?.previousStatus)
                ? filters.previousStatus
                : []
            }
            onChange={(value) =>
              handleFilterChange("previousStatus", value || [])
            }
          />
        )}

        {/* Project — a searchable dropdown of real projects rather than a bare
            text box. Two projects that only differ at the END of the name
            (".. Phase 1" / ".. Phase 2") are now one click apart instead of a
            hunt through 10k paginated rows. `wrapOptions` + the wider panel
            keep those distinguishing tails visible; `allowCustomValue` keeps
            the old free-text search available for anything not in the list. */}
        <Select
          placeholder="Project Name"
          options={projectOptions}
          value={filters?.cProject || ""}
          onChange={handleProjectChange}
          searchable
          clearable
          allowCustomValue
          wrapOptions
          dropdownClassName="min-w-[320px]"
          loading={projectsLoading}
        />

        {!masked && (
          <Select
            placeholder="Source"
            options={sourceOptions}
            value={filters?.source || ""}
            onChange={(value) => handleFilterChange("source", value)}
          />
        )}
        {/* Assign User — VISIBLE TO RESTRICTED ACCOUNTS TOO, by request.
            It was hidden with Next Contact as an internal-team view of the
            pipeline, but the Assigned User COLUMN was already made visible to
            them, so the name was on screen while the filter for it was not —
            a column you can read but cannot filter by. Nothing is disclosed
            that the column does not already show; contact masking is
            unaffected, since that happens in the API response. */}
        <Select
          placeholder="Assign User"
          options={assignUserOptions}
          value={filters?.assignUser || ""}
          onChange={(value) => handleFilterChange("assignUser", value)}
          searchable
        />
        {/* Date Type Select */}
        <Select
          className="min-w-0"
          placeholder="Filter by date"
          options={ACTIVITY_DATE_FILTERS}
          value={filters?.dateType || ""}
          onChange={(value) => handleFilterChange("dateType", value)}
        />


        {/* Next Contact filter — same option list as Filter by date, but
            applied to `cNextContact` on the backend instead of `createdAt`.
            Independent filter keys (nextContactType / nextContactFrom /
            nextContactTo / nextContactXDays) let both filters coexist. */}
        {!masked && (
          <Select
            className="min-w-0"
            placeholder="Next Contact"
            options={ACTIVITY_DATE_FILTERS}
            value={filters?.nextContactType || ""}
            onChange={(value) => handleFilterChange("nextContactType", value)}
          />
        )}

        {/* Lead Analytics — pinned to the rightmost grid column in single-input
            date modes (Specific Day / Before / After) so it sits at the far
            right instead of right next to the date input. Date Range already
            fills cols 3-4 so the button auto-flows to col 5; no-date-filter
            mode keeps col-span-3 so the button stays right-aligned across its
            wider cell. */}
        {/* Lead Analytics — always its own full-width row, right-aligned.
            It used to compute a column span/start from the date-filter mode,
            which only worked while the number of controls above it was fixed.
            It isn't any more: "Previously in status" renders for admins and
            Owners only, so the same arithmetic lands the button in a different
            cell depending on who is logged in. Spanning the full row is stable
            whatever the control count turns out to be. */}
        {/* Conditional date inputs (From / To / X days) for both date filters.
            These used to live in their own grids BELOW this one, which meant
            they could never fill the empty cells the filter rows leave — so
            picking "Date Range" opened a band of dead space with the inputs
            stranded underneath. As direct children of this grid they flow into
            the next free cell instead, and the "between" case still claims two
            cells via its own lg:col-span-2. */}
        {showDateConditional &&
          renderDateConditional({
            type: filters?.dateType,
            fromKey: "closeDateFrom",
            toKey: "closeDateTo",
            xDaysKey: "xDays",
            maxToday: true,
          })}
        {showNextContactConditional &&
          renderDateConditional({
            type: filters?.nextContactType,
            fromKey: "nextContactFrom",
            toKey: "nextContactTo",
            xDaysKey: "nextContactXDays",
            maxToday: false,
          })}

        {/* Lead Analytics — withheld from restricted accounts. The panel it
            opens renders a per-rep breakdown (AssignedUserChart), which is the
            same team-workload view the Assigned User column and filter were
            hidden to stop. */}
        {toggleAnalytics && !masked && (
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-end lg:col-span-full">
            <Button onClick={toggleAnalytics} className="linearbg-1 text-white hover:text-white">
              <Icon name="Plus" size={16} className="mr-2" />
              Lead Analytics
            </Button>
          </div>
        )}
      </div>

    </div>
  );
};

export default DealsFilters;
