import React, { useEffect, useMemo, useRef, useState } from "react";
import Icon from "../../../components/AppIcon";
import {
  buildMembers,
  planSplit,
  serializeConfiguration,
} from "../utils/distribution";

/**
 * Who on this campaign receives leads, and how many each.
 *
 * Lives in the campaign drawer because that is where the data lives — the
 * fields it edits (collaboratorsIds, configuration, enableConfiguration) all
 * belong to the campaign record. A copy of this in Settings would mean two
 * screens writing the same three fields, which is how they end up disagreeing.
 *
 * EVERY CHANGE IS A DRAFT UNTIL SAVE. Toggling someone off, retyping a count
 * and switching mode all edit local state only; one PUT goes out when Save is
 * pressed, carrying just the three distribution fields.
 *
 * Batched rather than saved per action on purpose: setting up a campaign means
 * several changes in a row, and firing a request per keystroke-equivalent both
 * hammers the gateway and leaves the campaign in half-applied states if one
 * call fails. One save is also one thing to undo — Discard puts everything
 * back to what the server holds.
 *
 * A paused member keeps their `configuration` line even though they are out of
 * `collaboratorsIds`. The backend ignores an orphan line — they are not a
 * collaborator, so they receive nothing — but their number is still there when
 * they come back, instead of silently resetting to the default.
 */

// Same derivation as the dashboard KPIs and the Team Performance tiles, so
// every stat row in the app shares one visual language.
const hexToRgba = (hex = "#3B82F6", a = 1) => {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const n = parseInt(full, 16);
  // eslint-disable-next-line no-bitwise
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
};

const COLORS = [
  "#2563EB", "#C2410C", "#0D9488", "#7C3AED",
  "#BE185D", "#0369A1", "#B45309", "#4338CA",
];

const colorFor = (id = "") => {
  let h = 0;
  for (let i = 0; i < id.length; i += 1) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return COLORS[h % COLORS.length];
};

const initials = (name = "") =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || "")
    .join("") || "?";

/**
 * Section heading with a tinted icon tile, matching the drawer's other cards.
 *
 * The SUBTITLE IS A SIBLING of the title, not nested under it, so it wraps to
 * its own full-width line. Nested, it shared the row with the action button
 * and was squeezed into whatever width that left — on a phone "Everyone
 * active shares the day equally…" came out four words tall beside the Add
 * Member button.
 *
 * `w-full` plus the parent's flex-wrap is what moves it down; the icon,
 * title and action keep the first line to themselves.
 */
const SectionTitle = ({ icon, title, subtitle, action }) => (
  <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#AC2334]/10 text-[#AC2334]">
      <Icon name={icon} size={17} />
    </span>
    <h3 className="min-w-0 flex-1 self-center text-base font-semibold text-foreground">
      {title}
    </h3>
    {action}
    {subtitle && (
      <p className="w-full text-xs leading-relaxed text-muted-foreground">
        {subtitle}
      </p>
    )}
  </div>
);

