import React, { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import Icon from "components/AppIcon";
import Select from "components/ui/Select";
import {
  fetchUserProfiles,
  fetchTeamUserIds,
  fetchOwnerUserIds,
  createUserProfile,
  updateUserProfile,
} from "services/userProfile.service";
import MemberDrawer from "./components/MemberDrawer";
import { memberStatus } from "./utils/memberForm";
import { fetchTeam } from "services/team.service";
import { isSupAdmin, canAddTeamMembers } from "utils/permission";

/**
 * Team Members — owners add and manage their own team's CRM logins.
 *
 * Backed by EspoCRM's `CUserProfile`. Every save here changes a real login:
 * the backend creates the account on add, and syncs name, email, password and
 * access on edit. Owners and admin-type users have full rights; Managers can
 * only EDIT, never add, and never an Owner's row (route + sidebar share
 * `canManageTeamMembers`), and EspoCRM
 * scopes the list to the owner's own team.
 *
 * There is no Delete, on purpose. The backend's guide is explicit: deactivate
 * instead, so past leads, calls and notes keep the person they belong to.
 */

const STATUS = {
  active: {
    label: "Active",
    pill: "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:text-emerald-300",
    dot: "bg-emerald-500",
  },
  paused: {
    label: "Paused",
    pill: "bg-amber-50 text-amber-700 ring-amber-200 dark:text-amber-300",
    dot: "bg-amber-500",
  },
  deactivated: {
    label: "Deactivated",
    pill: "bg-slate-100 text-slate-600 ring-slate-200",
    dot: "bg-slate-400",
  },
};

const FILTERS = [
  { key: "all", label: "All", dot: "bg-indigo-500", chip: "bg-indigo-100 text-indigo-700 dark:text-indigo-300" },
  { key: "active", label: "Active", dot: "bg-emerald-500", chip: "bg-emerald-100 text-emerald-700 dark:text-emerald-300" },
  { key: "paused", label: "Paused", dot: "bg-amber-500", chip: "bg-amber-100 text-amber-700 dark:text-amber-300" },
  { key: "deactivated", label: "Deactivated", dot: "bg-slate-400", chip: "bg-slate-200 text-slate-700" },
];

const initialsOf = (name = "") =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0] || "")
    .join("")
    .toUpperCase() || "?";

/**
 * A colour per PERSON, picked from their id.
 *
 * Initials alone made every card identical — three "AT" circles for three
 * Akhils. Hashing the id (not the name) means the same person keeps the same
 * colour forever, and two people with the same initials still differ.
 * Full literal class strings, so Tailwind's JIT generates them.
 */
const AVATAR_TONES = [
  "from-rose-400 to-rose-600",
  "from-violet-400 to-violet-600",
  "from-sky-400 to-sky-600",
  "from-emerald-400 to-emerald-600",
  "from-amber-400 to-amber-600",
  "from-indigo-400 to-indigo-600",
  "from-teal-400 to-teal-600",
  "from-fuchsia-400 to-fuchsia-600",
];
const avatarTone = (id = "") => {
  let h = 0;
  for (let i = 0; i < id.length; i += 1) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return AVATAR_TONES[h % AVATAR_TONES.length];
};

/** "+918989897890" -> "+91 89898 97890". Display only; anything that is not
 *  an Indian 10-digit mobile is shown exactly as stored. */
const formatMobile = (value = "") => {
  const digits = String(value).replace(/[^\d+]/g, "");
  const m = digits.match(/^\+91(\d{5})(\d{5})$/);
  return m ? `+91 ${m[1]} ${m[2]}` : value;
};

/** Left-edge stripe per status — readable down a list before any text is. */
const STATUS_STRIPE = {
  active: "bg-emerald-500",
  paused: "bg-amber-500",
  deactivated: "bg-slate-300",
  unknown: "bg-transparent",
};

