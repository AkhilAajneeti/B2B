import React, { useEffect, useState } from "react";
import Icon from "../../../components/AppIcon";
import Button from "../../../components/ui/Button";
import Select from "../../../components/ui/Select";
import Input from "components/ui/Input";
import toast from "react-hot-toast";
import ReactSelect from "react-select";
import { fetchUser } from "services/user.service";
import { fetchTeam, fetchTeamUser } from "services/team.service";
import makeAnimated from "react-select/animated";
import { toEspoDateTime as toEspoDateTimeUtc } from "../../pipeline/utils/dateHelpers";
import { isAdminOrManager, isSupAdmin, isMaskedUser } from "../../../utils/permission.js";
import LeadDistributionPanel from "./LeadDistributionPanel";
import {
  parseConfiguration,
  serializeConfiguration,
} from "../utils/distribution";

/**
 * Read-only field in the overview grid: a small muted icon + label above the
 * value. Value markup varies per field (links, dates, plain text), so it comes
 * in as children rather than a prop.
 */
/**
 * Read-only field, as a tinted card.
 *
 * The accent is decoration: it makes a two-column grid of fields scannable by
 * position and colour instead of by reading every label. Each card still names
 * itself in words, so nothing depends on telling rose from violet.
 */
const FIELD_TONES = {
  rose: "bg-rose-50/70 text-rose-600 dark:text-rose-300",
  violet: "bg-violet-50/70 text-violet-600 dark:text-violet-300",
  sky: "bg-sky-50/70 text-sky-600 dark:text-sky-300",
  amber: "bg-amber-50/70 text-amber-600 dark:text-amber-300",
  emerald: "bg-emerald-50/70 text-emerald-600 dark:text-emerald-300",
  slate: "bg-slate-100/70 text-slate-600",
};

const initialsOf = (name = "") =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0] || "")
    .join("")
    .toUpperCase() || "?";

const ViewField = ({ icon, label, tone = "slate", className = "", children }) => {
  const [tile] = [FIELD_TONES[tone] || FIELD_TONES.slate];
  return (
    <div
      className={`group/field flex items-start gap-3 rounded-2xl border border-border/60 bg-card/80 p-4 shadow-[0_1px_2px_rgba(16,24,40,.04)] backdrop-blur transition-all duration-200 ease-premium hover:-translate-y-0.5 hover:border-border hover:shadow-md motion-reduce:transition-none motion-reduce:hover:translate-y-0 ${className}`}
    >
      <span
        className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl transition-transform duration-200 ease-premium group-hover/field:scale-110 ${tile}`}
      >
        <Icon name={icon} size={18} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
          {label}
        </p>
        {children}
      </div>
    </div>
  );
};

/**
 * Labelled form field with an icon, for the ADD / EDIT form.
 *
 * The view side of this drawer gives every value an icon tile (ViewField
 * above); the form was plain labels, so the same project looked like two
 * different screens depending on which mode you were in. This reuses
 * FIELD_TONES so the two can never drift apart.
 *
 * The control's OWN `label` prop is dropped at each call site in favour of
 * this one — rendering both would show the label twice. Input and Select are
 * shared components used across the app, so neither is modified here.
 */
const FormField = ({ icon, label, tone = "slate", required = false, children }) => (
  <div className="space-y-1.5">
    <span className="flex items-center gap-2">
      <span
        className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg ${
          FIELD_TONES[tone] || FIELD_TONES.slate
        }`}
      >
        <Icon name={icon} size={14} />
      </span>
      <span className="text-sm font-medium text-foreground">
        {label}
        {required && <span className="ml-0.5 text-rose-500">*</span>}
      </span>
    </span>
    {children}
  </div>
);

