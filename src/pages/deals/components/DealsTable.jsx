import React, { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import Icon from "../../../components/AppIcon";
import Button from "../../../components/ui/Button";
import { Checkbox } from "../../../components/ui/Checkbox";
import Tooltip from "../../../components/ui/Tooltip";
import QuickEditSheet from "./QuickEditSheet";
import { isMaskedUser, canSeeStatusHistory, isLeadVerifierOnly, isAajneetiUser } from "utils/permission";
import { isVerifiedStatus } from "utils/verification";
import { toDialNumber, toWhatsappNumber } from "utils/phone";

const DealsTable = ({
  deals,
  selectedDeals,
  onSelectDeal,
  onSelectAll,
  onDealClick,
  sortConfig,
  onSort,
  canEdit = () => true,
  canDelete = () => true,
  onDelete,
  // Quick post-call update from the mobile card's bottom sheet. Same signature
  // as the drawer's onUpdate: (id, payload) => Promise. Optional — the Quick
  // Edit affordance only renders when a handler is supplied.
  onQuickUpdate,
  isLoading,
}) => {
  // Restricted users don't get the WhatsApp shortcut: its URL carries the full
  // phone number in the address bar, which would hand back exactly what the
  // masking withholds.
  const masked = isMaskedUser();

  // The per-row status trail. SupAdmin, Owner, plus any account named in
  // STATUS_HISTORY_USERNAMES — the SAME helper that gates the "Previously in
  // status" filter, deliberately, because both read cStatusObj and it would be
  // incoherent to let someone filter on a history they cannot read.
  const showStatusTrail = canSeeStatusHistory();

  const [hoveredRow, setHoveredRow] = useState(null);
  // The lead whose Quick Edit bottom sheet is open (mobile only). null = closed.
  const [quickEditDeal, setQuickEditDeal] = useState(null);

  const formatDate = (date) => {
    if (!date) return "—"; // null / undefined / empty

    const safe =
      typeof date === "string" && date.length > 10
        ? `${date.replace(" ", "T")}Z`
        : date;
    const parsedDate = new Date(safe);

    if (isNaN(parsedDate.getTime())) return "—"; // invalid date
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    })?.format(parsedDate);
  };

  // Same parsing as formatDate, but returns just the time (e.g. "10:00 AM").
  const formatTime = (date) => {
    if (!date) return "";
    const safe =
      typeof date === "string" && date.length > 10
        ? `${date.replace(" ", "T")}Z`
        : date;
    const parsed = new Date(safe);
    if (isNaN(parsed.getTime())) return "";
    return new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    })?.format(parsed);
  };

  // Soft status-tinted gradient for the mobile lead card background. Mirrors
  // the same palette as getStageColor so the card and the status badge feel
  // visually connected. Whole class strings (not concatenated) so the
  // Tailwind JIT can statically discover every variant.
  const getStageGradient = (stage) => {
    // Mirrors the semantic getStageColor palette so the mobile card tint and
    // the status badge share the same hue per category.
    const gradients = {
      New: "bg-gradient-to-br from-blue-50/70 to-background border-blue-100",

      // Green — progressing
      "Follow up":
        "bg-gradient-to-br from-emerald-50/70 to-background border-emerald-100",
      Interested:
        "bg-gradient-to-br from-emerald-50/70 to-background border-emerald-100",
      "Site Visit Scheduled":
        "bg-gradient-to-br from-emerald-50/70 to-background border-emerald-100",
      "Invitation Sent":
        "bg-gradient-to-br from-emerald-50/70 to-background border-emerald-100",
      "Event Attend":
        "bg-gradient-to-br from-teal-50/70 to-background border-teal-100",
      "Future Prospect":
        "bg-gradient-to-br from-indigo-50/70 to-background border-indigo-100",
      "Site Visit Done":
        "bg-gradient-to-br from-emerald-100/70 to-background border-emerald-200",
      Purchased:
        "bg-gradient-to-br from-emerald-100/80 to-background border-emerald-200",

      // Yellow — trying to reach
      "Call Later":
        "bg-gradient-to-br from-yellow-50/70 to-background border-yellow-100",
      "Call Not Connecting":
        "bg-gradient-to-br from-yellow-50/70 to-background border-yellow-100",
      "Call Not Picked":
        "bg-gradient-to-br from-yellow-100/70 to-background border-yellow-200",
      "Switch Off":
        "bg-gradient-to-br from-yellow-100/70 to-background border-yellow-200",

      // Violet — auto-qualified
      QDTD: "bg-gradient-to-br from-violet-50/70 to-background border-violet-100",

      // Slate — admin
      Duplicate:
        "bg-gradient-to-br from-slate-100/70 to-background border-slate-200",

      // Red — not a fit → lost / junk
      "Low Budget":
        "bg-gradient-to-br from-red-50/70 to-background border-red-100",
      "Low Interest":
        "bg-gradient-to-br from-red-50/70 to-background border-red-100",
      "Other Location":
        "bg-gradient-to-br from-red-50/70 to-background border-red-100",
      "Irrelevant Lead":
        "bg-gradient-to-br from-red-50/70 to-background border-red-100",
      "Not Interested":
        "bg-gradient-to-br from-red-50/70 to-background border-red-100",
      Broker:
        "bg-gradient-to-br from-red-50/70 to-background border-red-100",
      Dead:
        "bg-gradient-to-br from-red-100/70 to-background border-red-200",
      "Fake Lead":
        "bg-gradient-to-br from-red-100/70 to-background border-red-200",
      "Invalid Number":
        "bg-gradient-to-br from-red-100/80 to-background border-red-200",
    };

    return (
      gradients?.[stage] ||
      "bg-gradient-to-br from-background to-muted/20 border-border/50"
    );
  };

  const getStageColor = (stage) => {
    // Semantic status palette — hue = category, depth = progress/intensity.
    // Opaque light shades (not /opacity tints) because the app themes via CSS
    // tokens with no Tailwind `dark:` variants: a solid light chip stays
    // readable on both light and dark rows. Whole class strings so the JIT can
    // statically discover every variant.
    const colors = {
      // Blue — new / neutral start
      New: "bg-blue-50 text-blue-700 dark:text-blue-300 border border-blue-200",

      // Green — progressing toward a sale, deepening to the win
      "Follow up": "bg-emerald-50 text-emerald-700 dark:text-emerald-300 border border-emerald-200",
      Interested: "bg-emerald-100 text-emerald-700 dark:text-emerald-300 border border-emerald-200",
      "Site Visit Scheduled":
        "bg-emerald-200 text-emerald-800 dark:text-emerald-300 border border-emerald-300",
      "Invitation Sent":
        "bg-emerald-200 text-emerald-800 dark:text-emerald-300 border border-emerald-300",
      "Event Attend": "bg-teal-100 text-teal-800 dark:text-teal-300 border border-teal-200",
      "Future Prospect": "bg-indigo-50 text-indigo-700 dark:text-indigo-300 border border-indigo-200",
      "Site Visit Done": "bg-emerald-300 text-emerald-900 dark:text-emerald-300 border border-emerald-400",
      Purchased: "bg-emerald-600 text-white border border-emerald-600 shadow-sm",

      // Yellow — trying to reach / no response (caution, keep trying)
      "Call Later": "bg-yellow-50 text-yellow-700 dark:text-yellow-300 border border-yellow-200",
      "Call Not Connecting": "bg-yellow-100 text-yellow-800 dark:text-yellow-300 border border-yellow-200",
      "Call Not Picked": "bg-yellow-200 text-yellow-800 dark:text-yellow-300 border border-yellow-300",
      "Switch Off": "bg-yellow-300 text-yellow-900 dark:text-yellow-300 border border-yellow-400",

      // Violet — auto-qualified (its own colour so it never blends in)
      QDTD: "bg-violet-100 text-violet-800 dark:text-violet-300 border border-violet-300",

      // Slate — admin / housekeeping
      Duplicate: "bg-slate-100 text-slate-600 border border-slate-200",

      // Red — not a fit (light) → firm no → junk (solid dark)
      "Low Budget": "bg-red-50 text-red-700 dark:text-red-300 border border-red-200",
      "Low Interest": "bg-red-50 text-red-700 dark:text-red-300 border border-red-200",
      "Other Location": "bg-red-50 text-red-700 dark:text-red-300 border border-red-200",
      "Irrelevant Lead": "bg-red-50 text-red-700 dark:text-red-300 border border-red-200",
      "Not Interested": "bg-red-100 text-red-700 dark:text-red-300 border border-red-200",
      Broker: "bg-red-100 text-red-700 dark:text-red-300 border border-red-200",
      Dead: "bg-red-200 text-red-800 dark:text-red-300 border border-red-300",
      "Fake Lead": "bg-red-300 text-red-900 dark:text-red-300 border border-red-400",
      "Invalid Number": "bg-red-600 text-white border border-red-600 shadow-sm",
    };

    return colors?.[stage] || "bg-slate-100 text-slate-600 border border-slate-200";
  };

  const getSourceColor = (source) => {
    // normalize value
    const normalizedSource = source
      ?.trim() // remove extra spaces start/end
      ?.replace(/\s+/g, " ") // multiple spaces -> single space
      ?.toLowerCase();

    const colors = {
      call: "bg-emerald-50 text-emerald-700 dark:text-emerald-300 border border-emerald-200",
      email: "bg-blue-50 text-blue-700 dark:text-blue-300 border border-blue-200",
      "existing customer":
        "bg-violet-50 text-violet-700 dark:text-violet-300 border border-violet-200",
      partner: "bg-orange-50 text-orange-700 dark:text-orange-300 border border-orange-200",
      meta: "bg-orange-100 text-orange-700 dark:text-orange-300 border border-orange-200",
      "public relations": "bg-pink-50 text-pink-700 dark:text-pink-300 border border-pink-200",
      "web site": "bg-cyan-50 text-cyan-700 dark:text-cyan-300 border border-cyan-200",
      campaign: "bg-amber-50 text-amber-700 dark:text-amber-300 border border-amber-200",
      other: "bg-slate-100 text-slate-700 border border-slate-200",
      acl: "bg-gradient-to-r from-fuchsia-50 to-violet-50 text-violet-700 dark:text-violet-300 border border-violet-200 shadow-sm",
    };

    return (
      colors?.[normalizedSource] ||
      "bg-gray-100 text-gray-700 border border-gray-200"
    );
  };

  // Avatar palette for the assignee pill. Same colors as
  // AssignedUserChart so a rep's avatar stays the same across the deals
  // table and the analytics chart — visual continuity.
  const ASSIGNEE_PALETTE = [
    "#6366F1", "#22C55E", "#F59E0B", "#EF4444",
    "#06B6D4", "#8B5CF6", "#EC4899", "#14B8A6",
  ];
  const getNameColor = (name = "") => {
    let hash = 0;
    for (let i = 0; i < name.length; i++) hash = (hash + name.charCodeAt(i)) >>> 0;
    return ASSIGNEE_PALETTE[hash % ASSIGNEE_PALETTE.length];
  };
  // The ordered journey a lead has taken, e.g. "New → Follow up → Interested".
  //
  // `cStatusObj` is the list of statuses the record has passed through. Two
  // things it is NOT: timestamped, and guaranteed to include the CURRENT
  // status. So the current status is appended when the history doesn't already
  // end on it — otherwise a lead that moved to Interested a moment ago would
  // show a trail stopping at the status before it, which reads as stale data.
  //
  // Returns null rather than a string when there is nothing worth showing, so
  // the caller renders no affordance at all. Three cases collapse to null:
  // the field is missing (leads last touched before EspoCRM began populating
  // it have no history and never will), it is empty, or the whole journey is
  // just the status already printed next to it — a one-item trail is not a
  // journey, and an icon that reveals what you can already see is noise.
  const getStatusTrail = (deal) => {
    const history = Array.isArray(deal?.cStatusObj) ? deal.cStatusObj : [];
    const steps = history.filter(Boolean).map(String);

    const current = deal?.status;
    if (current && steps[steps.length - 1] !== current) steps.push(current);

    return steps.length > 1 ? steps : null;
  };

  /**
   * The trail drawn as a vertical timeline for the hover panel.
   *
   * Vertical rather than a one-line "New → Follow up → Interested" because the
   * panel is a fixed 288px: a horizontal chain of four or five statuses wraps
   * mid-arrow and stops reading as a sequence. Down the page it stays legible
   * at any length.
   *
   * The LAST step is drawn differently — brighter text, filled dot, and
   * labelled "now". Without that the panel is a list of equal-looking states
   * and the one fact the reader actually wants, where the lead stands today,
   * takes a moment to work out.
   */
  const renderStatusTrail = (steps) => (
    <ol className="space-y-0">
      {steps.map((step, i) => {
        const isCurrent = i === steps.length - 1;
        return (
          <li key={`${step}-${i}`} className="flex gap-2.5">
            {/* Rail: dot plus the connector down to the next step. The
                connector is omitted on the last item so the line does not
                dangle past the end of the journey. */}
            <div className="flex flex-col items-center pt-[7px]">
              <span
                className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                  isCurrent ? "bg-emerald-400" : "bg-white/35"
                }`}
              />
              {!isCurrent && (
                <span className="mt-0.5 w-px flex-1 bg-white/20" />
              )}
            </div>

            <div className={`pb-1.5 ${isCurrent ? "pb-0" : ""}`}>
              <span
                className={
                  isCurrent
                    ? "text-[13px] font-medium text-white"
                    : "text-[13px] text-white/60"
                }
              >
                {step}
              </span>
              {isCurrent && (
                <span className="ml-1.5 text-[11px] text-neutral-500">now</span>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );

  const getInitials = (name = "") => {
    const parts = name.trim().split(/\s+/);
    if (!parts[0]) return "?";
    if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
    // First + last initial — "Rishab Saxena" → "RS".
    return (
      parts[0].charAt(0) + parts[parts.length - 1].charAt(0)
    ).toUpperCase();
  };

  const getSortIcon = (column) => {
    if (sortConfig?.key !== column) {
      return (
        <Icon name="ArrowUpDown" size={16} className="text-muted-foreground" />
      );
    }
    return sortConfig?.direction === "asc" ? (
      <Icon name="ArrowUp" size={16} className="text-primary" />
    ) : (
      <Icon name="ArrowDown" size={16} className="text-primary" />
    );
  };

  // Sort key is used for BOTH the click handler and the arrow indicator, so
  // the arrow actually lights up on the column you clicked (they were
  // mismatched before — e.g. onSort("Status") vs getSortIcon("owner")).
  const SortHeader = ({ label, column }) => (
    <th className="text-left px-4 py-3">
      <button
        type="button"
        onClick={() => onSort?.(column)}
        className="flex items-center space-x-2 text-sm font-medium text-foreground hover:text-primary transition-smooth"
      >
        <span className="whitespace-nowrap">{label}</span>
        {getSortIcon(column)}
      </button>
    </th>
  );
 
  // Hands the whole deal up to the page, which opens the shared
  // ConfirmDeleteModal (same dialog the bulk delete uses). No window.confirm.
  const handleDelete = (e, deal) => {
    e.stopPropagation();
    onDelete?.(deal);
  };

  const callLead = (e, deal) => {
    e.stopPropagation();
    // `replace(/\D/g, "")` used to be inline here, which dropped the "+" but
    // kept the 91 — the dialler then got 12 digits it couldn't place. See
    // utils/phone for why dialling and WhatsApp need different shapes.
    const phone = toDialNumber(deal?.phoneNumber);
    if (!phone) return;
    window.location.href = `tel:${phone}`;
  };

  const openWhatsapp = (e, deal) => {
    e.stopPropagation();
    // WhatsApp keeps the country code — the opposite of what the dialler
    // needs. Named helper so this doesn't get "fixed" to match callLead.
    const phone = toWhatsappNumber(deal?.phoneNumber);
    if (!phone) return;
    window.open(
      `https://api.whatsapp.com/send/?phone=${phone}`,
      "_blank",
      "noopener,noreferrer",
    );
  };

  const paginatedDeals = deals;

  /**
   * HEADER CHECKBOX — derived from WHICH leads on this page are selected, not
   * from how many are selected in total.
   *
   * It used to compare counts: `selectedDeals.length === deals.length`. That
   * is only the same question while the selection never leaves the page, and
   * it breaks as soon as it does:
   *
   *   page 1, tick header -> 20 selected, page holds 20 -> checked (right)
   *   go to page 2        -> still 20 selected, page holds 20 -> 20 === 20,
   *                          so CHECKED, though nothing on page 2 is selected
   *   click it            -> reads as "untick", removes page 2's ids (none are
   *                          there), selection stays 20 -> still checked. The
   *                          box is stuck and page 2 cannot be selected at all
   *   click again         -> ticks page 2 -> 40 selected -> 40 === 20 is
   *                          false, so now it renders UNCHECKED while both
   *                          pages ARE selected
   *
   * It also explains why it sometimes behaved: at 40 selected the comparison
   * is already false, so the box reads unchecked and one click works. Whether
   * it worked depended on arithmetic between the selection count and the page
   * size, which is why going 4th page -> 3rd page felt fine and 1st -> 2nd
   * did not.
   *
   * Membership answers all of it, and makes `indeterminate` mean what it says:
   * SOME of this page, not "some of the selection".
   */
  const selectedIdSet = new Set(selectedDeals || []);
  const pageIds = (paginatedDeals || []).map((deal) => deal?.id).filter(Boolean);
  const selectedOnPage = pageIds.filter((id) => selectedIdSet.has(id)).length;

  const isAllSelected = pageIds.length > 0 && selectedOnPage === pageIds.length;
  const isIndeterminate = selectedOnPage > 0 && selectedOnPage < pageIds.length;

  // Data columns between the checkbox and the Actions cell.
  //   everyone: Name, Project, Source, Status, Next Contact, Create At,
  //             Assigned User                                        = 7
  //   masked:   Name, Project, City, Status, Create At, Assigned User = 6
  //             (loses Source and Next Contact, GAINS City)
  //
  // KEEP THIS IN STEP with the conditional <th>/<td> pairs below. The skeleton
  // rows and the empty-state colSpan both derive from it, and a mismatch
  // silently shears the table: loading rows wider than the header, and the
  // "No leads available" cell spanning past the end of the row.
  const DATA_COLUMNS = masked ? 6 : 7;
  // TeleCaller (2026-12-15): the Assigned User column is replaced — same
  // slot, so the column count above is unchanged — by the verifier's status
  // (cLeadVerificationStatus), as a coloured pill like the Status column.
  const verifierView = isLeadVerifierOnly();
  // aajneeti account (2026-12-15): no Actions column — the verification status
  // takes that slot instead (count unchanged). Assigned User stays for them.
  const aajView = isAajneetiUser();

  /** The verifier's status as a pill, coloured like the Status column. */
  // "New" is the field's default = not verified yet (utils/verification).
  const VerificationPill = ({ value, small = false }) =>
    isVerifiedStatus(value) ? (
      <span
        className={`inline-flex items-center rounded-full font-medium whitespace-nowrap ${
          small ? "px-2 py-0.5 text-xs" : "px-2.5 py-1 text-sm"
        } ${getStageColor(value)}`}
      >
        {value}
      </span>
    ) : (
      <span
        className={`inline-flex items-center gap-1.5 rounded-full font-medium whitespace-nowrap bg-slate-100 text-slate-500 border border-slate-200 ${
          small ? "px-2 py-0.5 text-[11px]" : "px-2.5 py-1 text-xs"
        }`}
      >
        <span className="h-1.5 w-1.5 rounded-full bg-slate-400" />
        Not verified
      </span>
    );
  const COLUMN_COUNT = DATA_COLUMNS + 2; // + checkbox + actions

  const SkeletonRow = () => (
    <tr className="animate-pulse border-t border-border">
      <td className="p-4">
        <div className="h-4 w-4 bg-gray-300/60 rounded"></div>
      </td>
      {Array.from({ length: DATA_COLUMNS }).map((_, i) => (
        <td key={i} className="p-4">
          <div className={`h-4 bg-gray-300/60 rounded ${i === 0 ? "w-24" : "w-20"}`}></div>
        </td>
      ))}
      <td className="p-4">
        <div className="flex space-x-2">
          <div className="h-8 w-8 bg-gray-300/60 rounded"></div>
          <div className="h-8 w-8 bg-gray-300/60 rounded"></div>
        </div>
      </td>
    </tr>
  );

  return (
    <div className="bg-card">
      {/* Desktop Table */}
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full">
          <thead className="bg-muted/50 border-b border-border">
            <tr>
              <th className="w-12 px-4 py-3">
                <Checkbox
                  checked={isAllSelected}
                  indeterminate={isIndeterminate}
                  onChange={(e) => onSelectAll(e?.target?.checked)}
                />
              </th>
              <SortHeader label="Name" column="name" />
              <SortHeader label="Project Name" column="cProjectName" />
              {/* City — shown ONLY to restricted accounts, who have no Source
                  or Next Contact column and so have the room.
                  A plain <th>, not a SortHeader: `addressCity` is not in the
                  service's SORTABLE allowlist, so a sortable header here
                  would silently fall back to sorting by createdAt and lie
                  about what the arrow is doing. */}
              {masked && (
                <th className="text-left px-4 py-3">
                  <span className="text-sm font-medium text-foreground whitespace-nowrap">
                    City
                  </span>
                </th>
              )}
              {/* Sorts cSubSource — the field this column renders. It sorted
                  the unrelated `source` field before. */}
              {!masked && <SortHeader label="Source" column="cSubSource" />}
              <SortHeader label="Status" column="status" />
              {/* Next Contact is hidden from restricted accounts — an
                  internal-team view of the pipeline, matching the filter of
                  the same name. Each conditional <th> here has a matching
                  <td> below under the same condition, and COLUMN_COUNT tracks
                  both so the skeleton rows and the empty-state colSpan stay
                  in step; a mismatch silently shears the table layout. */}
              {!masked && (
                <SortHeader label="Next Contact" column="cNextContactAt" />
              )}
              <SortHeader label="Create At" column="createdAt" />
              {/* Assigned User — shown to EVERY account, restricted ones
                  included, as of 2026-11-23 by request. It was hidden with
                  Source and Next Contact as part of not revealing how the
                  internal team is organised; restricted accounts turned out
                  to need to know who owns a lead before acting on it.
                  Unconditional, so no COLUMN_COUNT branch depends on it. */}
              <th className="text-left px-4 py-3">
                <span className="text-sm font-medium text-foreground whitespace-nowrap">
                  {verifierView ? "Verification Status" : "Assigned User"}
                </span>
              </th>
              {aajView ? (
                <th className="text-left px-4 py-3">
                  <span className="text-sm font-medium text-foreground whitespace-nowrap">
                    Verification Status
                  </span>
                </th>
              ) : (
              <th className="w-24 px-4 py-3">
                <span className="text-sm font-medium text-foreground">
                  Actions
                </span>
              </th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {isLoading ? (
              Array.from({ length: 6 }).map((_, i) => <SkeletonRow key={i} />)
            ) : !paginatedDeals?.length ? (
              <tr>
                <td colSpan={COLUMN_COUNT}>
                  <div className="flex items-center justify-center h-[200px] text-gray-400 text-sm">
                    No leads available
                  </div>
                </td>
              </tr>
            ) : (
              <AnimatePresence initial={false}>
                {paginatedDeals?.map((deal) => (
                <motion.tr
                  key={deal?.id}
                  layout
                  // Deleted rows flash red and slide out rather than blinking
                  // away, so the delete reads as an action, not a glitch.
                  exit={{
                    opacity: 0,
                    x: -60,
                    backgroundColor: "rgba(254, 226, 226, 1)",
                    transition: { duration: 0.28, ease: "easeIn" },
                  }}
                  onMouseEnter={() => setHoveredRow(deal?.id)}
                  onMouseLeave={() => setHoveredRow(null)}
                  onClick={() => onDealClick(deal)}
                  className="hover:bg-sky-50 cursor-pointer transition-smooth"
                >
                  <td className="px-4 py-4" onClick={(e) => e.stopPropagation()}>
                    <Checkbox
                      checked={selectedDeals?.includes(deal?.id)}
                      onChange={(e) => {
                        e?.stopPropagation();
                        onSelectDeal(deal?.id, e?.target?.checked);
                      }}
                    />
                  </td>

                  <td className="px-4 py-4">
                    <div className="font-medium text-foreground capitalize">
                      {deal?.name}
                    </div>
                  </td>

                  <td className="px-4 py-4">
                    <div className="text-foreground">
                      {deal?.cProject ||
                        deal?.cProjectName ||
                        deal?.cProjectNomen ||
                        "None"}
                    </div>
                  </td>

                  {masked && (
                    <td className="px-4 py-4">
                      <div className="text-foreground capitalize whitespace-nowrap">
                        {deal?.addressCity || "—"}
                      </div>
                    </td>
                  )}

                  {!masked && (
                    <td className="px-4 py-4">
                      <div
                        className={`font-medium flex justify-center items-center space-x-2 py-1 px-2 rounded-full ${getSourceColor(
                          deal?.cSubSource,
                        )}`}
                      >
                        {deal?.cSubSource
                          ? deal?.cSubSource
                          : deal?.source?.toLowerCase() === "acl"
                            ? "Aajneeti"
                            : deal?.source}
                      </div>
                    </td>
                  )}

                  <td className="px-4 py-4">
                    <div className="flex justify-center items-center gap-1.5">
                      <div
                        className={`flex justify-center items-center space-x-2 px-2 py-1 font-medium rounded-full ${getStageColor(
                          deal?.status,
                        )}`}
                      >
                        <span className="text-sm">{deal?.status}</span>
                      </div>

                      {/* Status trail.
                          Uses the shared Tooltip rather than a native `title`:
                          it renders through a PORTAL, which is what lets it
                          escape the `overflow-x-auto` wrapper around this
                          table — an absolutely positioned panel would be
                          clipped by that scroll container on the first and
                          last rows, exactly where it matters.

                          `icon="History"` overrides the component's Sparkles
                          default, which elsewhere signals an inferred metric.
                          A status trail is recorded fact, not an estimate, and
                          a sparkle here would quietly claim otherwise.

                          The aria-label carries the flat version of the same
                          journey: the panel is hover-only and never reaches a
                          screen reader, so without it the icon is announced as
                          nothing at all. */}
                      {showStatusTrail &&
                        (() => {
                          const steps = getStatusTrail(deal);
                          if (!steps) return null;
                          return (
                            <Tooltip
                              title="Status history"
                              icon="History"
                              text={renderStatusTrail(steps)}
                              className="shrink-0 text-muted-foreground/70 hover:text-foreground transition-colors"
                            >
                              <span aria-label={`Status history: ${steps.join(" to ")}`}>
                                <Icon name="History" size={14} />
                              </span>
                            </Tooltip>
                          );
                        })()}
                    </div>
                  </td>

                  {!masked && (
                    <td className="px-4 py-4">
                      <div className="whitespace-nowrap leading-tight">
                        <div className="text-sm font-medium text-foreground">
                          {formatDate(deal?.cNextContactAt)}
                        </div>
                        {formatTime(deal?.cNextContactAt) && (
                          <div className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                            <Icon name="Clock" size={11} className="shrink-0" />
                            {formatTime(deal?.cNextContactAt)}
                          </div>
                        )}
                      </div>
                    </td>
                  )}

                  <td className="px-4 py-4">
                    <div className="whitespace-nowrap leading-tight">
                      <div className="text-sm font-medium text-foreground">
                        {formatDate(deal?.createdAt)}
                      </div>
                      {formatTime(deal?.createdAt) && (
                        <div className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                          <Icon name="Clock" size={11} className="shrink-0" />
                          {formatTime(deal?.createdAt)}
                        </div>
                      )}
                    </div>
                  </td>

                  {/* Assigned User — every account, see the <th> above —
                      except a TeleCaller, who sees the verification status
                      in this slot instead. */}
                  <td className="px-4 py-4">
                    {verifierView ? (
                      <VerificationPill value={deal?.cLeadVerificationStatus} />
                    ) : deal?.assignedUserName ? (
                      <div className="inline-flex items-center gap-2 pl-1 pr-2.5 py-0.5 rounded-full bg-slate-50 border border-slate-200 hover:bg-slate-100 transition-colors max-w-full">
                        <span
                          className="w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold text-white shrink-0"
                          style={{
                            backgroundColor: getNameColor(deal.assignedUserName),
                          }}
                        >
                          {getInitials(deal.assignedUserName)}
                        </span>
                        <span className="text-sm font-medium text-slate-700 truncate capitalize">
                          {deal.assignedUserName}
                        </span>
                      </div>
                    ) : (
                      <span className="text-sm text-muted-foreground">—</span>
                    )}
                  </td>

                  {aajView ? (
                  <td className="px-4 py-4">
                    <VerificationPill value={deal?.cLeadVerificationStatus} />
                  </td>
                  ) : (
                  <td className="px-4 py-4" onClick={(e) => e.stopPropagation()}>
                    <div
                      className={`flex items-center space-x-1 transition-opacity ${
                        hoveredRow === deal?.id ? "opacity-100" : "opacity-50"
                      }`}
                    >
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDealClick(deal);
                        }}
                        className="h-8 w-8"
                      >
                        <Icon name="Edit" size={14} />
                      </Button>

                      {/* Call — opens the device dialer. Hidden outright for a
                          restricted user: they may not see the number, so they
                          may not ring it either. This used to show whenever the
                          row happened to carry a number, which meant the
                          restriction stopped at the display and the call still
                          went through. Matches the drawer's quick-action strip. */}
                      {!masked && (
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label="Call lead"
                          onClick={(e) => callLead(e, deal)}
                          className="h-8 w-8 rounded-full hover:bg-blue-100 transition-all duration-200"
                        >
                          <Icon
                            name="PhoneCall"
                            size={14}
                            className="text-blue-600 dark:text-blue-300"
                          />
                        </Button>
                      )}

                      {/* WhatsApp */}
                      {!masked && (
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label="Open WhatsApp chat"
                          onClick={(e) => openWhatsapp(e, deal)}
                          className="h-8 w-8 rounded-full hover:bg-green-100 transition-all duration-200"
                        >
                          <img
                            src="/assets/whatsapp-logo.png"
                            alt="WhatsApp"
                            className="w-5 h-5 object-contain"
                          />
                        </Button>
                      )}

                      {canDelete(deal) && (
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={(e) => handleDelete(e, deal)}
                          className="h-8 w-8 text-destructive hover:text-destructive"
                        >
                          <Icon name="Trash2" size={14} />
                        </Button>
                      )}
                    </div>
                  </td>
                  )}
                </motion.tr>
                ))}
              </AnimatePresence>
            )}
          </tbody>
        </table>
      </div>

      {/* Mobile Cards */}
      <div className="md:hidden">
        {isLoading ? (
          <div className="divide-y divide-border">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="animate-pulse p-4">
                <div className="mb-2 h-4 w-32 rounded bg-gray-300/60" />
                <div className="h-3 w-24 rounded bg-gray-300/50" />
              </div>
            ))}
          </div>
        ) : !paginatedDeals?.length ? (
          <div className="flex items-center justify-center h-[200px] text-gray-400 text-sm">
            No leads available
          </div>
        ) : (
          paginatedDeals?.map((deal) => (
            <div
              key={deal?.id}
              className={`
    mx-3 my-2 p-4 rounded-2xl border
    ${getStageGradient(deal?.status)}
    hover:shadow-md
    active:scale-[0.99]
    transition-all duration-200
  `}
            >
              <div className="flex gap-3">
                {/* Checkbox */}
                <Checkbox
                  checked={selectedDeals?.includes(deal?.id)}
                  onChange={(e) => {
                    e.stopPropagation();
                    onSelectDeal(deal?.id, e.target.checked);
                  }}
                  className="mt-1"
                />

                {/* Content */}
                <div
                  className="flex-1 min-w-0 cursor-pointer"
                  onClick={() => onDealClick(deal)}
                >
                  {/* Top */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="font-semibold text-sm text-foreground truncate capitalize">
                        {deal?.name}
                      </h3>

                      {deal?.cProjectName && (
                        <p className="text-xs text-muted-foreground truncate mt-0.5">
                          {deal?.cProjectName}
                        </p>
                      )}
                    </div>

                    {/* Status */}
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <span
                        className={`
            px-2.5 py-1 rounded-full
            text-[10px] font-medium
            whitespace-nowrap
            ${getStageColor(deal?.status)}
          `}
                      >
                        {deal?.status}
                      </span>

                      {/* Printed inline, not behind a hover: there is no hover
                          on a phone, so the desktop `title` tooltip would be
                          dead weight here. Wrapped and right-aligned rather
                          than truncated — a trail cut off mid-journey is worse
                          than no trail, because it silently implies the lead
                          stopped where the text ran out. */}
                      {showStatusTrail &&
                        (() => {
                          const steps = getStatusTrail(deal);
                          if (!steps) return null;
                          return (
                            <span className="text-[10px] leading-snug text-muted-foreground text-right max-w-[11rem]">
                              {steps.join(" → ")}
                            </span>
                          );
                        })()}
                    </div>
                  </div>

                  {/* Bottom */}
                  <div className="flex items-end justify-between mt-3 gap-3">
                    <div className="space-y-1 min-w-0">
                      {/* Assigned — shown to every account, same rule as the
                          desktop column. The mobile card is a separate render
                          of the same row, so leaving this gated would hide it
                          from anyone on a phone while the table showed it. */}
                      {/* TeleCaller: the verification status instead. */}
                      {(verifierView || aajView) && (
                        <div className="flex items-center gap-1.5 text-xs">
                          <Icon name="BadgeCheck" size={12} className="text-muted-foreground" />
                          <VerificationPill value={deal?.cLeadVerificationStatus} small />
                        </div>
                      )}
                      {!verifierView && deal?.assignedUserName && (
                        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                          <Icon name="User2" size={12} />
                          <span className="truncate capitalize">
                            {deal?.assignedUserName}
                          </span>
                        </div>
                      )}
                      {/* City — restricted accounts only, matching the
                          desktop column. The mobile card is a separate render
                          of the same row, so the column alone would leave
                          phone users without it. */}
                      {masked && deal?.addressCity && (
                        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                          <Icon name="MapPin" size={12} />
                          <span className="truncate capitalize">
                            {deal.addressCity}
                          </span>
                        </div>
                      )}

                      {/* project */}
                      {deal?.cProject && (
                        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                          <Icon name="Building2" size={12} />
                          <span className="truncate">{deal?.cProject}</span>
                        </div>
                      )}

                      {/* Date */}
                      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <Icon name="Calendar" size={12} />
                        <span>{formatDate(deal?.createdAt)}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {/* Quick Edit — opens the bottom sheet for a fast
                          post-call update (status / note / follow-up) without
                          leaving the list. Only shown when the page wires an
                          onQuickUpdate handler. */}
                      {/* Not for aajneeti — no row actions for them. */}
                      {onQuickUpdate && canEdit(deal) && !aajView && (
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label="Quick update lead"
                          onClick={(e) => {
                            e.stopPropagation();
                            setQuickEditDeal(deal);
                          }}
                          className="h-10 w-10 rounded-full hover:bg-primary/10 active:scale-95 transition-all duration-150 flex items-center justify-center"
                        >
                          <Icon
                            name="PencilLine"
                            size={19}
                            className="text-primary"
                          />
                        </Button>
                      )}

                      {/* Call — opens the device dialer via tel:. Hidden
                          outright for a restricted user, same rule as the
                          desktop row above: no visible number, no call. */}
                      {!masked && (
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Call lead"
                        onClick={(e) => callLead(e, deal)}
                        className="h-10 w-10 rounded-full hover:bg-blue-400 active:scale-95 transition-all duration-150 flex items-center justify-center"
                      >
                        <Icon
                          name="PhoneCall"
                          size={20}
                          className="text-blue-600 dark:text-blue-300 hover:text-white"
                        />
                      </Button>
                      )}

                      {/* WhatsApp */}
                      {!masked && (
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label="Open WhatsApp chat"
                          onClick={(e) => openWhatsapp(e, deal)}
                          className="h-10 w-10 rounded-full hover:bg-[#1fb85557] active:scale-95 transition-all duration-150 flex items-center justify-center"
                        >
                          <img
                            src="/assets/whatsapp-logo.png"
                            alt=""
                            className="w-8 h-8 object-contain"
                          />
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Quick Edit bottom sheet — mobile only, rendered once and driven by
          quickEditDeal so it can animate cleanly on open/close. */}
      <QuickEditSheet
        open={!!quickEditDeal}
        deal={quickEditDeal}
        onClose={() => setQuickEditDeal(null)}
        onSave={onQuickUpdate}
      />
    </div>
  );
};

export default React.memo(DealsTable);