const StatusPill = ({ status }) => {
  const s = STATUS[status];
  // Unknown → show nothing rather than a guess.
  if (!s) return <span className="text-xs text-muted-foreground">—</span>;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${s.pill}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${s.dot}`} />
      {s.label}
    </span>
  );
};

/**
 * Lead allocation, switchable straight from the list.
 *
 * Sits INSIDE a clickable row, so it stops its own click and key events from
 * reaching the row — otherwise flipping the switch would also open the edit
 * drawer on top of it.
 *
 * `pending` disables it while that member's save is in flight: two quick
 * clicks would otherwise send two opposite requests and leave the result
 * depending on which one the server happened to finish last.
 */
const LeadToggle = ({ member, pending, onToggle, readOnly = false }) => {
  // No value in the list response → we do not know the current state, and a
  // switch drawn "off" would be a guess. Show nothing to flip.
  if (!("leadAllocation" in member)) {
    return <span className="text-xs text-muted-foreground">—</span>;
  }
  const on = Boolean(member.leadAllocation);
  // Locked row (a Manager looking at an Owner): show the state, no switch.
  if (readOnly) {
    return (
      <span
        className={`text-xs font-medium ${
          on ? "text-emerald-700 dark:text-emerald-300" : "text-muted-foreground"
        }`}
      >
        {on ? "On" : "Off"}
      </span>
    );
  }
  const stop = (e) => e.stopPropagation();
  return (
    <span className="inline-flex items-center gap-2" onClick={stop} onKeyDown={stop}>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={`Lead allocation for ${member.name}`}
        title={on ? "Receives leads — click to stop" : "Not receiving leads — click to start"}
        disabled={pending}
        onClick={() => onToggle(member, !on)}
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#AC2334] focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-60 ${
          on ? "bg-emerald-500" : "bg-slate-300"
        }`}
      >
        <span
          className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform ${
            on ? "translate-x-[18px]" : "translate-x-[3px]"
          }`}
        />
      </button>
      <span
        className={`text-xs font-medium ${
          on ? "text-emerald-700 dark:text-emerald-300" : "text-muted-foreground"
        }`}
      >
        {pending ? "Saving…" : on ? "On" : "Off"}
      </span>
    </span>
  );
};

/** Shown in place of Edit on a row the signed-in Manager may not change. */
const LockedBadge = ({ label = "Owner" }) => (
  <span
    title="Managers can't edit an owner"
    className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700 ring-1 ring-inset ring-amber-200 dark:text-amber-300"
  >
    <Icon name="Lock" size={10} />
    {label}
  </span>
);

const hexToRgba = (hex, a) => {
  const n = parseInt(hex.replace("#", ""), 16);
  // eslint-disable-next-line no-bitwise
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
};

/**
 * KPI card that doubles as a status filter.
 *
 * The hover glow and the selected ring are in the card's OWN colour — green
 * for Active, amber for Paused — rather than a generic grey shadow. Same
 * construction as the dashboard funnel tiles and the Team Performance cards,
 * so this page reads as part of the same system. A soft wash of that colour
 * sits in the corner at rest.
 */
const StatCard = ({ label, value, icon, tone, glow, active, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    aria-pressed={active}
    style={{
      "--glow": hexToRgba(glow, 0.45),
      "--tw-ring-color": hexToRgba(glow, 0.45),
      backgroundImage: `linear-gradient(135deg, ${hexToRgba(glow, 0.07)} 0%, transparent 55%)`,
      ...(active ? { borderColor: hexToRgba(glow, 0.55) } : {}),
    }}
    className={`group flex items-center gap-3 rounded-2xl border bg-card p-4 text-left shadow-[0_1px_2px_rgba(16,24,40,.04),0_2px_8px_rgba(16,24,40,.05)] transition-all duration-300 ease-premium hover:-translate-y-1 hover:shadow-[0_16px_32px_-14px_var(--glow)] focus-visible:outline-none focus-visible:ring-2 motion-reduce:transition-none motion-reduce:hover:translate-y-0 ${
      active ? "ring-1" : "border-border"
    }`}
  >
    <span
      className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl transition-transform duration-300 ease-premium group-hover:scale-110 motion-reduce:transition-none ${tone}`}
    >
      <Icon name={icon} size={18} />
    </span>
    <span className="min-w-0">
      <span className="block text-2xl font-bold leading-none tabular-nums text-foreground">
        {value}
      </span>
      <span className="mt-1 block text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
        {label}
      </span>
    </span>
  </button>
);



