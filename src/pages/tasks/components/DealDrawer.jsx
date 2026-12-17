import React, { useEffect, useState } from "react";
import Icon from "../../../components/AppIcon";
import Button from "../../../components/ui/Button";
import Select from "../../../components/ui/Select";
import Input from "components/ui/Input";
import toast from "react-hot-toast";
import Avatar from "react-avatar";
import { useUsers } from "hooks/useUsers";
import { useTeams } from "hooks/useTeams";
import { createLeadActivity, fetchLeads } from "services/leads.service";
import { fetchAccounts } from "services/account.service";
import { taskStreamById } from "services/tasks.service";
import { canEditRecord, isLeadVerifierOnly } from "utils/permission";
import { ParentSelectorModal } from "components/ParentSelectorModal";
import {
  toEspoDateTime as toEspoDateTimeUtc,
  fromEspoToLocalInput,
} from "../../pipeline/utils/dateHelpers";

/**
 * Maps an EspoCRM Task record onto this form's state shape.
 *
 * The two shapes genuinely differ, and every mismatch here used to destroy
 * data on save:
 *
 *   Espo              form state      why
 *   ----------------  --------------  ------------------------------------
 *   teamsIds[]        teamId          Task has no scalar team field; the
 *                                     payload re-wraps this id in an array.
 *   dateStart/dateEnd startDate/      different names AND different formats
 *                     dueDate         (Espo: "YYYY-MM-DD HH:mm:ss" UTC,
 *                                     input: local "YYYY-MM-DDTHH:mm")
 *   parentType/Id     parentName/     the state keys are swapped relative to
 *                     parentType      the wire format; handleSubmit swaps
 *                                     them back. Pre-existing, left as is.
 *
 * Reading the non-existent `deal.startDate` / `deal.dueDate` / `deal.teamId`
 * left those controls blank, and an empty value serialises to null, so merely
 * opening a task and pressing save cleared its dates and unassigned its team.
 *
 * MUST be used everywhere form state is seeded from a record — the effect
 * below AND the cancel-edit reset. The reset used to assign the raw record,
 * which reintroduced the same mismatch by a second route.
 */