const ModeCard = ({ active, title, body, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    aria-pressed={active}
    className={`flex-1 rounded-xl border p-4 text-left transition-all ${
      active
        ? "border-[#AC2334] bg-[#AC2334]/[0.04] shadow-sm"
        : "border-border bg-card hover:border-border/80 hover:bg-muted/30"
    }`}
  >
    <span className="flex items-center gap-2">
      <span
        className={`grid h-4 w-4 shrink-0 place-items-center rounded-full border-2 ${
          active ? "border-[#AC2334]" : "border-muted-foreground/40"
        }`}
      >
        {active && <span className="h-2 w-2 rounded-full bg-[#AC2334]" />}
      </span>
      <span className="text-sm font-semibold text-foreground">{title}</span>
    </span>
    <span className="mt-1.5 block text-xs leading-relaxed text-muted-foreground">
      {body}
    </span>
  </button>
);

/**
 * Members -> stored "id:name:count" rows, PRESERVING "Auto".
 * (Shared with the project drawer's save, which merges against stored rows.)
 *
 * A member with no fixed number is Auto, and the stored format has no way to
 * say so: Auto is expressed by having no row at all. That is why `setCount`
 * drops a row when the box is blanked, and why `buildMembers` reads a missing
 * row back as `count: null`.
 *
 * Every handler below used to build its rows with `count: m.count ?? 1`, which
 * pinned every OTHER Auto member to a fixed 1 lead a day the moment anyone
 * added, paused, removed or renumbered somebody. Nothing in the UI changed at
 * that moment, so the only visible symptom was people's lead volume quietly
 * shifting later.
 *
 * Rows for members who ARE on a fixed number are kept exactly as they are.
 */
const toRows = (list = []) =>
  list
    .filter((m) => m?.id && m.count != null)
    .map((m) => ({ id: m.id, name: m.name, count: m.count }));

const LeadDistributionPanel = ({ deal, onUpdate, users = [] }) => {
  const [adding, setAdding] = useState(false);
  const [memberQuery, setMemberQuery] = useState("");
  const [saving, setSaving] = useState(false);
  // Planning input only — never persisted. It answers "if N leads arrive
  // today, who gets them", which is a question about the future, not a
  // property of the campaign.
  const [expected, setExpected] = useState(10);

  // Local mirror so a toggle feels instant; the PUT follows behind it.
  const [local, setLocal] = useState(() => ({
    collaboratorsIds: Array.isArray(deal?.collaboratorsIds) ? deal.collaboratorsIds : [],
    configuration: deal?.configuration || "",
    enableConfiguration: !!deal?.enableConfiguration,
  }));

  const members = useMemo(
    () =>
      buildMembers({
        collaboratorsIds: local.collaboratorsIds,
        collaboratorsNames: deal?.collaboratorsNames,
        configuration: local.configuration,
      }),
    [local.collaboratorsIds, local.configuration, deal?.collaboratorsNames],
  );

  const equalMode = !local.enableConfiguration;
  const split = useMemo(
    () => planSplit(members, expected, equalMode),
    [members, expected, equalMode],
  );

  const paused = members.filter((m) => m.paused);
  const activeCount = members.length - paused.length;

  /**
   * Has the USER changed anything?
   *
   * This exists because `dirty` cannot answer that question. Dirty means
   * "local differs from server", and that is also true for a moment when the
   * drawer first opens: the list row carries no collaboratorsIds, so the
   * draft seeds empty, and the full record arrives a beat later with the real
   * ids. At that instant dirty flips true through no action of the user's —
   * and the sync effect below, which skips while dirty, would then never run.
   *
   * That is the bug where every member read "Paused" on first open and was
   * correct on the second: the second open reseeded from a deal that was by
   * then complete.
   *
   * A ref rather than state: it must not trigger a render of its own, and the
   * effect has to read the value at the moment it runs.
   */
  const touched = useRef(false);

  // Draft edit. Nothing leaves the browser until Save.
  const save = (patch) => {
    touched.current = true;
    setLocal((prev) => ({ ...prev, ...patch }));
  };

  // What the server currently holds, for the dirty check and for Discard.
  const serverState = useMemo(
    () => ({
      collaboratorsIds: Array.isArray(deal?.collaboratorsIds)
        ? deal.collaboratorsIds
        : [],
      configuration: deal?.configuration || "",
      enableConfiguration: !!deal?.enableConfiguration,
    }),
    [deal?.collaboratorsIds, deal?.configuration, deal?.enableConfiguration],
  );

  const dirty =
    local.enableConfiguration !== serverState.enableConfiguration ||
    local.configuration !== serverState.configuration ||
    local.collaboratorsIds.join("|") !== serverState.collaboratorsIds.join("|");

  const handleSave = async () => {
    if (!dirty || !deal?.id || typeof onUpdate !== "function") return;
    try {
      setSaving(true);
      // Only the three distribution fields. EspoCRM treats PUT as a partial
      // update, so nothing else on the campaign is touched.
      await onUpdate(deal.id, {
        collaboratorsIds: local.collaboratorsIds,
        configuration: local.configuration,
        enableConfiguration: local.enableConfiguration,
      });
      // Saved: the draft is the server's now, so following it again is right.
      // Only reached when the PUT actually succeeded — `onUpdate` rejects on
      // failure, which is what keeps the draft marked dirty so the Save
      // button stays available instead of pretending the work is stored.
      touched.current = false;
    } catch (err) {
      // The page-level handler owns the error message (it knows whether this
      // was a create or an update); logging here keeps that from being
      // duplicated. Swallowed deliberately: `touched` above is already
      // skipped, so the draft survives for another attempt.
      console.error("Saving lead distribution failed", err);
    } finally {
      setSaving(false);
    }
  };

  const handleDiscard = () => {
    touched.current = false;
    setLocal(serverState);
  };

  /**
   * Follow the server when the draft is clean.
   *
   * The drawer now opens from the list row and the full record arrives a
   * moment later, so `deal` changes under this component after mount. The
   * draft is seeded once in useState, which would have left it holding the
   * partial row — and a Save would then have written those stale values back.
   *
   * Only while NOT dirty: if someone has started editing, their work outranks
   * a background refresh.
   */
  useEffect(() => {
    if (touched.current) return;
    setLocal(serverState);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverState]);

  // A different project is a different draft. Without this the previous
  // project's "the user edited something" verdict would suppress the sync
  // for the next one.
  useEffect(() => {
    touched.current = false;
  }, [deal?.id]);

  // Anyone active in the CRM who is not already on this campaign — the same
  // pool the Teams tab's collaborator picker draws from.
  const addable = useMemo(() => {
    const known = new Set(members.map((m) => m.id));
    // Matches the display name OR the login name: the list shows "Aarti" but
    // people search for "aarti_2", and vice versa.
    const q = memberQuery.trim().toLowerCase();
    return (users || [])
      .filter((u) => u?.id && !known.has(u.id) && u?.isActive !== false)
      .filter((u) => {
        if (!q) return true;
        return (
          (u.name || "").toLowerCase().includes(q) ||
          (u.userName || "").toLowerCase().includes(q)
        );
      })
      .sort((a, b) =>
        (a.name || a.userName || "").localeCompare(b.name || b.userName || ""),
      );
  }, [users, members, memberQuery]);

  // How many are addable before the search narrows them — so an empty result
  // can say "no match" rather than "everyone is already on this project",
  // which are different problems with different fixes.
  const addablePoolSize = useMemo(() => {
    const known = new Set(members.map((m) => m.id));
    return (users || []).filter(
      (u) => u?.id && !known.has(u.id) && u?.isActive !== false,
    ).length;
  }, [users, members]);

  /**
   * Add someone to the campaign.
   *
   * Exactly the existing operation: their id goes into collaboratorsIds. A
   * configuration row is written alongside it so a later switch to Custom
   * numbers has something to edit — the drawer's own picker does the same, via
   * the effect that keeps configurationItems in step with collaborators.
   */
  const addMember = (user) => {
    const name = user.name || user.userName || user.id;
    // Existing members keep their own mode (see toRows). The person being
    // added gets a fixed 1 so a later switch to Custom has something to edit,
    // which is the long-standing behaviour here.
    const rows = [...toRows(members), { id: user.id, name, count: 1 }];
    save({
      // Deduped on the way in as well, so adding someone already in the list
      // cannot create the duplicate that buildMembers now has to guard against.
      collaboratorsIds: [
        ...new Set([...local.collaboratorsIds, user.id].filter(Boolean)),
      ],
      configuration: serializeConfiguration(rows),
    });
    setAdding(false);
    setMemberQuery("");
  };

  const setMode = (custom) => save({ enableConfiguration: custom });

  const togglePaused = (member) => {
    const ids = local.collaboratorsIds;
    const next = member.paused
      ? [...ids, member.id]
      : ids.filter((id) => id !== member.id);

    // Pausing writes BOTH fields: the id leaves collaborators (so they stop
    // receiving) while their configuration line is written back (so their
    // number survives). Resuming only needs the id restored.
    if (member.paused) {
      save({ collaboratorsIds: next });
      return;
    }

    // The member being PAUSED must keep a row: once their id leaves
    // collaboratorsIds, that row is the only record that they belong to this
    // campaign at all. If they were on Auto there is no number to preserve,
    // so they are pinned at 1 — the stored format cannot express "paused and
    // Auto". Everyone else keeps their own mode.
    const rows = toRows(
      members.map((m) =>
        m.id === member.id ? { ...m, count: m.count ?? 1 } : m,
      ),
    );
    save({
      collaboratorsIds: next,
      configuration: serializeConfiguration(rows),
    });
  };

  const removeMember = (member) => {
    // Everyone else keeps their own mode — removing one person must not
    // renumber the rest.
    const rows = toRows(members.filter((m) => m.id !== member.id));
    save({
      collaboratorsIds: local.collaboratorsIds.filter((id) => id !== member.id),
      configuration: serializeConfiguration(rows),
    });
  };

  const setCount = (member, raw) => {
    const trimmed = String(raw).trim();
    // Blank means Auto — they share whatever the fixed numbers leave behind.
    // Dropping their row entirely is how "Auto" is expressed, since the stored
    // format has no way to say "no fixed number".
    // Only the edited member's count changes. Everyone else passes through
    // toRows, which leaves Auto members Auto instead of pinning them to 1.
    const rows = toRows(
      members.map((m) => {
        if (m.id !== member.id) return m;
        if (!trimmed) return { ...m, count: null }; // blank = Auto -> no row
        const n = parseInt(trimmed, 10);
        if (!Number.isFinite(n) || n < 1) return { ...m, count: null };
        return { ...m, count: n };
      }),
    );
    save({ configuration: serializeConfiguration(rows) });
  };

  const nextUp = split.find((m) => m.share > 0);

  // Every number here is already derived above — nothing new is fetched. The
  // row exists because the panel answers "who gets leads and how many", and
  // that answer was only readable by counting rows in the list below it.
  const stats = [
    {
      label: "Team members",
      value: members.length,
      icon: "Users",
      accent: "#6366F1",
    },
    {
      label: "Getting leads now",
      value: activeCount,
      icon: "UserCheck",
      accent: "#10B981",
    },
    {
      label: "On leave",
      value: paused.length,
      icon: "PauseCircle",
      accent: "#F59E0B",
    },
    {
      label: "Expected leads today",
      value: expected,
      icon: "TrendingUp",
      accent: "#8A1B29",
    },
  ];

  return (
    <div className="space-y-6 pb-20">
      {/* ------------------------------------------------ at a glance */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map((c) => {
          const tint = hexToRgba(c.accent, 0.12);
          const wash = hexToRgba(c.accent, 0.06);
          const glow = hexToRgba(c.accent, 0.35);

          return (
            <div
              key={c.label}
              style={{
                "--kpi-glow": glow,
                backgroundImage: `linear-gradient(135deg, ${wash} 0%, transparent 60%)`,
              }}
              className="group relative overflow-hidden rounded-2xl border border-border bg-card p-4 shadow-[0_1px_2px_rgba(16,24,40,.04)] transition-all duration-300 ease-premium hover:-translate-y-1 hover:shadow-[0_1px_2px_rgba(16,24,40,.04),0_20px_44px_-16px_var(--kpi-glow)] motion-reduce:transition-none motion-reduce:hover:translate-y-0"
            >
              <span
                className="mb-3 grid h-9 w-9 place-items-center rounded-xl transition-transform duration-300 ease-premium group-hover:scale-105 motion-reduce:transition-none"
                style={{ backgroundColor: tint }}
              >
                <Icon name={c.icon} size={17} color={c.accent} />
              </span>
              <p className="text-2xl font-bold leading-none tabular-nums tracking-tight text-foreground">
                {c.value}
              </p>
              <p className="mt-1.5 text-xs font-medium text-muted-foreground">
                {c.label}
              </p>
            </div>
          );
        })}
      </div>

      {/* ------------------------------------------------ mode */}
      <div className="rounded-xl border border-border bg-card p-5">
        <SectionTitle
          icon="Share2"
          title="How should leads be shared?"
          subtitle="Choose a distribution method to decide how leads are assigned to team members."
        />

        <div className="mt-4 flex flex-col gap-3 sm:flex-row">
          <ModeCard
            active={equalMode}
            title="Equal (Round robin)"
            body="Leads go one by one to each active member in turn. Everyone gets the same number."
            onClick={() => setMode(false)}
          />
          <ModeCard
            active={!equalMode}
            title="Custom numbers"
            body="Fix how many leads a day someone gets. Everyone else shares the rest equally."
            onClick={() => setMode(true)}
          />
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-border pt-4">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground">
            <Icon name="BarChart3" size={16} />
          </span>
          <span className="text-sm font-medium text-foreground">
            Expected leads per day
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setExpected((n) => Math.max(0, n - 1))}
              className="grid h-8 w-8 place-items-center rounded-lg border border-border text-muted-foreground hover:bg-muted"
              aria-label="Fewer leads"
            >
              <Icon name="Minus" size={14} />
            </button>
            <input
              value={expected}
              onChange={(e) =>
                setExpected(Math.max(0, parseInt(e.target.value, 10) || 0))
              }
              inputMode="numeric"
              className="h-8 w-16 rounded-lg border border-border bg-background text-center text-sm font-semibold tabular-nums text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
            />
            <button
              type="button"
              onClick={() => setExpected((n) => n + 1)}
              className="grid h-8 w-8 place-items-center rounded-lg border border-border text-muted-foreground hover:bg-muted"
              aria-label="More leads"
            >
              <Icon name="Plus" size={14} />
            </button>
          </div>
          <p className="text-xs text-muted-foreground">
            Used to plan the split. Not saved — if more leads come in, they keep
            rotating.
          </p>
        </div>
      </div>

      {/* ------------------------------------------------ members */}
      <div className="rounded-xl border border-border bg-card p-5">
        <SectionTitle
          icon="Users"
          title={`Team (${members.length})`}
          subtitle={
            equalMode
              ? "Everyone active shares the day equally. Switch to Custom numbers to fix someone's share."
              : "Type a number to fix someone's leads per day. Leave it blank for Auto: they share whatever is left, equally."
          }
          action={
            <button
              type="button"
              onClick={() => {
                // Fresh search each time the picker opens, so a previous
                // query cannot hide the person being looked for now.
                setMemberQuery("");
                setAdding((v) => !v);
              }}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#AC2334] px-3 py-1.5 text-sm font-semibold text-white transition-opacity hover:opacity-90"
            >
              <Icon name="Plus" size={15} />
              Add Member
            </button>
          }
        />

        {/* Adding someone here is the SAME operation as the collaborator
            picker on the Teams tab — their id goes into collaboratorsIds.
            Only the UI is new; nothing about how membership works changed. */}
        {adding && (
          <div className="mt-4 rounded-xl border border-border bg-muted/30 p-3">
            {addablePoolSize === 0 ? (
              <p className="text-sm italic text-muted-foreground">
                Everyone available is already on this project.
              </p>
            ) : (
              <>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Add to this project
                </p>

                {/* Search. The pool is every active user in the CRM, which on
                    this account runs to dozens — scrolling a list that long to
                    find one name is the slowest part of adding someone. */}
                <div className="relative mb-2">
                  <Icon
                    name="Search"
                    size={15}
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
                  />
                  <input
                    value={memberQuery}
                    onChange={(e) => setMemberQuery(e.target.value)}
                    placeholder="Search name or username…"
                    autoFocus
                    className="h-10 w-full rounded-lg border border-border bg-background pl-9 pr-9 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
                  />
                  {memberQuery && (
                    <button
                      type="button"
                      onClick={() => setMemberQuery("")}
                      aria-label="Clear search"
                      className="absolute right-2 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    >
                      <Icon name="X" size={13} />
                    </button>
                  )}
                </div>

                {addable.length === 0 && (
                  <p className="px-2 py-3 text-sm italic text-muted-foreground">
                    No one matches “{memberQuery}”.
                  </p>
                )}

                <div className="max-h-48 space-y-1 overflow-y-auto">
                  {addable.map((u) => (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => addMember(u)}
                      // A clear hover surface: these rows sit on a tinted
                      // panel, so hovering to white alone was almost
                      // indistinguishable from not hovering, and you could not
                      // tell which name you were about to add.
                      className="flex w-full items-center gap-2 rounded-lg border border-transparent px-2 py-2 text-left text-sm text-foreground transition-colors hover:border-[#AC2334]/25 hover:bg-[#AC2334]/[0.07] hover:text-[#AC2334]"
                    >
                      <span
                        className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-[10px] font-bold text-white"
                        style={{ background: colorFor(u.id) }}
                      >
                        {initials(u.name || u.userName || "")}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-left">
                        {u.name || u.userName}
                      </span>
                      {u.userName && u.name && u.userName !== u.name && (
                        <span className="shrink-0 text-xs text-muted-foreground">
                          @{u.userName}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        {/* Column headings. Without them the number box and the toggle are two
            unlabelled controls — a reader cannot tell what either one does, or
            that the greyed box is greyed because Round robin is on. */}
        {/* Column headings belong to the TABLE layout, so they are hidden
            below sm. On a phone the row stacks and the headings had nothing to
            sit over — "MEMBER" and "LEADS/DAY" collided into one word. */}
        {members.length > 0 && (
          <div className="mt-4 hidden items-center gap-3 border-b border-border pb-2 sm:flex">
            <span className="w-9 shrink-0" />
            <span className="min-w-0 flex-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              Member
            </span>
            <span className="w-20 shrink-0 text-center text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              Leads/day
            </span>
            <span className="w-[104px] shrink-0 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              Status
            </span>
            <span className="w-9 shrink-0" />
          </div>
        )}

        {members.length === 0 ? (
          <p className="mt-4 text-sm italic text-muted-foreground">
            No collaborators on this project yet. Add them under Teams /
            Collaborators.
          </p>
        ) : (
          <div className="divide-y divide-border">
            {members.map((m) => (
              /* TWO LINES ON A PHONE, one row from sm.
                 Five fixed-width controls do not fit 360px: the name was
                 truncated to "A..", its sub-line wrapped to two, and the
                 numbers crowded the toggle. Below sm the avatar and name take
                 the first line and the controls the second, where they have
                 room to be tapped. */
              <div
                key={m.id}
                className={`flex flex-col gap-3 py-3.5 sm:flex-row sm:flex-wrap sm:items-center ${
                  m.paused ? "opacity-60" : ""
                }`}
              >
                <div className="flex min-w-0 items-center gap-3 sm:contents">
                <span
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-xs font-bold text-white"
                  style={{ background: colorFor(m.id) }}
                >
                  {initials(m.name)}
                </span>

                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-foreground">
                    {m.name}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {m.paused
                      ? "Paused — not receiving leads"
                      : m.count != null
                        ? `${m.count} a day`
                        : "Auto"}
                  </p>
                </div>
                </div>

                {/* The controls share the second line, pushed apart so the
                    delete button is not next to the toggle by accident. */}
                <div className="flex items-center gap-3 sm:contents">
                <input
                  /* UNCONTROLLED (defaultValue) so typing is never fought by
                     a re-render mid-edit — the value is committed on blur.
                     The trade-off is that React will not re-sync it when the
                     count changes from OUTSIDE the box, so discarding a draft
                     left the old typed number sitting there, disagreeing with
                     the value actually stored.

                     Keying on the count remounts the input whenever the
                     stored value changes, which re-reads defaultValue. It
                     cannot interrupt typing: the count only changes once the
                     edit has been committed, or when the draft is reset. */
                  key={`${m.id}:${m.count ?? ""}`}
                  defaultValue={m.count ?? ""}
                  onBlur={(e) => setCount(m, e.target.value)}
                  placeholder="Auto"
                  inputMode="numeric"
                  disabled={equalMode || m.paused}
                  title={
                    equalMode
                      ? "Switch to Custom numbers to set a fixed share"
                      : "Leads per day. Blank = Auto"
                  }
                  className="h-9 w-20 shrink-0 rounded-lg border border-border bg-background px-2 text-center text-sm tabular-nums text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-60"
                />

                {/* Toggle plus the word for its state. The switch alone was
                    almost invisible when off — a pale ring with no label — so
                    nobody could tell it was a control, let alone which way it
                    was set. */}
                <span className="flex flex-1 items-center gap-2 sm:w-[104px] sm:flex-none sm:shrink-0">
                  <button
                    type="button"
                    onClick={() => togglePaused(m)}
                    role="switch"
                    aria-checked={m.paused}
                    aria-label={`${m.paused ? "Resume" : "Pause"} ${m.name}`}
                    title={
                      m.paused
                        ? "Resume — start sending leads again"
                        : "Pause — stop sending leads while they are away"
                    }
                    className={`relative h-6 w-11 shrink-0 rounded-full border transition-colors ${
                      m.paused
                        ? "border-[#C2410C] bg-[#C2410C]"
                        : "border-emerald-600 bg-emerald-500"
                    }`}
                  >
                    <span
                      className={`absolute top-[2px] h-[18px] w-[18px] rounded-full bg-card shadow transition-transform ${
                        m.paused ? "translate-x-[22px]" : "translate-x-[2px]"
                      }`}
                    />
                  </button>
                  <span
                    className={`text-xs font-semibold ${
                      m.paused ? "text-[#C2410C]" : "text-emerald-700 dark:text-emerald-300"
                    }`}
                  >
                    {m.paused ? "Paused" : "Active"}
                  </span>
                </span>

                <button
                  type="button"
                  onClick={() => removeMember(m)}
                  title="Remove from this project"
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-border text-muted-foreground transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 dark:hover:text-rose-300"
                >
                  <Icon name="Trash2" size={15} />
                </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ------------------------------------------------ save bar
          Sticky, and only present while there is something to save. A bar that
          is always there gets ignored; one that appears the moment you change
          something is the reminder that the change has not landed yet. */}
      {dirty && (
        <div className="sticky bottom-0 -mx-1 flex flex-wrap items-center gap-3 rounded-xl border border-[#AC2334]/30 bg-[#AC2334]/[0.04] px-4 py-3 backdrop-blur">
          <Icon name="AlertCircle" size={16} className="shrink-0 text-[#AC2334]" />
          <p className="min-w-0 flex-1 text-sm text-foreground">
            You have unsaved distribution changes.
          </p>
          <button
            type="button"
            onClick={handleDiscard}
            disabled={saving}
            className="rounded-lg border border-border bg-card px-3 py-1.5 text-sm font-medium text-foreground transition-colors hover:bg-muted disabled:opacity-50"
          >
            Discard
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="rounded-lg bg-[#AC2334] px-4 py-1.5 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {saving ? "Saving…" : "Save changes"}
          </button>
        </div>
      )}

      {/* ------------------------------------------------ plan */}
      <div className="rounded-xl border border-border bg-card p-5">
        <SectionTitle
          icon="PieChart"
          title="Today's split"
          subtitle={`Based on ${expected} lead${expected === 1 ? "" : "s"} today. A plan, not a record — the CRM does not store who received what on a given day.`}
        />

        {split.some((m) => m.share > 0) ? (
          <>
            <div className="mt-4 flex h-2.5 overflow-hidden rounded-full bg-muted">
              {split
                .filter((m) => m.share > 0)
                .map((m) => (
                  <span
                    key={m.id}
                    style={{
                      width: `${(m.share / expected) * 100}%`,
                      background: colorFor(m.id),
                    }}
                    title={`${m.name}: ${m.share}`}
                  />
                ))}
            </div>

            <div className="mt-4 space-y-2">
              {split.map((m) => (
                <div key={m.id} className="flex items-center gap-2 text-sm">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ background: colorFor(m.id) }}
                  />
                  <span className="min-w-0 flex-1 truncate text-foreground">
                    {m.name}{" "}
                    <span className="text-muted-foreground">
                      {m.auto ? "auto" : "fixed"}
                    </span>
                  </span>
                  <span className="font-semibold tabular-nums text-foreground">
                    {m.share}
                  </span>
                </div>
              ))}
            </div>
          </>
        ) : (
          <p className="mt-4 text-sm italic text-muted-foreground">
            Nobody is set to receive leads on this project.
          </p>
        )}

        {paused.length > 0 && (
          <p className="mt-4 border-t border-border pt-3 text-xs text-muted-foreground">
            <span className="font-medium text-foreground">
              Paused: {paused.map((m) => m.name).join(", ")}.
            </span>{" "}
            Their share goes to the rest of the team.
          </p>
        )}

        {nextUp && activeCount > 0 && (
          <div className="mt-4 flex items-center gap-2 border-t border-border pt-3">
            <span
              className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[11px] font-bold text-white"
              style={{ background: colorFor(nextUp.id) }}
            >
              {initials(nextUp.name)}
            </span>
            <span className="text-sm text-muted-foreground">
              Next lead goes to{" "}
              <span className="font-semibold text-foreground">
                {nextUp.name}
              </span>
            </span>
          </div>
        )}
      </div>
    </div>
  );
};

export default LeadDistributionPanel;