const TeamMembers = () => {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  // Team filter — "" = all teams. Built from the members' own teamsNames.
  const [teamFilter, setTeamFilter] = useState("");
  const [drawer, setDrawer] = useState({ open: false, member: null });

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ["user-profiles"],
    queryFn: fetchUserProfiles,
    staleTime: 60 * 1000,
  });

  const members = data?.list || [];
  const total = data?.total ?? members.length;

  // Team filter — admins only (an owner has one team). Teams come from the
  // Team list, since CUserProfile list rows carry no teams.
  const admin = isSupAdmin();

  /* Manager role = edit only (2026-12-11): no Add, and no Owner's row.
     Owners are found through the Role → users link (CUserProfile rows carry
     no roles). Fails CLOSED: while that check is loading or if it fails,
     every row is locked — "couldn't check" must never read as "no owners". */
  const fullRights = canAddTeamMembers();
  const {
    data: ownerIds,
    isError: ownersFailed,
    refetch: refetchOwners,
  } = useQuery({
    queryKey: ["owner-user-ids"],
    queryFn: fetchOwnerUserIds,
    enabled: !fullRights,
    staleTime: 1000 * 60 * 5,
  });
  const isOwnerRow = (m) => Boolean(ownerIds && m.assignedUserId && ownerIds.has(m.assignedUserId));
  const canEditMember = (m) =>
    fullRights || Boolean(ownerIds && m.assignedUserId && !ownerIds.has(m.assignedUserId));

  const { data: teamsData } = useQuery({
    queryKey: ["teams"],
    queryFn: fetchTeam,
    enabled: admin,
    staleTime: 1000 * 60 * 5,
  });
  const teamOptions = useMemo(() => {
    const list = teamsData?.list || teamsData || [];
    return (Array.isArray(list) ? list : [])
      .map((t) => ({
        value: t.id,
        // "AmitSinghAajneeti" → "Amit Singh Aajneeti" — run-together names
        // are hard to scan and to search for.
        label: (t.name || t.id)
          .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
          .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
          .trim(),
      }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [teamsData]);
  const { data: teamUserIds, isFetching: teamLoading } = useQuery({
    queryKey: ["team-user-ids", teamFilter],
    queryFn: () => fetchTeamUserIds(teamFilter),
    enabled: Boolean(teamFilter),
    staleTime: 1000 * 60 * 5,
  });

  const counts = useMemo(() => {
    const c = { all: members.length, active: 0, paused: 0, deactivated: 0, unknown: 0 };
    members.forEach((m) => {
      c[memberStatus(m)] += 1;
    });
    return c;
  }, [members]);

  // If the list response carries no access fields at all, status filters
  // would show "0 active" for a team full of active people. Hide them and
  // fall back to a plain list instead of displaying numbers that are wrong.
  const statusKnown = counts.unknown < members.length || members.length === 0;

  // Search runs over the loaded list — a team is small, and this avoids an
  // unverified server-side text filter (see userProfile.service).
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return members.filter((m) => {
      if (filter !== "all" && memberStatus(m) !== filter) return false;
      if (teamFilter) {
        // Match through the login; fall back to the row's own teams if sent.
        const inTeam =
          (teamUserIds && m.assignedUserId && teamUserIds.has(m.assignedUserId)) ||
          (m.teamsIds || []).includes(teamFilter);
        if (!inTeam) return false;
      }
      if (!q) return true;
      return [m.name, m.loginName, m.email, m.mobile]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [members, search, filter, teamFilter, teamUserIds]);

  const openAdd = () => fullRights && setDrawer({ open: true, member: null });
  const openEdit = (member) => canEditMember(member) && setDrawer({ open: true, member });
  const closeDrawer = () => setDrawer({ open: false, member: null });

  /**
   * Create or update. Rejects on failure so the drawer stays open with the
   * server's reason; resolves on success and closes it.
   */
  /**
   * Flip lead allocation from the table.
   *
   * Sends ONLY `{ leadAllocation }` — EspoCRM's PUT is a partial update, so
   * nothing else about the member is touched.
   *
   * Optimistic: the switch moves the moment it is clicked, because waiting a
   * second for the server on a switch feels broken. If the save fails it
   * moves BACK and says why, so the table never shows a setting that was not
   * actually saved — the one outcome worse than a slow switch.
   */
  const toggleLeads = useMutation({
    mutationFn: ({ member, next }) =>
      updateUserProfile(member.id, { leadAllocation: next }),

    onMutate: async ({ member, next }) => {
      // Stop an in-flight list refetch landing on top of the optimistic value.
      await queryClient.cancelQueries({ queryKey: ["user-profiles"] });
      const previous = queryClient.getQueryData(["user-profiles"]);
      queryClient.setQueryData(["user-profiles"], (old) =>
        old
          ? {
              ...old,
              list: old.list.map((m) =>
                m.id === member.id ? { ...m, leadAllocation: next } : m,
              ),
            }
          : old,
      );
      return { previous };
    },

    onError: (err, { member }, ctx) => {
      if (ctx?.previous) queryClient.setQueryData(["user-profiles"], ctx.previous);
      toast.error(err?.message || `Could not change lead allocation for ${member.name}`);
    },

    onSuccess: (_data, { member, next }) => {
      toast.success(
        next
          ? `${member.name} will now receive leads`
          : `${member.name} will no longer receive leads`,
      );
    },

    onSettled: (_data, _err, { member }) => {
      // Re-read from the server either way, so the list matches what was
      // actually stored. The drawer's copy too, in case it is opened next.
      queryClient.invalidateQueries({ queryKey: ["user-profiles"] });
      queryClient.invalidateQueries({ queryKey: ["user-profile", member.id] });
    },
  });

  const handleLeadToggle = (member, next) =>
    canEditMember(member) && toggleLeads.mutate({ member, next });

  /** True only for the member whose switch is mid-save. */
  const isToggling = (id) =>
    toggleLeads.isPending && toggleLeads.variables?.member?.id === id;

  const handleSubmit = async ({ isNew, payload }) => {
    const member = drawer.member;
    if (isNew) await createUserProfile(payload);
    else await updateUserProfile(member.id, payload);

    // Refetch rather than patch the cache: the backend changes fields we did
    // not send (loginName on create, the linked user, the team), and the
    // list should show what the server decided, not what we guessed.
    await queryClient.invalidateQueries({ queryKey: ["user-profiles"] });

    if (isNew) {
      toast.success(`${payload.firstName} ${payload.lastName} added to your team`);
    } else if (payload.deactivateUser === true) {
      toast.success(`${member.name} has been deactivated`);
    } else if (payload.newPassword) {
      toast.success(`Password updated for ${member.name}`);
    } else {
      toast.success("Changes saved");
    }
    closeDrawer();
  };

  return (
    <main className="lg:ml-64 pt-16">
      <div className="p-4 lg:p-6">
        {/* Header */}
        <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-3 sm:gap-4">
            <span
              className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl text-white shadow-[0_8px_20px_-8px_rgba(172,35,52,0.7)] sm:h-12 sm:w-12"
              style={{
                backgroundImage:
                  "linear-gradient(135deg, #F59E0B 0%, #EF4444 45%, #AC2334 100%)",
              }}
            >
              <Icon name="UserCog" size={22} />
            </span>
            <div className="min-w-0">
              <h1 className="heading-gradient text-2xl font-bold lg:text-3xl">Team Members</h1>
              <p className="mt-1 text-muted-foreground">
                Add your team's CRM logins, reset passwords, and pause or deactivate access.
              </p>
            </div>
          </div>
          {fullRights && (
          <button
            type="button"
            onClick={openAdd}
            className="linearbg-1 inline-flex w-full shrink-0 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-white shadow-[0_6px_16px_-6px_rgba(110,20,32,.45)] transition-all hover:brightness-110 sm:w-auto"
          >
            <Icon name="UserPlus" size={16} />
            Add member
          </button>
          )}
        </div>

        {!fullRights && ownersFailed && (
          <div className="mb-5 flex flex-col gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 sm:flex-row sm:items-center sm:justify-between">
            <span className="inline-flex items-center gap-2">
              <Icon name="Lock" size={15} />
              Couldn't check which members are owners, so editing is locked for now.
            </span>
            <button
              type="button"
              onClick={() => refetchOwners()}
              className="inline-flex items-center gap-1.5 self-start rounded-lg border border-amber-300 px-3 py-1 text-xs font-semibold hover:bg-amber-100 sm:self-auto"
            >
              <Icon name="RefreshCw" size={12} />
              Retry
            </button>
          </div>
        )}

        {/* Stats — double as the status filter. Only when status is known. */}
        {statusKnown && (
        <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard
            label="All members"
            glow="#6366F1"
            value={counts.all}
            icon="Users"
            tone="bg-indigo-50/70 text-indigo-600 dark:text-indigo-300"
            active={filter === "all"}
            onClick={() => setFilter("all")}
          />
          <StatCard
            label="Active"
            glow="#10B981"
            value={counts.active}
            icon="UserCheck"
            tone="bg-emerald-50/70 text-emerald-600 dark:text-emerald-300"
            active={filter === "active"}
            onClick={() => setFilter("active")}
          />
          <StatCard
            label="Paused"
            glow="#F59E0B"
            value={counts.paused}
            icon="PauseCircle"
            tone="bg-amber-50/70 text-amber-600 dark:text-amber-300"
            active={filter === "paused"}
            onClick={() => setFilter("paused")}
          />
          <StatCard
            label="Deactivated"
            glow="#64748B"
            value={counts.deactivated}
            icon="UserX"
            tone="bg-slate-100/70 text-slate-600"
            active={filter === "deactivated"}
            onClick={() => setFilter("deactivated")}
          />
        </div>
        )}

        <section className="rounded-2xl border border-border bg-card shadow-[0_1px_2px_rgba(16,24,40,.04),0_2px_8px_rgba(16,24,40,.05)]">
          {/* Toolbar */}
          <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex w-full flex-col gap-3 sm:flex-row sm:items-center lg:w-auto">
            <div className="relative w-full sm:max-w-xs">
              <Icon
                name="Search"
                size={15}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, username, email, mobile"
                className="w-full rounded-lg border border-input bg-background py-2 pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>
            {/* Team filter — admins only; an owner has a single team.
                The app's searchable Select: hundreds of teams are unusable
                in a plain <select>. */}
            {admin && teamOptions.length > 0 && (
              <div className="w-full sm:w-64">
                <Select
                  aria-label="Filter by team"
                  options={teamOptions}
                  value={teamFilter}
                  onChange={(v) => setTeamFilter(v || "")}
                  placeholder="All teams"
                  searchable
                  clearable
                  loading={teamLoading}
                  dropdownClassName="sm:min-w-[22rem]"
                />
              </div>
            )}
            </div>
            {/* Segmented control. One track, the selected option lifted onto
                it — reads as "pick one of these" in a way four loose pills
                did not. Each option carries its status colour as a dot, so it
                matches the badges in the rows below.
                Scrolls sideways on a phone rather than wrapping: wrapping
                left "Deactivated" stranded alone on a second line. */}
            {statusKnown && (
            <div className="-mx-1 max-w-full overflow-x-auto px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <div
                role="group"
                aria-label="Filter by status"
                className="inline-flex flex-nowrap items-center gap-1 rounded-xl border border-border bg-muted/50 p-1"
              >
                {FILTERS.map((f) => {
                  const selected = filter === f.key;
                  return (
                    <button
                      key={f.key}
                      type="button"
                      onClick={() => setFilter(f.key)}
                      aria-pressed={selected}
                      className={`inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition-all duration-200 ${
                        selected
                          ? "bg-card text-foreground shadow-[0_1px_3px_rgba(16,24,40,.12)] ring-1 ring-border"
                          : "text-muted-foreground hover:bg-card/60 hover:text-foreground"
                      }`}
                    >
                      <span className={`h-1.5 w-1.5 rounded-full ${f.dot}`} />
                      {f.label}
                      <span
                        className={`min-w-[1.25rem] rounded-md px-1.5 py-0.5 text-center text-[10px] font-bold tabular-nums ${
                          selected ? f.chip : "bg-muted text-muted-foreground"
                        }`}
                      >
                        {counts[f.key]}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
            )}
          </div>

          {/* Body */}
          {isLoading ? (
            <div className="space-y-3 p-4">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="flex items-center gap-3">
                  <div className="h-10 w-10 animate-pulse rounded-full bg-muted" />
                  <div className="flex-1 space-y-2">
                    <div className="h-3 w-40 animate-pulse rounded bg-muted" />
                    <div className="h-3 w-64 animate-pulse rounded bg-muted" />
                  </div>
                </div>
              ))}
            </div>
          ) : isError ? (
            /* A failure must not look like an empty team — "you have no
               members" and "we couldn't ask" are different situations. */
            <div className="flex flex-col items-center gap-3 py-14 text-center">
              <span className="grid h-12 w-12 place-items-center rounded-2xl bg-red-50">
                <Icon name="AlertCircle" size={22} className="text-red-500" />
              </span>
              <div>
                <p className="text-sm font-semibold text-foreground">
                  Could not load your team
                </p>
                <p className="mt-0.5 max-w-sm text-xs text-muted-foreground">
                  {error?.message || "The request failed."}
                </p>
              </div>
              <button
                type="button"
                onClick={() => refetch()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-foreground transition-colors hover:bg-muted"
              >
                <Icon name="RefreshCw" size={13} />
                Retry
              </button>
            </div>
          ) : members.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-14 text-center">
              <span className="grid h-12 w-12 place-items-center rounded-2xl bg-muted">
                <Icon name="Users" size={22} className="text-muted-foreground" />
              </span>
              <p className="text-sm font-semibold text-foreground">No team members yet</p>
              <p className="max-w-xs text-xs text-muted-foreground">
                {fullRights
                  ? "Add your first member and their CRM login is created straight away."
                  : "Nobody from your team is listed here yet."}
              </p>
              {fullRights && (
              <button
                type="button"
                onClick={openAdd}
                className="linearbg-1 mt-1 inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold text-white"
              >
                <Icon name="UserPlus" size={14} />
                Add member
              </button>
              )}
            </div>
          ) : visible.length === 0 ? (
            <div className="py-12 text-center text-sm text-muted-foreground">
              No members match these filters.
            </div>
          ) : (
            <>
              {/* Desktop table */}
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                      <th className="px-4 py-3">
                        <span className="inline-flex items-center gap-1.5">
                          <Icon name="Users" size={13} className="shrink-0 opacity-70" />
                          Member
                        </span>
                      </th>
                      <th className="px-4 py-3">
                        <span className="inline-flex items-center gap-1.5">
                          <Icon name="Contact" size={13} className="shrink-0 opacity-70" />
                          Contact
                        </span>
                      </th>
                      <th className="px-4 py-3">
                        <span className="inline-flex items-center gap-1.5">
                          <Icon name="Target" size={13} className="shrink-0 opacity-70" />
                          Lead allocation
                        </span>
                      </th>
                      <th className="px-4 py-3">
                        <span className="inline-flex items-center gap-1.5">
                          <Icon name="ShieldCheck" size={13} className="shrink-0 opacity-70" />
                          Status
                        </span>
                      </th>
                      <th className="w-14 px-4 py-3 text-right" aria-label="Actions" />
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map((m) => {
                      const status = memberStatus(m);
                      const editable = canEditMember(m);
                      return (
                        <tr
                          key={m.id}
                          onClick={() => openEdit(m)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              openEdit(m);
                            }
                          }}
                          tabIndex={editable ? 0 : -1}
                          className={`${editable ? "cursor-pointer" : "cursor-default"} border-b border-border/60 transition-colors last:border-0 hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none ${
                            status === "deactivated" ? "opacity-60" : ""
                          }`}
                        >
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-3">
                              <span
                                className={`grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gradient-to-br text-[11px] font-bold text-white shadow-sm ${avatarTone(m.id)}`}
                              >
                                {initialsOf(m.name)}
                              </span>
                              <div className="min-w-0">
                                <p className="flex min-w-0 items-center gap-2">
                                  <span className="truncate font-semibold text-foreground">{m.name}</span>
                                  {!fullRights && isOwnerRow(m) && <LockedBadge />}
                                </p>
                                <p className="truncate text-xs text-muted-foreground">
                                  {m.loginName || "—"}
                                </p>
                              </div>
                            </div>
                          </td>
                          {/* Contact. Desktop keeps the values visible (there is
                              room, and you cannot tap-to-call from a desk), with
                              the same icons the phone cards use. The links stop
                              their click so it does not ALSO open the drawer. */}
                          <td className="px-4 py-3">
                            <div className="space-y-1">
                              {m.email ? (
                                <a
                                  href={`mailto:${m.email}`}
                                  onClick={(e) => e.stopPropagation()}
                                  className="flex min-w-0 items-center gap-2 text-foreground hover:text-[#AC2334]"
                                >
                                  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-md bg-violet-50 text-violet-600 dark:text-violet-300">
                                    <Icon name="Mail" size={13} />
                                  </span>
                                  <span className="truncate">{m.email}</span>
                                </a>
                              ) : (
                                <span className="text-muted-foreground">—</span>
                              )}
                              {m.mobile && (
                                <a
                                  href={`tel:${String(m.mobile).replace(/[^\d+]/g, "")}`}
                                  onClick={(e) => e.stopPropagation()}
                                  className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground hover:text-[#AC2334]"
                                >
                                  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-md bg-sky-50 text-sky-600 dark:text-sky-300">
                                    <Icon name="Phone" size={13} />
                                  </span>
                                  <span className="truncate tabular-nums">{formatMobile(m.mobile)}</span>
                                </a>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <LeadToggle
                              member={m}
                              pending={isToggling(m.id)}
                              onToggle={handleLeadToggle}
                              readOnly={!editable}
                            />
                          </td>
                          <td className="px-4 py-3">
                            <StatusPill status={status} />
                          </td>
                          <td className="px-4 py-3 text-right">
                            {editable ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openEdit(m);
                              }}
                              aria-label={`Edit ${m.name}`}
                              title="Edit"
                              className="inline-grid h-8 w-8 place-items-center rounded-lg bg-[#AC2334]/10 text-[#AC2334] transition-colors hover:bg-[#AC2334]/20"
                            >
                              <Icon name="Pencil" size={14} />
                            </button>
                            ) : (
                              <span
                                title={isOwnerRow(m) ? "Managers can't edit an owner" : "Locked"}
                                className="inline-grid h-8 w-8 place-items-center rounded-lg bg-muted text-muted-foreground"
                              >
                                <Icon name="Lock" size={14} />
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile cards.
                  One card per person with room for the whole name. The old
                  single-line row put name, status pill and switch side by
                  side, so on a 390px phone the name truncated to "akhilTest…"
                  and the mobile number was cut off.

                  Two rows:
                    header  — avatar, full name, @username, status (opens edit)
                    actions — Leads switch · call · email · edit

                  Everything interactive is a SIBLING, never nested: the header
                  is a button, the contact lines are links, the switch is its
                  own control. A link or switch inside a button is invalid HTML
                  and makes each tap unreliable. */}
              <ul className="space-y-3 p-3 md:hidden">
                {visible.map((m) => {
                  const status = memberStatus(m);
                  const editable = canEditMember(m);
                  return (
                    <li
                      key={m.id}
                      className={`relative overflow-hidden rounded-2xl border border-border bg-card shadow-[0_1px_2px_rgba(16,24,40,.04),0_2px_8px_rgba(16,24,40,.05)] ${
                        status === "deactivated" ? "opacity-70" : ""
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`absolute inset-y-0 left-0 w-1 ${STATUS_STRIPE[status]}`}
                      />

                      {/* Header — opens the edit drawer */}
                      <button
                        type="button"
                        onClick={() => openEdit(m)}
                        disabled={!editable}
                        className="flex w-full items-center gap-3 px-4 py-3 pl-5 text-left transition-colors active:bg-muted/40"
                      >
                        <span
                          className={`grid h-10 w-10 shrink-0 place-items-center rounded-full bg-gradient-to-br text-sm font-bold text-white shadow-sm ${avatarTone(m.id)}`}
                        >
                          {initialsOf(m.name)}
                        </span>
                        <span className="min-w-0 flex-1">
                          {/* Wraps rather than truncates — the name is the
                              one thing on the card that must be readable. */}
                          <span className="block break-words text-[15px] font-semibold leading-snug text-foreground">
                            {m.name}
                          </span>
                          <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                            @{m.loginName || "—"}
                          </span>
                          {!fullRights && isOwnerRow(m) && (
                            <span className="mt-1 block">
                              <LockedBadge />
                            </span>
                          )}
                        </span>
                        <span className="shrink-0">
                          <StatusPill status={status} />
                        </span>
                      </button>

                      {/* Action row — one line instead of three. The email and
                          number are no longer spelled out on every card: they
                          are what you ACT on from a phone (call, write), so
                          they become buttons, and the full value sits in each
                          button's label for screen readers and long-press. */}
                      <div className="flex items-center justify-between gap-2 border-t border-border bg-muted/30 px-3 py-2 pl-5">
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="text-xs font-medium text-muted-foreground">Leads</span>
                          <LeadToggle
                            member={m}
                            pending={isToggling(m.id)}
                            onToggle={handleLeadToggle}
                            readOnly={!editable}
                          />
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          {/* A missing number or email shows a DISABLED button
                              rather than none, so the three actions sit in the
                              same place on every card and the eye can find
                              them without reading. */}
                          {m.mobile ? (
                            <a
                              href={`tel:${String(m.mobile).replace(/[^\d+]/g, "")}`}
                              aria-label={`Call ${m.name} on ${formatMobile(m.mobile)}`}
                              title={formatMobile(m.mobile)}
                              className="grid h-9 w-9 place-items-center rounded-xl bg-sky-50 text-sky-600 transition-colors active:bg-sky-100 dark:text-sky-300"
                            >
                              <Icon name="Phone" size={16} />
                            </a>
                          ) : (
                            <span
                              aria-hidden="true"
                              className="grid h-9 w-9 place-items-center rounded-xl bg-muted text-muted-foreground/40"
                            >
                              <Icon name="Phone" size={16} />
                            </span>
                          )}
                          {m.email ? (
                            <a
                              href={`mailto:${m.email}`}
                              aria-label={`Email ${m.name} at ${m.email}`}
                              title={m.email}
                              className="grid h-9 w-9 place-items-center rounded-xl bg-violet-50 text-violet-600 transition-colors active:bg-violet-100 dark:text-violet-300"
                            >
                              <Icon name="Mail" size={16} />
                            </a>
                          ) : (
                            <span
                              aria-hidden="true"
                              className="grid h-9 w-9 place-items-center rounded-xl bg-muted text-muted-foreground/40"
                            >
                              <Icon name="Mail" size={16} />
                            </span>
                          )}
                          {editable ? (
                          <button
                            type="button"
                            onClick={() => openEdit(m)}
                            aria-label={`Edit ${m.name}`}
                            title="Edit"
                            className="grid h-9 w-9 place-items-center rounded-xl bg-[#AC2334]/10 text-[#AC2334] transition-colors active:bg-[#AC2334]/20"
                          >
                            <Icon name="Pencil" size={15} />
                          </button>
                          ) : (
                            <span
                              aria-label="Locked"
                              className="grid h-9 w-9 place-items-center rounded-xl bg-muted text-muted-foreground"
                            >
                              <Icon name="Lock" size={15} />
                            </span>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </>
          )}

          {/* The list is one page of up to 200. Say so if a team ever outgrows
              it, rather than silently showing part of it as if it were all. */}
          {!isLoading && !isError && total > members.length && (
            <p className="border-t border-border px-4 py-2 text-[11px] text-amber-700">
              Showing the first {members.length} of {total} members.
            </p>
          )}
          {isFetching && !isLoading && (
            <p className="border-t border-border px-4 py-2 text-[11px] text-muted-foreground">
              Refreshing…
            </p>
          )}
        </section>
      </div>

      <MemberDrawer
        isOpen={drawer.open}
        member={drawer.member}
        onClose={closeDrawer}
        onSubmit={handleSubmit}
      />
    </main>
  );
};

export default TeamMembers;