const toFormData = (record) => {
  // Null-safe: the cancel-edit path can fire before a record has loaded, and
  // every field below then falls back to the same empty value the "add" mode
  // uses. fromEspoToLocalInput(undefined) is already "".
  const deal = record || {};
  return {
    name: deal.name || "",
    assignedUserId: deal.assignedUserId || "",
    teamId: deal.teamsIds?.[0] || "",
    status: deal.status || "",
    priority: deal.priority || "",
    // Exact inverse of the toEspoDateTime() applied on submit, so an untouched
    // date round-trips to the same instant.
    startDate: fromEspoToLocalInput(deal.dateStart),
    dueDate: fromEspoToLocalInput(deal.dateEnd),
    description: deal.description || "",
    parentName: deal.parentType || "",
    parentType: deal.parentId || "",
  };
};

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
  const [activeTab, setActiveTab] = useState("overview");
  const [isEditing, setIsEditing] = useState(false);
  // TeleCaller (2026-12-15): may update a task's status and its own text, not
  // who/when/what it is attached to. In the edit form Assigned User, Teams,
  // Start / Due Date and Parent are disabled; Mass Update offers Status only.
  const limited = isLeadVerifierOnly();

  // An edit left open (Edit pressed, drawer closed) must not carry into the
  // next opening — above all into Mass Update, where it rendered the single
  // edit form on top of the mass-update form. Every opening starts closed.
  useEffect(() => {
    if (isOpen && mode !== "add") setIsEditing(false);
  }, [isOpen, mode, deal?.id]);

  const [showParentModal, setShowParentModal] = useState(false);
  const [acc, setAcc] = useState([]);
  const [lead, setLead] = useState([]);
  const [contact, setContact] = useState([]);
  const [mockStream, setmockStream] = useState([]);
  const [showActivityForm, setActivityForm] = useState(false);
  const [activityText, setActivityText] = useState("");
  const [postingActivity, setPostingActivity] = useState(false);
  const { data: usersData } = useUsers();
  const { data: teamData } = useTeams();

  const limit = 10;
  const users = usersData?.list || [];
  const team = teamData?.list || [];
  const [formData, setFormData] = useState({
    name: "",
    assignedUserId: "",
    teamId: "",
    status: "",
    priority: "",
    startDate: "",
    dueDate: "",
    description: "",
    // ⚠️ NAMING GOTCHA — same inversion as meeting/DealDrawer.jsx.
    //   - `parentName` (state) → parentType (API entity type)
    //   - `parentType` (state) → parentId   (API record id)
    // Payload mapping in handleSubmit swaps them back so the wire
    // format is correct. Rename the STATE keys on next refactor.
    parentName: "",
    parentType: "",
  });
  useEffect(() => {
    if (mode === "add") {
      setFormData({
        name: "",
        assignedUserId: "",
        teamId: "",
        status: "",
        priority: "",
        startDate: "",
        dueDate: "",
        description: "",
        parentName: "", // Account | Lead | Contact (TYPE)
        parentType: "", // record ID
      });
    } else if (deal) {
      setFormData(toFormData(deal));
    }
  }, [deal, mode]);
  // mass update
  const isMassUpdate = mode === "mass-update";

  const [massFields, setMassFields] = useState({
    status: false,
    priority: false,
    assignedUserId: false,
    dueDate: false,
  });
  const toggleMassField = (field) => {
    setMassFields((prev) => ({ ...prev, [field]: !prev[field] }));
  };

  // fetching lead stream from id
  useEffect(() => {
    if (!isOpen || !deal?.id) return;

    const loadStream = async () => {
      try {
        const id = deal?.id;
        const res = await taskStreamById(id);
        setmockStream(res.list || []);
      } catch (err) {
        // Stream is a secondary feature — fail silently like the meeting drawer
        // does (which uses React Query and handles errors without toasting).
        // Users don't need an error every time they open a task.
        console.error("Failed to fetch streams", err);
      }
    };

    loadStream();
  }, [isOpen, deal?.id]);

  // mockactivities

  const STATUS_OPTIONS = [
    { value: "Not Started", label: "Not Started" },
    { value: "Started", label: "Started" },
    { value: "Completed", label: "Completed" },
    { value: "Canceled", label: "Canceled" },
    { value: "Deferred", label: "Deferred" },
  ];
  const Parent_OPTIONS = [
    // { value: "Account", label: "Account" },
    { value: "Lead", label: "Lead" },
  ];
  const SOURCE_OPTIONS = [
    { value: "Low", label: "Low" },
    { value: "Normal", label: "Normal" },
    { value: "High", label: "High" },
    { value: "Urgent", label: "Urgent" },
  ];

  useEffect(() => {
    const loadParentData = async () => {
      try {
        if (formData.parentName === "Account") {
          const res = await fetchAccounts({ limit: 200, page: 1 });
          setAcc(res.list || []);
        }

        if (formData.parentName === "Lead") {
          const res = await fetchLeads({ limit: 10, page: 1 });
          setLead(res.list || []);
        }

      } catch (err) {
        console.error("Parent fetch failed", err);
        toast.error(
          err?.status
            ? `Could not load leads (error ${err.status})`
            : "Could not load leads — check your connection",
        );
      }
    };

    // GUARDED ON isOpen. These drawers are mounted unconditionally by
    // their parent and hidden with a CSS transform rather than unmounted
    // (see the commented-out `if (!isOpen) return null` below), so without
    // this check the effect ran on every page load for a drawer nobody had
    // opened. The Leads page mounts DealDrawer, which mounts two of these,
    // so each visit fired two unnecessary /Lead requests — and when they
    // failed, three "Failed to load parent data" toasts appeared over a
    // page the user had not interacted with.
    if (isOpen && formData.parentName) {
      loadParentData();
    }
  }, [isOpen, formData.parentName]);
  const currentUserId = JSON.parse(localStorage.getItem("login_object"))?.id;
  // if (!isOpen) return null;
  const canEditDeal = (deal) =>
    canEditRecord("Task", deal) &&
    deal?.assignedUserId === currentUserId;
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

  const getStatusColor = (status) => {
    switch (status) {
      case "Not Started":
        return "bg-gray-100 text-gray-700";
      case "Started":
        return "bg-blue-100 text-blue-700 dark:text-blue-300";
      case "Completed":
        return "bg-green-100 text-green-700 dark:text-green-300";
      case "Cancelled":
        return "bg-red-100 text-red-700 dark:text-red-300";
      case "Deferred":
        return "bg-yellow-100 text-yellow-700 dark:text-yellow-300";
      default:
        return "bg-gray-100 text-gray-700";
    }
  };
  const getStageColor = (stage) => {
    const colors = {
      New: "bg-blue-100 text-blue-800 dark:text-blue-300",
      Interested: "bg-sky-100 text-sky-800 dark:text-sky-300",
      "Follow up": "bg-indigo-100 text-indigo-800 dark:text-indigo-300",
      Converted: "bg-green-100 text-green-800 dark:text-green-300",
      "Not interested": "bg-orange-100 text-orange-800 dark:text-orange-300",
      Broker: "bg-purple-100 text-purple-800 dark:text-purple-300",
      "Call Not Picked": "bg-red-100 text-red-800 dark:text-red-300",
      Invalid: "bg-gray-100 text-gray-700",
    };
    return colors?.[stage] || "bg-gray-100 text-gray-800";
  };

  const tabs = [
    { id: "overview", label: "Overview", icon: "Eye" },
    { id: "AssignedUsers", label: "Assigned User", icon: "Users" },
    { id: "stream", label: "Stream", icon: "Calendar" },

  ];

  const getActivityIcon = (type) => {
    switch (type) {
      case "Post":
        return "MessageSquare";
      case "Update":
        return "RefreshCcw";
      case "Assign":
        return "UserPlus";
      case "Create":
        return "PlusCircle";
      default:
        return "Activity";
    }
  };

  const getActivityIconColor = (type) => {
    switch (type) {
      case "Post":
        return "text-indigo-600 dark:text-indigo-300";
      case "Update":
        return "text-blue-600 dark:text-blue-300";
      case "Assign":
        return "text-purple-600 dark:text-purple-300";
      case "Create":
        return "text-green-600 dark:text-green-300";
      default:
        return "text-gray-500";
    }
  };

  const getActivityMessage = (stream) => {
    const { type, post, data, createdByName } = stream;

    if (type === "Post") {
      return post;
    }

    if (type === "Assign") {
      return `Assigned to ${data?.assignedUserName}`;
    }

    if (type === "Create") {
      return "Task was created";
    }

    if (type === "Update") {
      if (data?.value) {
        return `Status updated to ${data.value}`;
      }
      return "Task updated";
    }

    // The function param is named `stream` — the previous `activity.*`
    // references would throw `ReferenceError: activity is not defined`
    // and blank the Stream panel as soon as a Call- or Meeting-scoped
    // entry rendered.
    if (stream._scope === "Call") {
      return `${stream.direction || "Call"} call scheduled`;
    }

    if (stream._scope === "Meeting") {
      return "Meeting scheduled";
    }

    return "Activity updated";
  };

  const handleChange = (key, value) => {
    setFormData((prev) => ({ ...prev, [key]: value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!formData.name?.trim()) {
      toast.error("Task name is required");
      return;
    }

    const payload = {
      // ✅ TASK REQUIRED
      name: formData.name.trim(),
      status: formData.status || "Not Started",
      priority: formData.priority || "Normal",

      assignedUserId: formData.assignedUserId || null,

      // ✅ TASK expects ARRAY
      teamsIds: formData.teamId ? [formData.teamId] : [],

      // ✅ DATE FORMAT (EspoCRM Task)
      dateStart: toEspoDateTime(formData.startDate),
      dateEnd: toEspoDateTime(formData.dueDate),

      description: formData.description || "",

      // ✅ CORRECT parent mapping
      parentType: formData.parentName || null, // Account
      parentId: formData.parentType || null, // record ID

      attachmentsIds: [],
      reminders: [],
    };

    // TeleCaller: the locked fields are not just greyed out, they are never
    // SENT. Writing them back from the form would rewrite the task's teams to
    // its first team only and wipe its reminders (the form keeps neither).
    if (limited && mode !== "add") {
      [
        "assignedUserId",
        "teamsIds",
        "dateStart",
        "dateEnd",
        "parentType",
        "parentId",
        "attachmentsIds",
        "reminders",
      ].forEach((k) => delete payload[k]);
    }


    try {
      if (mode === "add") {
        // ✅ CREATE
        await onCreate(payload);
        toast.success("Task is  created");
      } else {
        // ✅ UPDATE (id MUST be passed)
        await onUpdate(deal.id, payload);
        toast.success("Task is  Updated");
      }

      onClose();
    } catch (err) {
      console.error("Task creation failed", err);
      toast.error("Task is not created");
    }
  };
  const handleBulkUpdate = async (e) => {
    e.preventDefault();

    const payload = {};

    if (massFields.status) payload.status = formData.status;
    if (massFields.priority && !limited) payload.priority = formData.priority;
    if (massFields.assignedUserId && !limited)
      payload.assignedUserId = formData.assignedUserId;
    if (massFields.dueDate && !limited) payload.dateEnd = toEspoDateTime(formData.dueDate);

    if (!Object.keys(payload).length) {
      toast.error("Select at least one field to update");
      return;
    }
    // Await so a failure can surface while the drawer is still mounted
    // and the error toast renders against a live tree.
    try {
      await onBulkUpdate(selectedIds, payload);
      onClose();
    } catch (err) {
      console.error("Bulk update failed", err);
    }
  };

  // activity operation -------
  const handleDelete = async (e, activity) => {
    e.stopPropagation();
    const ok = window.confirm(`Delete Activity ${activity?.createdByName}?`);
    if (!ok) return;
    await onDelete(activity.id); // 👈 parent ko bol rahe ho
  };
  const createStream = async () => {
    //post activity
    setActivityForm(true);
  };
  const handlePostActivity = async (e) => {
    e.preventDefault();

    if (!activityText.trim()) {
      toast.error("Comment cannot be empty");
      return;
    }

    try {
      setPostingActivity(true);

      const payload = {
        post: activityText,
        parentId: deal.id, // 👈 ID PAYLOAD me
        parentType: "Task", // 👈 MUST
        type: "Post",
        isInternal: false,
        attachmentsIds: [],
      };

      const newActivity = await createLeadActivity(payload);

      // 🔥 UI update instantly
      setmockStream((prev) => [newActivity, ...prev]);

      setActivityText("");
      setActivityForm(false);

      toast.success("Stream posted");
    } catch (err) {
      console.error(err);
      toast.error("Failed to Stream post activity");
    } finally {
      setPostingActivity(false);
    }
  };


  const userOptions = users
    ?.filter((u) => u?.isActive)
    ?.map((u) => ({
      value: u.id || u.userId,
      label: u.name || u.userName || u.fullName,
    }));

  const teamOptions = team?.map((t) => ({
    value: t.id || t.teamId,
    label: t.name || t.teamName,
  }));
  // Never in Mass Update — that mode has its own form (see the reset above).
  const showForm = mode !== "mass-update" && (mode === "add" || isEditing);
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


  const getParentTypeOptions = () => {
    let options = [];

    if (formData.parentName === "Lead") {
      options = lead?.map((item) => ({
        value: item.id,
        label: item.name,
      })) || [];

      // 🔥 add load more
      if (hasMoreLeads) {
        options.push({
          value: "__load_more__",
          label: "🔍 Load More Leads...",
        });
      }
    }
    return options;
  };

  const hasMoreLeads = lead?.length >= limit;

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
          <div className="flex items-center justify-between p-6 border-b border-border bg-gradient-to-br from-slate-50/60 to-transparent">
            <div className="flex items-center space-x-3">
              <h2 className="text-xl font-semibold text-foreground capitalize">
                {isMassUpdate
                  ? "Mass Update Tasks"
                  : mode === "add"
                    ? "Add Task"
                    : isEditing
                      ? "Edit Task"
                      : deal?.name}
              </h2>
              <span
                className={`inline-flex px-2 py-1 text-xs font-medium rounded-full ${getStatusColor(
                  deal?.status,
                )}`}
              >
                {deal?.status}
              </span>
            </div>
            <div className="flex items-center space-x-2">
              {!isMassUpdate && canEditDeal(deal) && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    if (isEditing) {
                      // Re-map rather than assigning the raw record: see
                      // toFormData. Assigning `deal` here put Espo field
                      // names into form state, so the next save wiped the
                      // task's dates and team even though the user had
                      // cancelled out of editing them.
                      setFormData(toFormData(deal));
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
                  <div className="bg-card border border-border rounded-lg p-4 space-y-4">
                    {/* Name */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <Input
                        label="Name *"
                        value={formData.name || ""}
                        onChange={(e) => handleChange("name", e.target.value)}
                      />
                    </div>
                  </div>

                  {/* ================= Assigned User ================= */}
                  <div className="grid grid-cols-2 gap-4">
                    <div className="bg-card border border-border rounded-lg p-4 space-y-4">
                      <Select
                        label="Assigned User"
                        value={formData.assignedUserId || ""}
                        options={userOptions} // 👉 later API se users
                        onChange={(value) =>
                          handleSelectChange("assignedUserId", value)
                        }
                        searchable
                        disabled={limited}
                      />
                    </div>
                    <div className="bg-card border border-border rounded-lg p-4 space-y-4">
                      <Select
                        label="Teams"
                        value={formData.teamId || ""}
                        options={teamOptions} // 👉 later API se teams
                        onChange={(value) =>
                          handleSelectChange("teamId", value)
                        }
                        searchable
                        disabled={limited}
                      />
                    </div>
                  </div>

                  {/* ================= Details ================= */}
                  <div className="bg-card border border-border rounded-lg p-4 space-y-4">
                    <h3 className="font-medium text-foreground">Details</h3>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <Select
                        label="Status"
                        value={formData.status || "New"}
                        options={STATUS_OPTIONS}
                        onChange={(value) => handleChange("status", value)}
                      />

                      <Select
                        label="priority"
                        value={formData.priority || ""}
                        options={SOURCE_OPTIONS}
                        onChange={(value) => handleChange("priority", value)}
                      />
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <Input
                          type="datetime-local"
                          label="Start Date"
                          disabled={limited}
                          value={formData.startDate || ""}
                          onChange={(e) =>
                            handleChange("startDate", e.target.value)
                          }
                        />
                      </div>
                      <div>
                        <Input
                          type="datetime-local"
                          label="Due Date"
                          disabled={limited}
                          value={formData.dueDate || ""}
                          onChange={(e) =>
                            handleChange("dueDate", e.target.value)
                          }
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <Select
                        label="Parent Name"
                        value={formData.parentName || ""}
                        options={Parent_OPTIONS}
                        disabled={limited}
                        onChange={(value) => {
                          handleChange("parentName", value);
                          handleChange("parentType", ""); // reset child dropdown
                        }}
                      />

                      <Select
                        label="Parent Type"
                        value={formData.parentType || ""}
                        options={getParentTypeOptions()}
                        disabled={limited || !formData.parentName}
                        onChange={(value) => {
                          if (value === "__load_more__") {
                            setShowParentModal(true); // 🔥 open modal
                          } else {
                            handleChange("parentType", value);
                          }
                        }}
                      />
                    </div>

                    <div className="col-span-2">
                      <textarea
                        className="w-full px-3 py-2 border border-border rounded-lg bg-background text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                        label="Description"
                        rows={4}
                        value={formData.description || ""}
                        placeholder="Description"
                        onChange={(e) =>
                          handleChange("description", e.target.value)
                        }
                      />
                    </div>
                  </div>

                  {/* ================= Actions ================= */}
                  <div className="flex justify-end gap-3">
                    <Button type="submit">Save Task</Button>
                  </div>
                </form>
              </div>
            )}
            {mode !== "add" && deal && !isEditing && (
              <>
                {/* Tabs */}
                <div className="flex items-center space-x-1 p-4 border-b border-border">
                  {tabs?.map((tab) => (
                    <button
                      key={tab?.id}
                      onClick={() => setActiveTab(tab?.id)}
                      className={`
                  flex items-center space-x-2 px-3 py-2 text-sm font-medium rounded-lg transition-smooth
                  ${activeTab === tab?.id
                          ? "bg-primary text-primary-foreground"
                          : "text-muted-foreground hover:text-foreground hover:bg-muted"
                        }
                `}
                    >
                      <Icon name={tab?.icon} size={16} />
                      <span>{tab?.label}</span>
                    </button>
                  ))}
                </div>

                {/* Content */}
                <div className="flex-1 overflow-y-auto p-6">
                  {activeTab === "overview" && (
                    <div className="space-y-6">
                      {/* ================= Overview ================= */}
                      <div className="border border-border rounded-xl overflow-hidden">
                        <div className="flex items-center gap-2 px-5 py-3 bg-slate-50/60 border-b border-border">
                          <Icon name="Calendar" size={16} className="text-slate-500" />
                          <h3 className="text-sm font-semibold text-foreground">Overview</h3>
                        </div>
                        <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-5">
                          {/* Name */}
                          <div className="flex items-start gap-3">
                            <Icon name="Type" size={14} className="text-slate-400 mt-0.5 shrink-0" />
                            <div className="min-w-0">
                              <p className="text-xs text-muted-foreground mb-0.5">
                                Name
                              </p>
                              <p className="text-sm text-foreground font-medium capitalize">
                                {deal?.name || "—"}
                              </p>
                            </div>
                          </div>

                          {/* Phone */}
                          <div className="flex items-start gap-3">
                            <Icon name="Link2" size={14} className="text-slate-400 mt-0.5 shrink-0" />
                            <div className="min-w-0">
                              <p className="text-xs text-muted-foreground mb-0.5">
                                Parent Name
                              </p>
                              {deal?.parentName ? (
                                <p className="text-sm text-primary hover:underline font-medium capitalize">
                                  {deal.parentName}
                                </p>
                              ) : (
                                <p className="text-sm text-foreground">—</p>
                              )}
                            </div>
                          </div>

                          {/* Email */}
                          <div className="flex items-start gap-3">
                            <Icon name="Activity" size={14} className="text-slate-400 mt-0.5 shrink-0" />
                            <div className="min-w-0">
                              <p className="text-xs text-muted-foreground mb-0.5">
                                Status
                              </p>
                              {deal?.status ? (
                                <p className="text-sm text-primary hover:underline break-all font-medium">
                                  {deal.status}
                                </p>
                              ) : (
                                <p className="text-sm text-foreground">—</p>
                              )}
                            </div>
                          </div>

                          {/* WhatsApp */}
                          <div className="flex items-start gap-3">
                            <Icon name="Flag" size={14} className="text-slate-400 mt-0.5 shrink-0" />
                            <div className="min-w-0">
                              <p className="text-xs text-muted-foreground mb-0.5">
                                Priority
                              </p>
                              {deal?.priority ? (
                                <p className="text-sm text-primary hover:underline break-all font-medium">
                                  {deal.priority}
                                </p>
                              ) : (
                                <p className="text-sm text-foreground">—</p>
                              )}
                            </div>
                          </div>

                          {/* Next Contact */}
                          <div className="flex items-start gap-3">
                            <Icon name="Calendar" size={14} className="text-slate-400 mt-0.5 shrink-0" />
                            <div className="min-w-0">
                              <p className="text-xs text-muted-foreground mb-0.5">
                                Date Start
                              </p>
                              <p className="text-sm text-foreground font-medium">
                                {deal?.dateStart
                                  ? formatDate(deal.dateStart)
                                  : "—"}
                              </p>
                            </div>
                          </div>

                          {/* Next Contact */}
                          <div className="flex items-start gap-3">
                            <Icon name="CalendarCheck" size={14} className="text-slate-400 mt-0.5 shrink-0" />
                            <div className="min-w-0">
                              <p className="text-xs text-muted-foreground mb-0.5">
                                Date Complete
                              </p>
                              <p className="text-sm text-foreground font-medium">
                                {deal?.dateEnd ? formatDate(deal.dateEnd) : "—"}
                              </p>
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* ================= Details ================= */}
                      <div className="border border-border rounded-xl overflow-hidden">
                        <div className="flex items-center gap-2 px-5 py-3 bg-slate-50/60 border-b border-border">
                          <Icon name="Info" size={16} className="text-slate-500" />
                          <h3 className="text-sm font-semibold text-foreground">Details</h3>
                        </div>

                        <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-5">
                          {/* Status */}
                          {/* Project Name */}
                          <div className="flex items-start gap-3">
                            <Icon name="UserCircle" size={14} className="text-slate-400 mt-0.5 shrink-0" />
                            <div className="min-w-0">
                              <p className="text-xs text-muted-foreground mb-0.5">
                                Created By
                              </p>
                              <p className="text-sm text-foreground font-medium capitalize">
                                {deal?.createdByName || "—"}
                              </p>
                            </div>
                          </div>

                          {/* Preference */}
                          <div className="flex items-start gap-3">
                            <Icon name="Clock" size={14} className="text-slate-400 mt-0.5 shrink-0" />
                            <div className="min-w-0">
                              <p className="text-xs text-muted-foreground mb-0.5">
                                Created At
                              </p>
                              <p className="text-sm text-foreground font-medium">
                                {deal?.createdAt
                                  ? formatDate(deal.createdAt)
                                  : "—"}
                              </p>
                            </div>
                          </div>

                          {/* Description */}
                          <div className="md:col-span-2 flex items-start gap-3">
                            <Icon name="AlignLeft" size={14} className="text-slate-400 mt-0.5 shrink-0" />
                            <div className="min-w-0 flex-1">
                              <p className="text-xs text-muted-foreground mb-0.5">
                                Description
                              </p>
                              <p className="text-sm text-foreground leading-relaxed first-letter:uppercase">
                                {deal?.description || "—"}
                              </p>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {activeTab === "AssignedUsers" && (
                    <div className="space-y-6">
                      {/* ================= Assigned User ================= */}
                      <div className="border border-border rounded-xl overflow-hidden">
                        <div className="flex items-center gap-2 px-5 py-3 bg-slate-50/60 border-b border-border">
                          <Icon name="Users" size={16} className="text-slate-500" />
                          <h3 className="text-sm font-semibold text-foreground">Assignment</h3>
                        </div>
                        <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-5">
                          {/* Assigned User */}
                          <div className="flex items-start gap-3">
                            <Icon name="UserCircle" size={14} className="text-slate-400 mt-0.5 shrink-0" />
                            <div className="min-w-0">
                              <p className="text-xs text-muted-foreground mb-0.5">
                                Assigned User
                              </p>
                              <p className="text-sm text-foreground font-medium capitalize">
                                {deal?.assignedUserName || "—"}
                              </p>
                            </div>
                          </div>

                          {/* Followers */}
                          <div className="flex items-start gap-3">
                            <Icon name="UserPlus" size={14} className="text-slate-400 mt-0.5 shrink-0" />
                            <div className="min-w-0">
                              <p className="text-xs text-muted-foreground mb-0.5">
                                Followers
                              </p>
                              {deal?.followersNames ? (
                                <div className="flex flex-wrap gap-2">
                                  {Object.entries(deal.followersNames).map(
                                    ([id, name]) => (
                                      <span
                                        key={id}
                                        className="text-sm text-primary font-medium capitalize"
                                      >
                                        {name}
                                      </span>
                                    ),
                                  )}
                                </div>
                              ) : (
                                <span className="text-sm text-foreground">—</span>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* ================= Audit Information ================= */}
                      <div className="border border-border rounded-xl overflow-hidden">
                        <div className="flex items-center gap-2 px-5 py-3 bg-slate-50/60 border-b border-border">
                          <Icon name="History" size={16} className="text-slate-500" />
                          <h3 className="text-sm font-semibold text-foreground">Audit Information</h3>
                        </div>

                        <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-5">
                          {/* Created */}
                          <div className="flex items-start gap-3">
                            <Icon name="PlusCircle" size={14} className="text-slate-400 mt-0.5 shrink-0" />
                            <div className="min-w-0">
                              <p className="text-xs text-muted-foreground mb-0.5">
                                Created
                              </p>
                              <p className="text-sm text-foreground font-medium">
                                {deal?.createdAt
                                  ? `${formatDate(deal.createdAt)} by ${deal?.createdByName || "—"}`
                                  : "—"}
                              </p>
                            </div>
                          </div>

                          {/* Modified */}
                          <div className="flex items-start gap-3">
                            <Icon name="Edit" size={14} className="text-slate-400 mt-0.5 shrink-0" />
                            <div className="min-w-0">
                              <p className="text-xs text-muted-foreground mb-0.5">
                                Last Modified
                              </p>
                              <p className="text-sm text-foreground font-medium">
                                {deal?.modifiedAt
                                  ? `${formatDate(deal.modifiedAt)} by ${deal?.modifiedByName || "—"}`
                                  : "—"}
                              </p>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {activeTab === "stream" && (
                    <div className="space-y-4">
                      <div className="flex items-center justify-between">
                        <h3 className="text-lg font-medium text-foreground">
                          Recent Activities
                        </h3>
                        <Button
                          variant="outline"
                          size="sm"
                          className={"bg-gradient-to-r from-violet-500 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 text-white hover:text-white border-0"}
                          onClick={createStream}
                        >
                          <Icon name="Plus" size={16} className="mr-1" />
                          Add Stream
                        </Button>
                      </div>
                      <div className="space-y-4">
                        {/* add activity form */}
                        {showActivityForm && (
                          <form onSubmit={handlePostActivity}>
                            <textarea
                              className="w-full px-3 py-2 border border-border rounded-lg bg-background text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                              label="Activity"
                              rows={4}
                              placeholder="Write Your Comment Here..."
                              value={activityText}
                              onChange={(e) => setActivityText(e.target.value)}
                            />
                            <div className="flex justify-end gap-2">
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => {
                                  setActivityForm(false);
                                  setActivityText("");
                                }}
                              >
                                Cancel
                                <Icon
                                  name="XCircle"
                                  size={16}
                                  className="mr-1"
                                />
                              </Button>

                              <Button
                                type="submit"
                                size="sm"
                                disabled={postingActivity}
                              >
                                Post
                                <Icon name="Send" size={16} className="mr-1" />
                              </Button>
                            </div>
                          </form>
                        )}
                        {(!mockStream || mockStream.length === 0) && (
                          <div className="relative overflow-hidden rounded-3xl border border-dashed border-violet-200 bg-gradient-to-br from-violet-50/40 via-white to-indigo-50/30 dark:from-card dark:via-card dark:to-card p-8 text-center">
                            <div className="absolute -top-12 -right-12 w-40 h-40 bg-violet-200/40 rounded-full blur-3xl pointer-events-none" />
                            <div className="relative inline-flex">
                              <div className="absolute inset-0 bg-gradient-to-br from-violet-400 to-indigo-500 rounded-2xl blur-md opacity-40 animate-pulse" />
                              <div className="relative w-16 h-16 rounded-2xl bg-gradient-to-br from-violet-500 to-indigo-600 flex items-center justify-center shadow-lg">
                                <Icon name="MessageSquare" size={28} className="text-white" />
                              </div>
                            </div>
                            <h4 className="mt-4 text-lg font-bold text-slate-900">No conversations yet</h4>
                            <p className="mt-1.5 text-sm text-slate-500 max-w-sm mx-auto">
                              Notes, updates, and team mentions about this task live here as a timeline.
                            </p>
                            <div className="mt-5 flex flex-wrap justify-center gap-1.5">
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 text-xs text-violet-700 dark:text-violet-300 bg-violet-100/70 rounded-full">
                                <Icon name="Sparkles" size={10} />Quick notes
                              </span>
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 text-xs text-indigo-700 dark:text-indigo-300 bg-indigo-100/70 rounded-full">
                                <Icon name="AtSign" size={10} />Mention teammates
                              </span>
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 text-xs text-slate-700 bg-slate-100 rounded-full">
                                <Icon name="Clock" size={10} />Auto-timestamped
                              </span>
                            </div>
                          </div>
                        )}
                        {mockStream?.map((stream) => (
                          <div
                            key={stream.id}
                            className="flex space-x-3 p-4 bg-muted/30 rounded-lg"
                          >
                            {/* AVATAR */}
                            <Avatar
                              name={stream.createdByName || "System"}
                              size="36"
                              round
                              textSizeRatio={2}
                              color={
                                stream.createdById === "system"
                                  ? "#9CA3AF"
                                  : undefined
                              }
                            />

                            {/* CONTENT */}
                            <div className="flex-1">
                              <div className="flex items-center justify-between">
                                <div className="flex items-center space-x-2">
                                  <h4 className="font-medium text-foreground">
                                    {stream.createdByName || "System"}
                                  </h4>

                                  <Icon
                                    name={getActivityIcon(stream.type)}
                                    size={14}
                                    className={getActivityIconColor(
                                      stream.type,
                                    )}
                                  />

                                  <span className="text-xs text-muted-foreground">
                                    {stream.type}
                                  </span>
                                </div>

                                <span className="text-xs text-muted-foreground">
                                  {formatDate(stream.createdAt)}
                                </span>
                                <div
                                  className={`flex items-center space-x-1 transition-opacity`}
                                >
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    onClick={(e) =>
                                      handleQuickAction(e, "edit", deal)
                                    }
                                    className="h-8 w-8"
                                  >
                                    <Icon name="Edit" size={14} />
                                  </Button>

                                  {/* <Button
                                    variant="ghost"
                                    size="icon"
                                    onClick={(e) => handleDelete(e, stream)}
                                    className="h-8 w-8 text-destructive hover:text-destructive"
                                  >
                                    <Icon name="Trash2" size={14} />
                                  </Button> */}
                                </div>
                              </div>

                              {/* MESSAGE */}
                              <p className="text-sm text-muted-foreground mt-1">
                                {getActivityMessage(stream)}
                              </p>

                              {/* STATUS BADGE */}
                              {stream?.data?.value && (
                                <span
                                  className={`inline-block mt-2 px-2 py-0.5 text-xs rounded-full ${getStatusColor(
                                    stream.data.value,
                                  )}`}
                                >
                                  {stream.data.value}
                                </span>
                              )}

                              {stream?.data?.statusValue && (
                                <span
                                  className={`inline-block mt-2 px-2 py-0.5 text-xs rounded-full ${getStatusColor(
                                    stream.data.statusValue,
                                  )}`}
                                >
                                  {stream.data.statusValue}
                                </span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                </div>
              </>
            )}

            {isMassUpdate && (
              <form onSubmit={handleBulkUpdate}>
                {/* Intro banner — soft rose/maroon palette matching the
                    project's brand primary. The Wand2 icon + the
                    "Toggle the fields…" instruction together replace
                    the previous "Updating N selected tasks" centered
                    line, which read as an afterthought. */}
                <div className="px-6 pt-4 pb-3">
                  <div className="rounded-xl bg-gradient-to-r from-rose-100/80 via-pink-100/70 to-rose-100/80 border border-rose-200/60 p-4 flex items-start gap-3">
                    <div className="w-10 h-10 rounded-full bg-card/80 ring-1 ring-rose-200 flex items-center justify-center text-[#AC2334] shrink-0">
                      <Icon name="Wand2" size={18} />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-[#AC2334]">
                        Updating {selectedIds.length} selected task
                        {selectedIds.length !== 1 ? "s" : ""}
                      </p>
                      <p className="text-xs text-rose-700/80 dark:text-rose-300/80 mt-0.5 leading-relaxed">
                        Toggle the fields you want to change — unchecked fields stay as they are on each record.
                      </p>
                    </div>
                  </div>
                </div>

                {/* Field toggle rows — each field is a self-contained
                    card with a maroon iOS-style switch, a label, and a
                    will-update/skip status hint. Active cards use a
                    rose border + white bg; inactive cards stay muted so
                    the rep can scan which fields will be applied. */}
                <div className="px-6 pb-4 space-y-3">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {/* Status */}
                    <div
                      className={`rounded-xl border p-3 transition-colors ${
                        massFields.status
                          ? "bg-card border-rose-300 shadow-sm"
                          : "bg-slate-50/60 border-slate-200"
                      }`}
                    >
                      <div className="flex items-center gap-3 mb-2">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={massFields.status}
                          onClick={() => toggleMassField("status")}
                          className={`relative inline-flex h-6 w-10 items-center rounded-full transition-colors shrink-0 ${
                            massFields.status ? "bg-[#AC2334]" : "bg-slate-300"
                          }`}
                        >
                          <span
                            className={`inline-block h-4 w-4 rounded-full bg-card shadow ring-1 ring-black/5 transition-transform ${
                              massFields.status ? "translate-x-5" : "translate-x-1"
                            }`}
                          />
                        </button>
                        <span className="text-sm font-medium text-foreground flex-1">
                          Status
                        </span>
                        <span
                          className={`text-[9px] uppercase font-semibold tracking-wider ${
                            massFields.status ? "text-[#AC2334]" : "text-slate-400"
                          }`}
                        >
                          {massFields.status ? "Will update" : "Skip"}
                        </span>
                      </div>
                      <Select
                        value={formData.status}
                        options={STATUS_OPTIONS}
                        disabled={!massFields.status}
                        onChange={(v) => handleChange("status", v)}
                      />
                    </div>

                    {/* Priority — TeleCaller: Status only, so no Priority. */}
                    {!limited && (
                    <div
                      className={`rounded-xl border p-3 transition-colors ${
                        massFields.priority
                          ? "bg-card border-rose-300 shadow-sm"
                          : "bg-slate-50/60 border-slate-200"
                      }`}
                    >
                      <div className="flex items-center gap-3 mb-2">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={massFields.priority}
                          onClick={() => toggleMassField("priority")}
                          className={`relative inline-flex h-6 w-10 items-center rounded-full transition-colors shrink-0 ${
                            massFields.priority ? "bg-[#AC2334]" : "bg-slate-300"
                          }`}
                        >
                          <span
                            className={`inline-block h-4 w-4 rounded-full bg-card shadow ring-1 ring-black/5 transition-transform ${
                              massFields.priority ? "translate-x-5" : "translate-x-1"
                            }`}
                          />
                        </button>
                        <span className="text-sm font-medium text-foreground flex-1">
                          Priority
                        </span>
                        <span
                          className={`text-[9px] uppercase font-semibold tracking-wider ${
                            massFields.priority ? "text-[#AC2334]" : "text-slate-400"
                          }`}
                        >
                          {massFields.priority ? "Will update" : "Skip"}
                        </span>
                      </div>
                      <Select
                        value={formData.priority}
                        options={SOURCE_OPTIONS}
                        disabled={!massFields.priority}
                        onChange={(v) => handleChange("priority", v)}
                      />
                    </div>
                    )}
                  </div>

                  {/* TeleCaller: Status only — no Assigned User / Due Date. */}
                  {!limited && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {/* Assigned User */}
                    <div
                      className={`rounded-xl border p-3 transition-colors ${
                        massFields.assignedUserId
                          ? "bg-card border-rose-300 shadow-sm"
                          : "bg-slate-50/60 border-slate-200"
                      }`}
                    >
                      <div className="flex items-center gap-3 mb-2">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={massFields.assignedUserId}
                          onClick={() => toggleMassField("assignedUserId")}
                          className={`relative inline-flex h-6 w-10 items-center rounded-full transition-colors shrink-0 ${
                            massFields.assignedUserId ? "bg-[#AC2334]" : "bg-slate-300"
                          }`}
                        >
                          <span
                            className={`inline-block h-4 w-4 rounded-full bg-card shadow ring-1 ring-black/5 transition-transform ${
                              massFields.assignedUserId ? "translate-x-5" : "translate-x-1"
                            }`}
                          />
                        </button>
                        <span className="text-sm font-medium text-foreground flex-1">
                          Assigned User
                        </span>
                        <span
                          className={`text-[9px] uppercase font-semibold tracking-wider ${
                            massFields.assignedUserId ? "text-[#AC2334]" : "text-slate-400"
                          }`}
                        >
                          {massFields.assignedUserId ? "Will update" : "Skip"}
                        </span>
                      </div>
                      <Select
                        value={formData.assignedUserId}
                        options={userOptions}
                        disabled={!massFields.assignedUserId}
                        onChange={(v) => handleChange("assignedUserId", v)}
                        searchable
                      />
                    </div>

                    {/* Due Date */}
                    <div
                      className={`rounded-xl border p-3 transition-colors ${
                        massFields.dueDate
                          ? "bg-card border-rose-300 shadow-sm"
                          : "bg-slate-50/60 border-slate-200"
                      }`}
                    >
                      <div className="flex items-center gap-3 mb-2">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={massFields.dueDate}
                          onClick={() => toggleMassField("dueDate")}
                          className={`relative inline-flex h-6 w-10 items-center rounded-full transition-colors shrink-0 ${
                            massFields.dueDate ? "bg-[#AC2334]" : "bg-slate-300"
                          }`}
                        >
                          <span
                            className={`inline-block h-4 w-4 rounded-full bg-card shadow ring-1 ring-black/5 transition-transform ${
                              massFields.dueDate ? "translate-x-5" : "translate-x-1"
                            }`}
                          />
                        </button>
                        <span className="text-sm font-medium text-foreground flex-1">
                          Due Date
                        </span>
                        <span
                          className={`text-[9px] uppercase font-semibold tracking-wider ${
                            massFields.dueDate ? "text-[#AC2334]" : "text-slate-400"
                          }`}
                        >
                          {massFields.dueDate ? "Will update" : "Skip"}
                        </span>
                      </div>
                      <Input
                        type="datetime-local"
                        value={formData.dueDate}
                        disabled={!massFields.dueDate}
                        onChange={(e) =>
                          handleChange("dueDate", e.target.value)
                        }
                      />
                    </div>
                  </div>
                  )}
                </div>

                {/* Footer — Cancel + maroon-gradient submit (uses
                    project's `linearbg-1` class to match every other
                    primary CTA across the app). */}
                <div className="px-6 py-4 border-t border-border flex justify-end gap-3 bg-card">
                  <Button type="button" variant="outline" onClick={onClose}>
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    className="linearbg-1 text-white hover:text-white border-0"
                  >
                    Update {selectedIds.length} Task
                    {selectedIds.length !== 1 ? "s" : ""}
                  </Button>
                </div>
              </form>
            )}
          </div>
        </div>
        <ParentSelectorModal
          open={showParentModal}
          type={formData.parentName}
          onClose={() => setShowParentModal(false)}
          onSelect={(item) => {
            setLead((prev) => {
              const exists = prev.find((i) => i.id === item.id);

              if (exists) return prev;

              return [item, ...prev];
            });

            handleChange("parentType", item.id);
          }}
        />
      </div>
    </>
  );
};

export default DealDrawer;