/** Section header for the view cards — icon + title, with optional right slot. */
const SectionHeader = ({ icon, title, subtitle, tone = "rose", children }) => (
  <div className="mb-5 flex items-center justify-between gap-3">
    <div className="flex min-w-0 items-center gap-3">
      <span
        className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${
          FIELD_TONES[tone] || FIELD_TONES.slate
        }`}
      >
        <Icon name={icon} size={18} />
      </span>
      <div className="min-w-0">
        <h3 className="truncate text-base font-bold text-foreground">
          {title}
        </h3>
        {subtitle && (
          <p className="truncate text-xs text-muted-foreground">{subtitle}</p>
        )}
      </div>
    </div>
    {children}
  </div>
);

const DealDrawer = ({
  deal,
  selectedIds = [],
  isOpen,
  onClose,
  mode,
  onCreate,
  onUpdate,
  onBulkUpdate,
  onDelete,
}) => {
  // Lead Distribution first: it is the reason this drawer gets opened — who
  // receives leads and how many — while Overview is reference material people
  // look up occasionally.
  // Restricted accounts see this drawer as a read-only project summary:
  // no Lead Distribution, no Teams / Collaborators, no Edit. All three are
  // about how work is parcelled out across the internal team, which is the
  // line this account is held behind everywhere else in the CRM.
  const masked = isMaskedUser();

  // Overview for restricted accounts, since Lead Distribution — the normal
  // landing tab — is not among the tabs they are given. Starting on a tab
  // that no longer exists renders a drawer with a highlighted-nothing tab bar
  // and an empty body.
  const [activeTab, setActiveTab] = useState(masked ? "overview" : "distribution");
  const [isEditing, setIsEditing] = useState(false);
  const [users, setUsers] = useState([]);
  const [team, setTeam] = useState([]);
  // Only admins/managers can edit project metadata. Reps still need to be
  // able to touch the Collaborator field + its Configuration block (their
  // workflow involves adjusting the lead-split when collaborators join or
  // leave), but everything else stays locked.
  const isAdmin = isAdminOrManager();


  const [mockStream, setmockStream] = useState([]);
  const [showActivityForm, setActivityForm] = useState(false);
  const [activityText, setActivityText] = useState("");
  const [postingActivity, setPostingActivity] = useState(false);
  const [formData, setFormData] = useState({
    projectNomen: "",
    clientNomen: "",
    whatsappTemplate: "",
    name: "",
    assignedUserId: "",
    teamId: "",
    address: "",
    description: "",
    parentName: "",
    parentType: "",
    collaboratorsIds: "",
    enableConfiguration: false,
    // Gates outbound WhatsApp messaging for this campaign. Defaults OFF on new
    // campaigns so creating one can never silently start messaging leads — the
    // rep has to opt in.
    sendWhatsappNotification: false,
    // Structured form of the backend `configuration` string. Each row is
    // {id, name, count}; serialized back to "id:name:count\n" on save.
    configurationItems: [],
  });
  useEffect(() => {
    if (mode === "add") {
      setFormData({
        projectNomen: "",
        clientNomen: "",
        whatsappTemplate: "",
        name: "",
        assignedUserId: "",
        teamId: "",
        address: "",
        description: "",
        parentName: "", // Account | Lead | Contact (TYPE)
        parentType: "",
        collaboratorsIds: "",
        enableConfiguration: false,
        sendWhatsappNotification: false,
        configurationItems: [],
      });
    } else if (deal) {
      setFormData({
        // Falls back to "" so the <Input>s stay controlled even when the
        // backend returns null/undefined — otherwise React warns about
        // switching from uncontrolled to controlled when the user starts typing.
        projectNomen: deal.projectNomen || "",
        clientNomen: deal.clientNomen || "",
        whatsappTemplate: deal.whatsappTemplate || "",
        name: deal.name || "",
        address: deal.address || "",
        assignedUserId: deal.assignedUserId || "",
        // Project records store team as `teamsIds: [...]` (plural array),
        // not the singular `teamId` field used by the form's <Select>. Pull
        // the first id out so editing pre-selects the saved team. The save
        // payload below wraps it back into an array on submit.
        teamId: deal.teamId || deal.teamsIds?.[0] || "",
        collaboratorsIds: deal.collaboratorsIds || "",
        description: deal.description || "",
        parentName: deal.parentType || "",
        parentType: deal.parentId || "",
        enableConfiguration: deal.enableConfiguration || false,
        sendWhatsappNotification: deal.sendWhatsappNotification || false,
        configurationItems: parseConfiguration(deal.configuration),
      });
      // Always land on the overview tab when (re-)opening an existing
      // project — if the parent reuses the same DealDrawer instance, a
      // stale `isEditing: true` from a previous edit session would
      // otherwise pop the form open instead of the overview.
      setIsEditing(false);
    }
  }, [deal, mode]);
  // mass update
  const isMassUpdate = mode === "mass-update";
  const animatedComponents = makeAnimated();
  const [massFields, setMassFields] = useState({
    status: false,
    priority: false,
    assignedUserId: false,
    dueDate: false,
  });
  const toggleMassField = (field) => {
    setMassFields((prev) => ({ ...prev, [field]: !prev[field] }));
  };

  // if (!isOpen) return null;
  const handleFieldListChange = (selectedOptions) => {
    const selected = selectedOptions || [];

    setFormData((prev) => ({
      ...prev,
      fieldList: selected,
    }));
  };
  const formatDate = (date) => {
    if (!date) return "—";

    // Espo format: YYYY-MM-DD HH:mm:ss
    const parsed = new Date(date.replace(" ", "T") + "Z");

    if (isNaN(parsed.getTime())) return "—";

    return parsed.toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  };

  const tabs = [
    { id: "distribution", label: "Lead Distribution", icon: "Share2" },
    { id: "overview", label: "Overview", icon: "Eye" },
    { id: "Teams", label: "Teams / Collaborators", icon: "Users" },
  ].filter((tab) => !(masked && ["distribution", "Teams"].includes(tab.id)));

  const handleChange = (key, value) => {
    setFormData((prev) => ({ ...prev, [key]: value }));
  };

  // Keep configurationItems in sync with the currently selected collaborators:
  //  - New collaborator selected -> add a row with count = 1
  //  - Collaborator removed      -> drop their row
  //  - Existing collaborator     -> preserve their current count
  // Names are sourced from the loaded users list so removing & re-adding a
  // collaborator picks up their current display name even if it changed.
  useEffect(() => {
    const ids = Array.isArray(formData.collaboratorsIds)
      ? formData.collaboratorsIds
      : [];
    setFormData((prev) => {
      const prevItems = prev.configurationItems || [];
      const prevById = new Map(prevItems.map((i) => [i.id, i]));
      const nextItems = ids.map((id) => {
        if (prevById.has(id)) return prevById.get(id);
        const user = users?.find((u) => u.id === id);
        const name = user?.name || user?.userName || id;
        return { id, name, count: 1 };
      });
      const sameLength = nextItems.length === prevItems.length;
      const noChange =
        sameLength &&
        nextItems.every((n, i) => n === prevItems[i]);
      if (noChange) return prev;
      return { ...prev, configurationItems: nextItems };
    });
  }, [formData.collaboratorsIds, users]);

  const updateConfigurationCount = (id, raw) => {
    // Clamp to >= 1, fall back to 1 for invalid input (empty / negative / NaN).
    const parsed = parseInt(raw, 10);
    const count = Number.isFinite(parsed) && parsed >= 1 ? parsed : 1;
    setFormData((prev) => ({
      ...prev,
      configurationItems: (prev.configurationItems || []).map((item) =>
        item.id === id ? { ...item, count } : item,
      ),
    }));
  };

  // parseConfiguration / serializeConfiguration now live in
  // ../utils/distribution. The Lead Distribution panel writes the same
  // "id:name:count" rows, and two hand-rolled parsers for one string format
  // drift the moment either side changes — the first symptom would be a
  // campaign silently losing somebody's count.

  // Quick-save ONLY the WhatsApp notification flag. EspoCRM PATCH updates just
  // the fields present in the payload, so sending `{ sendWhatsappNotification }`
  // alone leaves every other campaign field untouched — unlike handleSubmit,
  // which hand-builds and sends the entire form. Used by the "Save WhatsApp
  // setting" button next to the toggle so a rep can flip it without re-saving
  // the whole campaign.
  const [savingWhatsapp, setSavingWhatsapp] = useState(false);

  const handleSaveWhatsapp = async () => {
    if (!deal?.id) return;
    setSavingWhatsapp(true);
    try {
      // Parent (onUpdate → handleUpdateTasks) handles the toast + refetch.
      await onUpdate(deal.id, {
        sendWhatsappNotification: !!formData.sendWhatsappNotification,
      });
    } catch (err) {
      // onUpdate now rejects on failure so callers can react. The parent has
      // already shown the message, so this only needs to stop the rejection
      // from escaping as an unhandled promise.
      console.error("Saving the WhatsApp setting failed", err);
    } finally {
      setSavingWhatsapp(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    const isAdd = mode === "add";

    /* ------------------------------------------------------------------
     * Distribution-owned fields.
     *
     * `collaboratorsIds` holds the ACTIVE members. `configuration` holds an
     * "id:name:count" row for EVERYONE the campaign knows about — a row with
     * no matching id in collaboratorsIds is a PAUSED member, which is exactly
     * how their lead count survives being paused (see utils/distribution).
     *
     * This form used to hand-build both from its own state, which destroyed
     * data it had never shown the user:
     *
     *   1. `configuration` was rebuilt from the active ids alone, so every
     *      paused member's row was dropped and they disappeared from the
     *      campaign entirely.
     *   2. When the drawer had only a LIST ROW to hydrate from (the detail
     *      request had not landed yet) the form held no collaborator data, so
     *      saving wrote `collaboratorsIds: null` and `configuration: ""` and
     *      wiped the whole distribution setup.
     *
     * Both are now avoided by sending these fields only when we genuinely
     * have them, and by merging rather than replacing. EspoCRM treats a PUT
     * as a partial update, so a field left OUT of the payload keeps its
     * stored value — that is what makes omission the safe choice.
     * ------------------------------------------------------------------ */
    const activeIds = Array.isArray(formData.collaboratorsIds)
      ? formData.collaboratorsIds.filter(Boolean)
      : [];
    const editedById = new Map(
      (formData.configurationItems || [])
        .filter((i) => i?.id)
        .map((i) => [i.id, i]),
    );

    // Original rows first, so row order stays stable in the distribution
    // panel (it renders in `configuration` order, and a row that moves when
    // you touch it is unusable). An active member keeps the count just edited
    // here; a paused member keeps their stored row untouched.
    const mergedRows = [];
    const seen = new Set();
    parseConfiguration(deal?.configuration).forEach((row) => {
      if (seen.has(row.id)) return;
      seen.add(row.id);
      mergedRows.push(editedById.get(row.id) || row);
    });
    // Then anyone newly added in this form, who has no stored row yet.
    activeIds.forEach((id) => {
      if (seen.has(id)) return;
      const row = editedById.get(id);
      if (!row) return;
      seen.add(id);
      mergedRows.push(row);
    });

    // BOTH must be present, not either. They are written as a pair — the
    // merge above needs the stored rows AND the active ids to be meaningful
    // — so having only one is not enough.
    //
    // The `||` this started as was wrong in a way worth spelling out: a list
    // row that carried `configuration` (a plain text field, which Espo does
    // return) but not `collaboratorsIds` (a link-multiple, which it often
    // omits) satisfied it. `activeIds` would then be empty, and the save
    // would clear every collaborator — the exact bug this guard exists to
    // prevent, re-entering through the other field. On create there is
    // nothing to lose, so it always sends.
    const haveDistribution =
      isAdd ||
      (Array.isArray(deal?.collaboratorsIds) &&
        typeof deal?.configuration === "string");

    const distributionFields = haveDistribution
      ? {
          // An empty array CLEARS the list; `null` was never a valid value
          // for a link-multiple field.
          collaboratorsIds: activeIds,
          configuration: serializeConfiguration(mergedRows),
        }
      : {};

    // Equal / Custom is a standalone boolean with its own toggle in this
    // form, so it is gated separately: it only needs the flag itself to have
    // loaded, and holding it back whenever the two list fields are missing
    // would silently discard the user's choice.
    const modeFields =
      isAdd || typeof deal?.enableConfiguration === "boolean"
        ? { enableConfiguration: !!formData.enableConfiguration }
        : {};

    /* ------------------------------------------------------------------
     * Teams.
     *
     * The form binds ONE <Select> to `teamsIds`, which is a list. Sending
     * `[teamId]` on every save silently dropped a project's other teams —
     * so editing an unrelated field such as the address threw them away.
     *
     * The team is therefore only written when the user actually changed the
     * select. Leaving it out of the payload keeps the stored list intact,
     * and an explicit change still applies. A merge is deliberately NOT
     * attempted: with a single-select there is no way to tell "set the team
     * to B" from "add B", and guessing would be its own silent data change.
     * ------------------------------------------------------------------ */
    const originalTeamId = deal?.teamId || deal?.teamsIds?.[0] || "";
    const teamChanged = (formData.teamId || "") !== originalTeamId;
    const teamFields =
      isAdd || teamChanged
        ? { teamsIds: formData.teamId ? [formData.teamId] : [] }
        : {};

    const payload = {
      // Name is optional and hidden from the form — derive it so the record
      // still has a label. Falls back to the project nomen, then "Default".
      name: formData.name?.trim() || formData.projectNomen?.trim() || "Default",
      // New identifiers — clientNomen / projectNomen / whatsappTemplate were
      // wired through the form + view but never made it into the save
      // payload (this object is hand-built, not spread), so the inputs were
      // silently dropped. Add them explicitly, with "" fallbacks so missing
      // values don't send `undefined`.
      clientNomen: formData.clientNomen || "",
      // Default to the literal "Default" when the rep leaves Project Nomen
      // empty — `.trim()` also catches whitespace-only entries so an
      // accidental spacebar press doesn't bypass the fallback.
      projectNomen: formData.projectNomen?.trim() || "Default",
      whatsappTemplate: formData.whatsappTemplate || "",
      assignedUserId: formData.assignedUserId || null,
      // Project expects an ARRAY — see teamFields above for why this is only
      // present when the user actually changed the Team select.
      ...teamFields,
      address: formData.address || "",
      description: formData.description || "",

      // ✅ CORRECT parent mapping
      parentType: formData.parentName || null, // Account
      parentId: formData.parentType || null, // record ID
      // collaboratorsIds / configuration / enableConfiguration — see
      // distributionFields above. Omitted entirely when this form never had
      // the real values, so a half-loaded record cannot blank the campaign's
      // distribution.
      ...distributionFields,
      ...modeFields,
      // Boolean on Project — coerce so an undefined form value can never send
      // `undefined` and have the backend fall back to its own default.
      sendWhatsappNotification: !!formData.sendWhatsappNotification,
      // `attachmentsIds: []` and `reminders: []` USED TO BE SENT HERE on
      // every save. This form has no attachment or reminder UI, so those
      // empty arrays only ever cleared whatever the project already had.
      // Omitted now: a PUT without them leaves both lists untouched.
    };


    try {
      if (mode === "add") {
        // ✅ CREATE
        await onCreate(payload);
      } else {
        // ✅ UPDATE (id MUST be passed)
        await onUpdate(deal.id, payload);
      }

      // Drop back to overview so the next time the user opens this drawer
      // it starts in view state, not the previous edit-form state.
      setIsEditing(false);
      onClose();
    } catch (err) {
      // Reached only on a real failure, now that the page-level handlers
      // re-throw. The form is deliberately LEFT OPEN — the two lines above
      // are skipped — so the user's input survives and they can retry.
      //
      // No toast here: the page handler already showed one naming whether
      // the create or the update failed. This used to add a second toast
      // that always said "Project is not created", even for an update.
      console.error("Saving the project failed", err);
    }
  };
  const handleBulkUpdate = async (e) => {
    e.preventDefault();

    const payload = {};

    // Projects (Campaigns) only expose `assignedUserId` in the mass-
    // update UI. The previous branches for `status` / `priority` /
    // `dueDate` were dead because their toggles never render — but
    // they would have written `undefined` to the payload, since
    // `formData.{status,priority,dueDate}` are never initialised on
    // Project. Remove them so the form can never accidentally null
    // those fields if the UI is ever extended without re-checking.
    if (massFields.assignedUserId)
      payload.assignedUserId = formData.assignedUserId;

    if (!Object.keys(payload).length) {
      toast.error("Select at least one field to update");
      return;
    }
    // Await so a failure surfaces while the drawer is still mounted.
    try {
      await onBulkUpdate(selectedIds, payload);
      onClose();
    } catch (err) {
      console.error("Bulk update failed", err);
    }
  };

  // Back to Lead Distribution on every open. The drawer is never unmounted —
  // it is hidden with a transform — so activeTab survives a close, and a user
  // who last looked at Overview would reopen the NEXT project on Overview.
  useEffect(() => {
    // Restricted accounts have no distribution tab — send them to the only
    // one they do have, or this would undo the initial state above on every
    // open.
    if (isOpen) setActiveTab(masked ? "overview" : "distribution");
  }, [isOpen, deal?.id, masked]);

  useEffect(() => {
    // Guarded on isOpen. This drawer is mounted by its page unconditionally
    // and hidden with a CSS transform rather than unmounted, so an unguarded
    // effect fires on every visit to that page for a panel nobody opened.
    // isOpen is in the deps so it still loads the first time it IS opened.
    if (!isOpen) return;

    // Load the three lists INDEPENDENTLY. Previously all three were awaited in
    // a single Promise.all, so if any one rejected (e.g. fetchContacts erroring
    // or timing out on initial page load) the shared catch skipped every
    // setState — leaving the Assigned User / Collaborator dropdowns empty on a
    // fresh "New Campaign". They only filled once the user opened an existing
    // campaign, whose separate fetchTeamUser call succeeded. Isolating the
    // loads means a failure in one no longer blanks the others.
    fetchUser()
      .then((res) => setUsers(res.list || []))
      .catch((err) => console.error("Failed to load users", err));

    fetchTeam()
      .then((res) => setTeam(res.list || []))
      .catch((err) => console.error("Failed to load teams", err));

    // fetchContacts() was called here and its result thrown away — `contact`
    // was assigned and never read anywhere in this component. On top of being
    // a wasted request per drawer open, /Contact is currently returning 500,
    // so every open logged two failures for data nothing displayed.
  }, [isOpen]);

  // For non-admin roles (Owner / rep), /User only returns users in their
  // own scope (often just themselves + their direct team). That makes the
  // Collaborator dropdown look empty even though the campaign's team has
  // members the rep should be able to pick from.
  //
  // Fix: when a campaign is opened, also fetch users of THAT campaign's
  // team(s) via /team/{id}/users (admin-readable membership endpoint) and
  // merge them into the local `users` state. The userOptions memo above
  // then surfaces them as dropdown options automatically.
  //
  // Triggers on deal.id so it runs once per opened campaign, not on every
  // formData change.
  useEffect(() => {
    if (!isOpen) return;

    const teamIds = deal?.teamsIds || [];
    if (!teamIds.length) return;

    const loadTeamUsers = async () => {
      try {
        const responses = await Promise.all(
          teamIds.map((id) => fetchTeamUser(id)),
        );
        const teamUsers = responses.flatMap((r) => r?.list || []);
        if (!teamUsers.length) return;
        setUsers((prev) => {
          const existing = new Set((prev || []).map((u) => u.id));
          const fresh = teamUsers.filter((u) => u?.id && !existing.has(u.id));
          return fresh.length ? [...prev, ...fresh] : prev;
        });
      } catch (err) {
        console.error("Failed to fetch team users for collaborator list", err);
      }
    };
    loadTeamUsers();
  }, [isOpen, deal?.id]);

  /**
   * Members of the team currently SELECTED on the form.
   *
   * `null` means "do not filter" — either no team is picked yet, or the
   * membership call failed. That fallback is deliberate: an empty
   * collaborator dropdown looks identical whether the team genuinely has no
   * members or the request fell over, and the second case would strand a user
   * with no way to add anyone. Failing OPEN keeps the old behaviour on error
   * rather than blocking the form.
   *
   * Refetched whenever the Teams select changes, not just on open, because
   * the whole point is that picking a team narrows the list underneath it.
   */
  const [teamMemberIds, setTeamMemberIds] = useState(null);

  useEffect(() => {
    if (!isOpen) return undefined;

    const teamId = formData.teamId;
    if (!teamId) {
      setTeamMemberIds(null);
      return undefined;
    }

    // Guards against a slow response for a team the user has already moved
    // away from overwriting the list for their current pick.
    let cancelled = false;

    fetchTeamUser(teamId)
      .then((res) => {
        if (cancelled) return;
        const list = res?.list || [];
        setTeamMemberIds(new Set(list.map((u) => u?.id).filter(Boolean)));

        // Merge into `users` as well, so a member that /User did not return
        // (scope) still has a NAME to show rather than appearing as a raw id.
        setUsers((prev) => {
          const existing = new Set((prev || []).map((u) => u.id));
          const fresh = list.filter((u) => u?.id && !existing.has(u.id));
          return fresh.length ? [...(prev || []), ...fresh] : prev;
        });
      })
      .catch((err) => {
        console.error("Failed to load team members for collaborators", err);
        if (!cancelled) setTeamMemberIds(null); // fail open — see above
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, formData.teamId]);

  // userOptions = active users from /User, with any saved collaborators
  // injected if /User doesn't return them.
  //
  // Why injection: /User filters by the requester's scope. An Owner-role
  // user may only get back herself + her team — but the campaign she's
  // editing was set up by an admin and could reference collaborators
  // outside her scope. Without injection, those saved collaborators don't
  // appear in the multi-select (no matching option), so the user sees an
  // empty Collaborator field even though the campaign has them assigned.
  //
  // We use deal.collaboratorsNames (already on the deal payload) as the
  // label source for injected entries.
  const userOptions = React.useMemo(() => {
    const base = (users || [])
      .filter((u) => u?.isActive !== false)
      .map((u) => ({ value: u.id, label: u.name || u.userName }));

    const savedIds = Array.isArray(formData.collaboratorsIds)
      ? formData.collaboratorsIds
      : Array.isArray(deal?.collaboratorsIds)
        ? deal.collaboratorsIds
        : [];
    const savedNames = deal?.collaboratorsNames || {};

    for (const id of savedIds) {
      if (!base.some((o) => o.value === id)) {
        base.push({ value: id, label: savedNames[id] || id });
      }
    }
    return base;
  }, [
    users,
    formData.collaboratorsIds,
    deal?.collaboratorsIds,
    deal?.collaboratorsNames,
  ]);

  /**
   * Options for the COLLABORATOR field only.
   *
   * Separate from `userOptions` on purpose: that list also feeds the two
   * Assigned User selects, and narrowing those to the project's team was
   * never asked for — it would quietly block assigning a project to anyone
   * outside it, and the mass-update one acts on LEADS, where the project's
   * team is not the right scope at all.
   *
   * Two rules:
   *   1. With a team selected, offer only that team's members. /User returns
   *      everyone in scope — including accounts with no team, no role and no
   *      type — so the field used to offer the whole CRM.
   *   2. Already-saved collaborators are NEVER hidden, even off-team.
   *
   * Rule 2 is the load-bearing one. A collaborator can sit outside the team
   * legitimately: added before a team was set, left behind when the team
   * changed, or added by an admin from elsewhere. Filter them out and the
   * multi-select has no option matching their id, so the field renders
   * without them and the next save writes a list that silently drops them —
   * taking their `configuration` row with it, which is where a PAUSED
   * member's daily count lives.
   */
  const collaboratorOptions = React.useMemo(() => {
    const inTeam = (users || [])
      .filter((u) => u?.isActive !== false)
      .filter((u) => !teamMemberIds || teamMemberIds.has(u.id))
      .map((u) => ({ value: u.id, label: u.name || u.userName }));

    const savedIds = Array.isArray(formData.collaboratorsIds)
      ? formData.collaboratorsIds
      : Array.isArray(deal?.collaboratorsIds)
        ? deal.collaboratorsIds
        : [];
    const savedNames = deal?.collaboratorsNames || {};

    const offTeam = [];
    for (const id of savedIds) {
      if (inTeam.some((o) => o.value === id)) continue;
      const known = (users || []).find((u) => u?.id === id);
      const name = known?.name || known?.userName || savedNames[id] || id;
      // Say WHY they look out of place, rather than leaving the user to
      // wonder how a name they cannot find in the list got selected.
      offTeam.push({
        value: id,
        label: teamMemberIds ? `${name} — not in this team` : name,
      });
    }

    return [...inTeam, ...offTeam];
  }, [
    users,
    teamMemberIds,
    formData.collaboratorsIds,
    deal?.collaboratorsIds,
    deal?.collaboratorsNames,
  ]);
  const teamOptions = team?.map((t) => ({
    value: t.id,
    label: t.name,
  }));

  const showForm = mode === "add" || isEditing;
  const handleSelectChange = (name, value) => {
    setFormData((prev) => ({
      ...prev,
      [name]: value,
    }));
  };
  const toEspoDateTime = (value) => toEspoDateTimeUtc(value);

  useEffect(() => {
    if (!isOpen) {
      setmockStream([]);
    }
  }, [isOpen]);

  /**
   * Header icon + tone, picked from the same mode chain the title uses.
   *
   * Derived here rather than inlined so the icon and the words can't drift
   * apart — an "Add Project" heading next to a pencil would be worse than no
   * icon at all. Tones come from FIELD_TONES, the palette the view cards and
   * the form fields already share.
   */
  const headerBadge = isMassUpdate
    ? { icon: "ListChecks", tone: "violet" }
    : mode === "add"
      ? { icon: "PlusCircle", tone: "emerald" }
      : isEditing
        ? { icon: "Pencil", tone: "amber" }
        : { icon: "Layers", tone: "rose" };

  return (
    <>
      {/* Backdrop */}
      {isOpen && (
        <div className="fixed inset-0 bg-black/50 z-40" onClick={onClose} />
      )}
      {/* Drawer */}
      <div
        className={`
          fixed top-0 right-0 h-full w-full max-w-2xl bg-background border-l border-border z-50
          transform transition-transform duration-300 ease-out
          ${isOpen ? "translate-x-0" : "translate-x-full"}
        `}
      >
        <div className="flex flex-col h-full">
          {/* Header */}
          <div className="flex items-center justify-between gap-3 p-6 border-b border-border">
            <div className="flex min-w-0 items-center gap-3">
              <span
                className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${
                  FIELD_TONES[headerBadge.tone] || FIELD_TONES.slate
                }`}
              >
                <Icon name={headerBadge.icon} size={18} />
              </span>
              <div className="min-w-0">
              <h2 className="truncate text-xl font-semibold text-foreground">
                {isMassUpdate
                  ? "Mass Update Project"
                  : mode === "add"
                    ? "Add Project"
                    : isEditing
                      ? "Edit Project"
                      : deal?.projectNomen}
              </h2>
              {/* Says what the drawer is for. Without it the tabs are the only
                  clue, and "Lead Distribution" reads as jargon until something
                  on screen explains it in a sentence. */}
              {!isMassUpdate && mode !== "add" && !isEditing && (
                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                  {/* The default line describes the Lead Distribution tab,
                      which restricted accounts don't get — leaving it would
                      promise them a screen that isn't there. */}
                  {masked
                    ? "Project details."
                    : "Manage how leads are distributed among your team members."}
                </p>
              )}
              </div>
            </div>
            <div className="flex items-center space-x-2">
              {/* Edit / Cancel toggle only makes sense for an existing record.
                  In "add" mode the create form is already shown, so hide it. */}
              {!isMassUpdate && mode !== "add" && !masked && (
                <Button
                  variant="outline"
                  size="sm"
                  // Tinted rather than plain outline: on a white header a
                  // bordered ghost button reads as disabled, and this is the
                  // only way into edit mode.
                  className="border-[#AC2334]/30 bg-[#AC2334]/[0.06] text-[#AC2334] hover:bg-[#AC2334]/[0.12] hover:text-[#AC2334]"
                  onClick={() => {
                    if (isEditing && deal) {

                      // Cancel → restore form state from the saved record.
                      // projectNomen / clientNomen / whatsappTemplate were
                      // missing here, so cancelling an edit silently wiped them
                      // from form state (the hydration effect above only re-runs
                      // on [mode, deal], not on cancel) — re-entering edit then
                      // showed them blank. Keep this object in sync with that
                      // effect.
                      setFormData({
                        projectNomen: deal.projectNomen || "",
                        clientNomen: deal.clientNomen || "",
                        whatsappTemplate: deal.whatsappTemplate || "",
                        name: deal.name || "",
                        address: deal.address || "",
                        assignedUserId: deal.assignedUserId || "",
                        teamId: deal.teamId || deal.teamsIds?.[0] || "",
                        collaboratorsIds: deal.collaboratorsIds || "",
                        description: deal.description || "",
                        parentName: deal.parentType || "",
                        parentType: deal.parentId || "",
                        enableConfiguration: deal.enableConfiguration || false,
                        sendWhatsappNotification:
                          deal.sendWhatsappNotification || false,
                        configurationItems: parseConfiguration(
                          deal.configuration,
                        ),
                      });
                    }
                    setIsEditing(!isEditing);
                  }}
                >
                  <Icon name="Edit" size={16} className="mr-1" />
                  {isEditing ? "Cancel" : "Edit"}
                </Button>
              )}

              <Button variant="ghost" size="icon" onClick={onClose}>
                <Icon name="X" size={20} />
              </Button>
            </div>
          </div>
          <div className="flex-1 overflow-y-auto">
            {showForm && (
              <div className="p-6">
                {/* Lead Form Here */}
                <form onSubmit={handleSubmit} className="space-y-6">
                  {/* ================= Overview ================= */}
                  <div className="space-y-4 rounded-2xl border border-border bg-gradient-to-br from-rose-50/40 via-card to-card p-5 shadow-sm">
                    {/* Name */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {/* Client Nomen now binds to clientNomen (was wired to
                          projectNomen — typing in either field was saving to
                          the wrong key on the backend). */}
                      <FormField icon="Building2" tone="rose" label="Client Nomen" required>
                        <Input
                          value={formData.clientNomen || ""}
                          onChange={(e) => handleChange("clientNomen", e.target.value)}
                        />
                      </FormField>
                      {/* Same icon and tone as the view card's Project Nomen,
                          so the field is recognisable across both modes. */}
                      <FormField icon="Layers" tone="rose" label="Project Nomen" required>
                        <Input
                          value={formData.projectNomen || ""}
                          onChange={(e) => handleChange("projectNomen", e.target.value)}
                        />
                      </FormField>
                      <FormField icon="MapPin" tone="amber" label="Address">
                        <Input
                          value={formData.address || ""}
                          onChange={(e) =>
                            handleChange("address", e.target.value)
                          }
                        />
                      </FormField>
                      <FormField icon="UserCheck" tone="sky" label="Assigned User">
                        <Select
                          value={formData.assignedUserId || ""}
                          options={userOptions}
                          onChange={(value) =>
                            handleSelectChange("assignedUserId", value)
                          }
                          searchable
                        />
                      </FormField>
                      {/* Teams also decides WHO can be a collaborator — the
                          field below is filtered to this team's members. */}
                      <FormField icon="Users" tone="violet" label="Teams">
                        <Select
                          value={formData.teamId || ""}
                          options={teamOptions}
                          onChange={(value) =>
                            handleSelectChange("teamId", value)
                          }
                          searchable
                        />
                      </FormField>
                    </div>
                  </div>

                  {/* ================= Assigned User ================= */}
                  <div className="grid grid-cols-2 gap-4">
                    <div className="col-span-2 space-y-4 rounded-2xl border border-border bg-gradient-to-br from-violet-50/40 via-card to-card p-5 shadow-sm">
                      <div className="flex items-start justify-between gap-4">
                        <div className="flex min-w-0 items-center gap-3">
                          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-violet-50/70 text-violet-600 dark:text-violet-300">
                            <Icon name="Users" size={18} />
                          </span>
                          <div className="min-w-0">
                            <h2 className="text-sm font-bold text-foreground">
                              Collaborators
                            </h2>
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              Who receives leads from this project.
                            </p>
                          </div>
                        </div>

                        {/* The count, because the chips wrap and a long list
                            gives no sense of how many people are actually in
                            the rotation. */}
                        <span className="shrink-0 rounded-full bg-violet-100 px-2.5 py-1 text-[11px] font-semibold text-violet-700 dark:text-violet-300">
                          {(formData.collaboratorsIds || []).length} selected
                        </span>
                      </div>
                      <ReactSelect
                        isMulti
                        closeMenuOnSelect={false}
                        components={animatedComponents}
                        options={collaboratorOptions}
                        value={collaboratorOptions.filter((option) =>
                          formData.collaboratorsIds?.includes(option.value),
                        )}
                        onChange={(value) =>
                          handleSelectChange(
                            "collaboratorsIds",
                            value.map((s) => s.value),
                          )
                        }
                        placeholder="Add a team member…"
                        classNamePrefix="react-select"
                        styles={{
                          // react-select renders inline styles, so these have
                          // to be set here rather than in a class — Tailwind
                          // cannot reach inside the component.
                          control: (base, state) => ({
                            ...base,
                            minHeight: "48px",
                            borderRadius: "14px",
                            backgroundColor: "rgb(var(--color-input))",
                            borderColor: state.isFocused ? "#8b5cf6" : "#E2E8F0",
                            boxShadow: state.isFocused
                              ? "0 0 0 3px rgba(139,92,246,.15)"
                              : "0 1px 2px rgba(16,24,40,.04)",
                            paddingLeft: "4px",
                            transition: "border-color .15s, box-shadow .15s",
                            "&:hover": { borderColor: "#c4b5fd" },
                          }),
                          placeholder: (base) => ({
                            ...base,
                            color: "rgb(var(--slate-400))",
                            fontSize: "14px",
                          }),
                          valueContainer: (base) => ({
                            ...base,
                            gap: "6px",
                            padding: "6px 8px",
                          }),
                          multiValue: (base) => ({
                            ...base,
                            backgroundColor: "rgb(var(--select-chip))",
                            border: "1px solid #DDD6FE",
                            borderRadius: "9999px",
                            margin: 0,
                            paddingLeft: "4px",
                            overflow: "hidden",
                          }),
                          multiValueLabel: (base) => ({
                            ...base,
                            color: "rgb(var(--select-chip-text))",
                            fontWeight: 600,
                            fontSize: "12.5px",
                            padding: "3px 6px",
                          }),
                          multiValueRemove: (base) => ({
                            ...base,
                            color: "#8B5CF6",
                            borderRadius: "9999px",
                            ":hover": {
                              backgroundColor: "#8B5CF6",
                              color: "#fff",
                            },
                          }),
                          menu: (base) => ({
                            ...base,
                            borderRadius: "14px",
                            overflow: "hidden",
                            border: "1px solid rgb(var(--color-border))",
                            boxShadow: "0 12px 32px -12px rgba(16,24,40,.25)",
                            zIndex: 30,
                          }),
                          option: (base, state) => ({
                            ...base,
                            fontSize: "14px",
                            backgroundColor: state.isFocused
                              ? "rgb(var(--select-chip))"
                              : "rgb(var(--color-popover))",
                            color: state.isSelected
                              ? "rgb(var(--select-chip-text))"
                              : "rgb(var(--color-foreground))",
                            fontWeight: state.isSelected ? 600 : 400,
                            cursor: "pointer",
                          }),
                        }}
                      />

                      {/* Distribution mode — gates the per-collaborator lead
                          count list below. In Equal split the list still
                          renders but is dimmed and non-interactive, so the
                          numbers survive the switch and come back untouched. */}
                      {/* Two named modes rather than a bare checkbox.
                          "Enable Configuration" never said what it did, and the
                          OFF state is not "nothing" — it is an equal
                          round-robin split, which is the single most
                          misunderstood thing on this screen. Naming both sides
                          makes the choice legible without reading the docs.

                          Still one boolean underneath: enableConfiguration. */}
                      <div className="grid gap-3 sm:grid-cols-2">
                        {[
                          {
                            on: false,
                            icon: "Repeat",
                            title: "Equal split",
                            body: "Leads rotate evenly between everyone above.",
                          },
                          {
                            on: true,
                            icon: "SlidersHorizontal",
                            title: "Custom counts",
                            body: "Set how many leads each person gets per day.",
                          },
                        ].map((opt) => {
                          const active = !!formData.enableConfiguration === opt.on;
                          return (
                            <button
                              key={opt.title}
                              type="button"
                              aria-pressed={active}
                              onClick={() =>
                                handleChange("enableConfiguration", opt.on)
                              }
                              className={`group flex items-start gap-3 rounded-2xl border p-4 text-left transition-all duration-200 ease-premium hover:-translate-y-0.5 motion-reduce:transition-none motion-reduce:hover:translate-y-0 ${active
                                ? "border-violet-300 bg-violet-50/70 shadow-md shadow-violet-500/10"
                                : "border-border bg-card hover:border-violet-200 hover:shadow-sm"
                                }`}
                            >
                              <span
                                className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl transition-transform duration-200 group-hover:scale-105 ${active
                                  ? "bg-violet-600 text-white"
                                  : "bg-muted text-muted-foreground"
                                  }`}
                              >
                                <Icon name={opt.icon} size={18} />
                              </span>

                              <span className="min-w-0 flex-1">
                                <span className="flex items-center gap-2">
                                  <span
                                    className={`text-sm font-bold ${active ? "text-violet-900 dark:text-violet-300" : "text-foreground"
                                      }`}
                                  >
                                    {opt.title}
                                  </span>
                                  {active && (
                                    <Icon
                                      name="CheckCircle2"
                                      size={15}
                                      className="shrink-0 text-violet-600 dark:text-violet-300"
                                    />
                                  )}
                                </span>
                                <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">
                                  {opt.body}
                                </span>
                              </span>
                            </button>
                          );
                        })}
                      </div>

                      {/* Configuration rows: one per selected collaborator with an
                          editable lead-count number input. Min 1. */}
                      <div
                        className={`space-y-2 transition-opacity ${formData.enableConfiguration
                          ? "opacity-100"
                          : "opacity-50 pointer-events-none"
                          }`}
                      >
                        <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                          Configuration
                        </p>
                        {(formData.configurationItems || []).length === 0 ? (
                          <p className="text-xs text-muted-foreground italic">
                            Add collaborators above to configure lead counts.
                          </p>
                        ) : (
                          (formData.configurationItems || []).map((item) => (
                            <div
                              key={item.id}
                              className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card px-3.5 py-2.5 shadow-[0_1px_2px_rgba(16,24,40,.04)] transition-colors hover:border-violet-200"
                            >
                              <div className="flex min-w-0 items-center gap-2.5">
                                {/* Initials, so a row is recognisable at a
                                    glance in a list of eight or ten. */}
                                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-violet-100 text-[11px] font-bold text-violet-700 dark:text-violet-300">
                                  {initialsOf(item.name)}
                                </span>
                                <span className="truncate text-sm font-medium text-foreground">
                                  {item.name}
                                </span>
                              </div>

                              <div className="flex shrink-0 items-center gap-2">
                                <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                                  leads/day
                                </span>
                              <input
                                type="number"
                                min={1}
                                value={item.count}
                                onChange={(e) =>
                                  updateConfigurationCount(
                                    item.id,
                                    e.target.value,
                                  )
                                }
                                disabled={!formData.enableConfiguration}
                                  className="w-16 rounded-lg border border-border bg-background px-2 py-1.5 text-right text-sm font-semibold tabular-nums text-foreground focus:border-violet-400 focus:outline-none focus:ring-2 focus:ring-violet-500/20 disabled:cursor-not-allowed"
                                />
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                    {isSupAdmin() &&
                      <div className="col-span-2">
                        <label className="block text-sm font-medium text-foreground mb-1">
                          Description
                        </label>
                        <textarea
                          className="w-full px-3 py-2 border border-border rounded-lg bg-background text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-60 disabled:cursor-not-allowed"
                          rows={4}
                          value={formData.description || ""}
                          placeholder="Description"
                          onChange={(e) =>
                            handleChange("description", e.target.value)
                          }
                        />
                      </div>
                    }

                    {/* ================= WhatsApp ================= */}
                    {/* The send toggle and the message body are one decision,
                        so they live in one card: turning notifications on is
                        meaningless without a template, and vice versa. */}
                    {isSupAdmin() &&
                      <div className="col-span-2">
                        <div className="space-y-4 rounded-2xl border border-border bg-gradient-to-br from-emerald-50/40 via-card to-card p-5 shadow-sm">
                          {/* Header: what this does + the on/off switch */}
                          <div className="flex items-start justify-between gap-4">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <Icon
                                  name="MessageCircle"
                                  size={16}
                                  className="text-success shrink-0"
                                />
                                <h2 className="text-sm font-semibold text-foreground">
                                  WhatsApp Notification
                                </h2>
                              </div>
                              <p className="text-xs text-muted-foreground mt-1">
                                Automatically send the template below to leads in
                                this campaign.
                              </p>
                            </div>

                            <button
                              type="button"
                              role="switch"
                              aria-checked={!!formData.sendWhatsappNotification}
                              aria-label="Send WhatsApp notification"
                              onClick={() =>
                                handleChange(
                                  "sendWhatsappNotification",
                                  !formData.sendWhatsappNotification,
                                )
                              }
                              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2 focus:ring-offset-card ${formData.sendWhatsappNotification
                                ? "bg-success border-success/70"
                                : "bg-slate-200 border-slate-300"
                                }`}
                            >
                              <span
                                aria-hidden="true"
                                className={`inline-block h-5 w-5 transform rounded-full bg-card shadow-sm ring-1 ring-slate-900/10 transition-transform ${formData.sendWhatsappNotification
                                  ? "translate-x-[22px]"
                                  : "translate-x-0.5"
                                  }`}
                              />
                            </button>
                          </div>

                          {/* Save ONLY the WhatsApp toggle — sends a partial
                              update ({ sendWhatsappNotification }) via onUpdate,
                              so flipping this doesn't require saving the whole
                              campaign form. Shown only for an existing record
                              (needs an id; hidden while adding). */}
                          {mode !== "add" && deal?.id && (
                            <div className="flex justify-end">
                              <button
                                type="button"
                                onClick={handleSaveWhatsapp}
                                disabled={savingWhatsapp}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted disabled:opacity-60"
                              >
                                {savingWhatsapp ? (
                                  <>
                                    <Icon
                                      name="Loader2"
                                      size={13}
                                      className="animate-spin"
                                    />
                                    Saving…
                                  </>
                                ) : (
                                  <>
                                    <Icon name="Check" size={13} />
                                    Save WhatsApp setting
                                  </>
                                )}
                              </button>
                            </div>
                          )}

                          {/* Template — free-text message body used to seed
                              wa.me URLs / outbound chats. Multi-line so reps can
                              paste a full template with greeting, name
                              placeholder, signature, etc. Stays editable while
                              the toggle is off so a template can be drafted
                              before going live; we just say it won't send. */}
                          <div>
                            <label className="block text-sm font-medium text-foreground mb-1">
                              Message Template
                            </label>
                            <textarea
                              className="w-full px-3 py-2 border border-border rounded-lg bg-background text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-60"
                              rows={4}
                              value={formData.whatsappTemplate || ""}
                              placeholder="Hello {name}, ..."
                              onChange={(e) =>
                                handleChange("whatsappTemplate", e.target.value)
                              }
                            />
                            {!formData.sendWhatsappNotification && (
                              <p className="mt-1.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                                <Icon name="Info" size={12} className="shrink-0" />
                                Notifications are off — this template won't be
                                sent.
                              </p>
                            )}
                          </div>
                        </div>
                      </div>
                    }
                  </div>

                  {/* ================= Actions ================= */}
                  <div className="flex justify-end gap-3">
                    <Button type="submit">Save Project</Button>
                  </div>
                </form>
              </div>
            )}
            {mode !== "add" && deal && !isEditing && (
              <>
                {/* Tabs */}
                {/* Tabs sit on a tinted strip with a pill for the active one,
                    so the bar reads as navigation rather than three loose
                    buttons floating on white. */}
                <div className="flex items-center gap-1 overflow-x-auto border-b border-border bg-muted/40 px-4 py-2.5">
                  {tabs?.map((tab) => (
                    <button
                      key={tab?.id}
                      onClick={() => setActiveTab(tab?.id)}
                      className={`
                  group flex shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-3.5 py-2 text-sm font-semibold transition-all duration-200 ease-premium
                  ${activeTab === tab?.id
                          ? "bg-[#AC2334] text-white shadow-md shadow-[#AC2334]/25"
                          : "text-muted-foreground hover:-translate-y-0.5 hover:bg-card hover:text-foreground hover:shadow-sm"
                        }
                `}
                    >
                      {/* The icon leads the hover — it moves before the label
                          does, which is what makes a tab feel responsive
                          rather than merely coloured. */}
                      <Icon
                        name={tab?.icon}
                        size={16}
                        className="transition-transform duration-200 group-hover:scale-110"
                      />
                      <span>{tab?.label}</span>
                    </button>
                  ))}
                </div>

                {/* Content */}
                <div className="flex-1 overflow-y-auto p-6">
                  {activeTab === "overview" && (
                    <div className="space-y-6">
                      {/* ================= Overview ================= */}
                      <div className="rounded-2xl border border-border bg-gradient-to-br from-rose-50/50 via-background to-background p-5 shadow-sm transition-shadow hover:shadow-md">
                        <SectionHeader
                          icon="Info"
                          title="Project Overview"
                          subtitle="Key details and current settings for this project."
                          tone="rose"
                        />
                        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">

                          {/* Client Nomen */}
                          {isSupAdmin() &&
                            <ViewField
                              icon="Building2"
                              tone="slate"
                              label="Client Nomen"
                              className="col-span-2"
                            >
                              <p className="mt-0.5 text-[15px] font-semibold text-foreground">
                                {deal?.clientNomen || "none"}
                              </p>
                            </ViewField>}

                          {/* Project Nomen */}
                          <ViewField icon="Layers" tone="rose" label="Project Nomen">
                            <p className="mt-0.5 text-[15px] font-semibold text-foreground">
                              {deal?.projectNomen || "Default"}
                            </p>
                          </ViewField>

                          {/* Name */}
                          {/* {isSupAdmin && (
                            <div>
                              <p className="text-sm text-muted-foreground">
                                Name
                              </p>
                              <p className="text-foreground font-medium">
                                {deal?.name || "—"}
                              </p>
                            </div>
                          )} */}

                          {/* Created By */}
                          <ViewField icon="UserPlus" tone="rose" label="Created By">
                            {deal?.createdByName ? (
                              <p className="mt-0.5 text-[15px] font-semibold text-primary">
                                {deal.createdByName}
                              </p>
                            ) : (
                              <p className="mt-0.5 text-[15px] text-muted-foreground">None</p>
                            )}
                          </ViewField>

                          {/* Assigned User */}
                          <ViewField icon="UserCheck" tone="sky" label="Assigned User">
                            {deal?.assignedUserName ? (
                              <p className="mt-0.5 break-all text-[15px] font-semibold text-primary">
                                {deal.assignedUserName}
                              </p>
                            ) : (
                              <p className="mt-0.5 text-[15px] text-muted-foreground">None</p>
                            )}
                          </ViewField>

                          {/* Last Assigned User */}
                          <ViewField icon="UserCog" tone="violet" label="Last Assigned User">
                            {deal?.lastAssignedUser ? (
                              <p className="mt-0.5 break-all text-[15px] font-semibold text-primary">
                                {deal.lastAssignedUser}
                              </p>
                            ) : (
                              <p className="mt-0.5 text-[15px] text-muted-foreground">None</p>
                            )}
                          </ViewField>

                          {/* Created At */}
                          <ViewField icon="Calendar" tone="amber" label="Created At">
                            <p className="mt-0.5 text-[15px] font-semibold text-foreground">
                              {deal?.createdAt
                                ? formatDate(deal.createdAt)
                                : "—"}
                            </p>
                          </ViewField>

                          {/* Modified At */}
                          <ViewField icon="History" tone="emerald" label="Modified At">
                            <p className="mt-0.5 text-[15px] font-semibold text-foreground">
                              {deal?.modifiedAt
                                ? formatDate(deal.modifiedAt)
                                : "None"}
                            </p>
                          </ViewField>
                        </div>
                      </div>

                      {/* ================= Configuration ================= */}
                      {/* Read-only view of the round-robin lead-count
                          configuration. Parses the backend `configuration`
                          string on the fly so we don't depend on form state
                          here. When `enableConfiguration` is false, the rows
                          render dimmed to signal the values aren't active.

                          Hidden from restricted accounts: these are the
                          per-collaborator lead quotas — the Lead Distribution
                          tab's settings shown read-only, so leaving the card
                          would hand back the tab's contents by another route. */}
                      {!masked && (
                      <div className="rounded-2xl border border-border bg-gradient-to-br from-violet-50/50 via-background to-background p-5 shadow-sm transition-shadow hover:shadow-md">
                        <SectionHeader
                          icon="SlidersHorizontal"
                          tone="violet"
                          title="Configuration"
                        >
                          <span
                            className={`shrink-0 px-3 py-1 text-xs font-medium rounded-full ${deal?.enableConfiguration
                              ? "bg-success/10 text-success"
                              : "bg-muted text-muted-foreground"
                              }`}
                          >
                            {deal?.enableConfiguration ? "Enabled" : "Disabled"}
                          </span>
                        </SectionHeader>

                        {(() => {
                          const items = parseConfiguration(deal?.configuration);
                          if (items.length === 0) {
                            return (
                              <p className="text-sm text-muted-foreground italic">
                                No configuration set.
                              </p>
                            );
                          }
                          return (
                            <div
                              className={`space-y-2 ${deal?.enableConfiguration
                                ? "opacity-100"
                                : "opacity-60"
                                }`}
                            >
                              {items.map((item) => (
                                <div
                                  key={item.id}
                                  className="flex items-center justify-between gap-3 px-3 py-2 rounded-md bg-muted/30 border border-border"
                                >
                                  <span className="text-sm text-foreground truncate">
                                    {item.name}
                                  </span>
                                  <span className="text-sm font-medium text-foreground tabular-nums">
                                    {item.count}
                                  </span>
                                </div>
                              ))}
                            </div>
                          );
                        })()}
                      </div>
                      )}

                      {/* ================= Details ================= */}
                      {/* WhatsApp card — hidden from restricted accounts. It
                          exposes the outbound messaging setup and the full
                          template text sent to customers, which is internal
                          campaign configuration, not project reference. */}
                      {!masked && (
                      <div className="rounded-2xl border border-border bg-gradient-to-br from-emerald-50/50 via-background to-background p-5 shadow-sm transition-shadow hover:shadow-md">
                        {/* WhatsApp — mirrors the Configuration card's
                            Enabled/Disabled badge so both toggles read the same
                            way at a glance. */}
                        <SectionHeader
                          icon="MessageCircle"
                          tone="emerald"
                          title="WhatsApp Notification"
                        >
                          <span
                            className={`shrink-0 px-3 py-1 text-xs font-medium rounded-full ${deal?.sendWhatsappNotification
                              ? "bg-success/10 text-success"
                              : "bg-muted text-muted-foreground"
                              }`}
                          >
                            {deal?.sendWhatsappNotification
                              ? "Enabled"
                              : "Disabled"}
                          </span>
                        </SectionHeader>

                        {/* WhatsApp Template — preserve newlines and spacing
                              with whitespace-pre-wrap so templates with line
                              breaks render the way the rep wrote them. Dimmed
                              when sending is off: the text is still there, it
                              just isn't in use. */}
                        <ViewField
                          icon="FileText"
                          tone="emerald"
                          label="WhatsApp Template"
                          className={`md:col-span-2 ${deal?.sendWhatsappNotification
                            ? "opacity-100"
                            : "opacity-60"
                            }`}
                        >
                          <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-foreground">
                            {deal?.whatsappTemplate || "—"}
                          </p>
                        </ViewField>

                      </div>
                      )}
                    </div>
                  )}

                  {activeTab === "distribution" && (
                    <LeadDistributionPanel
                      deal={deal}
                      onUpdate={onUpdate}
                      users={users}
                    />
                  )}

                  {activeTab === "Teams" && (
                    <div className="space-y-6">
                      {/* ================= Assigned User ================= */}
                      <div className="rounded-2xl border border-border bg-gradient-to-br from-sky-50/50 via-background to-background p-5 shadow-sm transition-shadow hover:shadow-md">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                          {/* Assigned User */}
                          <div>
                            <p className="text-md text-muted-foreground">
                              Teams
                            </p>
                            <div className="flex flex-wrap gap-2 mt-2">
                              {deal?.teamsNames &&
                                Object.values(deal.teamsNames).map(
                                  (team, i) => (
                                    <span
                                      key={i}
                                      className="px-3 py-1 text-xs bg-primary text-white rounded-full"
                                    >
                                      {team}
                                    </span>
                                  ),
                                )}
                            </div>
                          </div>

                          {/* Followers */}
                          <div>
                            <p className="text-md text-muted-foreground mb-2">
                              Followers
                            </p>

                            <div className="flex flex-wrap gap-2">
                              {deal?.collaboratorsNames &&
                                Object.values(deal.collaboratorsNames).map((name, index) => (
                                  <span
                                    key={index}
                                    className="inline-flex items-center rounded-full border border-orange-300 bg-orange-50 px-3 py-1 text-sm font-medium text-orange-600 dark:text-orange-300"
                                  >
                                   {name}
                                  </span>
                                ))}
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}

            {isMassUpdate && (
              <>
                <p className="text-sm text-muted-foreground text-center pt-4 fw-bold">
                  Updating {selectedIds.length} selected Campaign
                </p>
                <form className="space-y-6 p-6" onSubmit={handleBulkUpdate}>
                  <div className="bg-card border border-border rounded-lg p-4 space-y-4">
                    <div className="grid grid-cols-2">
                      <div className="flex gap-3 items-center">
                        <input
                          type="checkbox"
                          checked={massFields.assignedUserId}
                          onChange={() => toggleMassField("assignedUserId")}
                        />
                        <Select
                          label="Assigned User"
                          value={formData.assignedUserId}
                          options={userOptions}
                          disabled={!massFields.assignedUserId}
                          onChange={(v) => handleChange("assignedUserId", v)}
                        />
                      </div>
                    </div>
                  </div>
                  <div className="flex justify-end gap-3">
                    <Button variant="ghost" onClick={onClose}>
                      Cancel
                    </Button>
                    <Button type="submit">
                      Update {selectedIds.length} Campaign
                    </Button>
                  </div>
                </form>
              </>
            )}
          </div>
        </div>
      </div>
    </>
  );
};

export default DealDrawer;
