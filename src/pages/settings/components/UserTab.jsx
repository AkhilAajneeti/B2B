import React, { useEffect, useState } from "react";
import { canCreate, canDelete, canEntityRecord, getStoredUser, isSupAdmin } from "../../../utils/permission.js";
import Icon from "../../../components/AppIcon";
import Image from "../../../components/AppImage";
import Button from "../../../components/ui/Button";
import Input from "../../../components/ui/Input";
import Select from "../../../components/ui/Select";
import Avatar from "react-avatar";
import TablePagination from "./TablePagination";
import {
  deleteUser,
  fetchUserById,
  updateUser,
} from "services/user.service";
import { createUser } from "services/setting.service";
import toast from "react-hot-toast";
import UserDetailsModal from "./models/UserDetailsModal";
import { DATE_FILTER_OPTIONS, matchesDateFilter, STATUS_FILTER_OPTIONS, todayLocal } from "../../../utils/dateFilter";
import { useQueryClient } from "@tanstack/react-query";
import { useUsers } from "../../../hooks/useUsers";
import { useTeams, useTeamUsers } from "../../../hooks/useTeams";
import { useRoles } from "../../../hooks/useRoles";
import { filter } from "d3";
// One accent hex drives the icon tile, the card wash, the corner glow and the
// hover halo — the same derivation as the dashboard KPIs, the project KPIs and
// the Team Performance tiles, so every stat row in the app matches.
const hexToRgba = (hex = "#3B82F6", a = 1) => {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const n = parseInt(full, 16);
  // eslint-disable-next-line no-bitwise
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
};

const UserTab = () => {
  const queryClient = useQueryClient();
  const { data: usersData, isLoading: usersLoading } = useUsers();
  const { data: teamsData } = useTeams();
  const { data: rolesData } = useRoles();
  const teamMembers = usersData?.list || [];
  const team = teamsData?.list || [];
  const role = rolesData?.list || [];

  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);
  const [filters, setFilters] = useState({
    search: "",
    dateType: "",
    statusType: "",
    // Team id, not a name. Resolved to a membership list via the API — see
    // teamMemberIds below for why this can't be matched against the user rows.
    teamId: "",
    dateFrom: "",
    dateTo: "",
    xDays: "",
  });
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [selectedUserId, setSelectedUserId] = useState(null);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isEdit, setIsEdit] = useState(false);
  // On edit, the password section stays locked (blurred) until the admin
  // explicitly opts in — most edits don't change the password.
  const [changePassword, setChangePassword] = useState(false);
  const [isShowDetails, setIsShowDetails] = useState(false);
  // The full edit form here changes type, teams, roles, lead allocation and
  // passwords — admin work. A non-admin may only change their own name, email
  // and mobile, and does that on the Profile page (field-checked there), so
  // their own row here gets View, not Edit (decided 2026-12-10).
  const canEditMember = (member) => {
    if (!canEntityRecord("User", "edit", member)) return false;
    if (isSupAdmin()) return true;
    return String(member?.id) !== String(getStoredUser()?.id);
  };
  const [selectedUser, setSelectedUser] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [detailsLoadingId, setDetailsLoadingId] = useState(null);
  const emptyEmail = () => ({ emailAddress: "", primary: true, optOut: false, invalid: false });
  const emptyPhone = () => ({ phoneNumber: "+91 ", type: "Mobile", primary: true });

  const [inviteData, setInviteData] = useState({
    userName: "",
    salutationName: "",
    firstName: "",
    lastName: "",
    title: "",
    emails: [emptyEmail()],
    phones: [emptyPhone()],
    gender: "",
    type: "regular",
    isActive: true,
    // On by default for a new user (decided 2026-12-10).
    leadAllocation: true,
    teamsIds: [],
    defaultTeamId: "",
    rolesIds: [],
    password: "",
    confirmPassword: "",
  });

  const hydrateEmails = (member) => {
    if (Array.isArray(member?.emailAddressData) && member.emailAddressData.length) {
      return member.emailAddressData.map((e) => ({
        emailAddress: e.emailAddress || "",
        primary: !!e.primary,
        optOut: !!e.optOut,
        invalid: !!e.invalid,
      }));
    }
    if (member?.emailAddress) {
      return [{ emailAddress: member.emailAddress, primary: true, optOut: false, invalid: false }];
    }
    return [emptyEmail()];
  };

  const hydratePhones = (member) => {
    if (Array.isArray(member?.phoneNumberData) && member.phoneNumberData.length) {
      return member.phoneNumberData.map((p) => ({
        phoneNumber: p.phoneNumber || "",
        type: p.type || "Mobile",
        primary: !!p.primary,
      }));
    }
    if (member?.phoneNumber) {
      return [{ phoneNumber: member.phoneNumber, type: "Mobile", primary: true }];
    }
    return [emptyPhone()];
  };

  // One place that maps a User record -> the invite/edit form shape.
  const buildInviteData = (u) => ({
    id: u.id,
    userName: u.userName || "",
    salutationName: u.salutationName || "",
    firstName: u.firstName || "",
    lastName: u.lastName || "",
    title: u.title || "",
    emails: hydrateEmails(u),
    phones: hydratePhones(u),
    gender: u.gender || "",
    type: u.type || "regular",
    isActive: u.isActive !== undefined ? !!u.isActive : true,
    // Only a missing value falls back to on; a stored `false` stays false.
    leadAllocation: u.cLeadAllocation !== undefined ? u.cLeadAllocation === true : true,
    teamsIds: u.teamsIds || (u.defaultTeamId ? [u.defaultTeamId] : []),
    defaultTeamId: u.defaultTeamId || "",
    rolesIds: u.rolesIds || [],
    password: "",
    confirmPassword: "",
  });

  const handleEdit = async (member) => {
    setIsEdit(true);
    setChangePassword(false); // editing shouldn't touch the password by default
    setIsInviteModalOpen(true);

    // Paint immediately from the list row so the modal isn't blank...
    setInviteData(buildInviteData(member));

    // ...then re-hydrate from the FULL record. The users list endpoint returns
    // a partial User: EspoCRM omits link-multiple fields (teamsIds / rolesIds)
    // and other secondary fields unless explicitly selected. Hydrating the form
    // from the row alone left those blank, which is why every edit forced you
    // to re-fill fields you hadn't touched.
    try {
      const full = await fetchUserById(member.id);
      if (full?.id) setInviteData(buildInviteData(full));
    } catch (err) {
      console.error("Failed to load full user for edit", err);
      toast.error("Couldn't load all user details — some fields may be blank");
    }
  };

  const handleChange = (key, value) => {
    setInviteData((prev) => ({
      ...prev,
      [key]: value,
    }));
  };
  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!inviteData.firstName || !inviteData.userName) {
      toast.error("First name and username are required");
      return;
    }

    // A NEW user must get a password. Nothing enforced this before: the
    // `required` prop on the two password Inputs is only used to draw the
    // asterisk (components/ui/Input.jsx does not forward it to the DOM, and
    // forwarding it there would switch on browser validation for every form
    // in the app), and the equality check below passes when both are empty.
    // So "Create User" with both boxes blank was submitted, and whether the
    // account ended up passwordless depended entirely on EspoCRM.
    //
    // Only on create: the edit form deliberately leaves the password section
    // locked and sends no password keys, which must keep working.
    if (!isEdit && !inviteData.password) {
      toast.error("Password is required");
      return;
    }

    if (inviteData.password !== inviteData.confirmPassword) {
      toast.error("Passwords do not match");
      return;
    }
    if (!inviteData.type) {
      toast.error("Please select user type");
      return;
    }
    if (!inviteData.teamsIds || inviteData.teamsIds.length === 0) {
      toast.error("Please select at least one team");
      return;
    }

    const cleanedEmails = inviteData.emails.filter((e) => e.emailAddress?.trim());
    const cleanedPhones = inviteData.phones.filter(
      (p) => (p.phoneNumber || "").replace(/\D/g, "").replace(/^91/, "").trim()
    );

    const teamsIds = inviteData.teamsIds || [];
    const defaultTeamId = inviteData.defaultTeamId || teamsIds[0] || null;

    const payload = {
      userName: inviteData.userName,
      salutationName: inviteData.salutationName || null,
      firstName: inviteData.firstName,
      lastName: inviteData.lastName,
      title: inviteData.title,
      emailAddress: cleanedEmails[0]?.emailAddress || "",
      emailAddressData: cleanedEmails,
      phoneNumber: cleanedPhones[0]?.phoneNumber || "",
      phoneNumberData: cleanedPhones,
      gender: inviteData.gender || null,
      type: inviteData.type,
      isActive: !!inviteData.isActive,
      cLeadAllocation: !!inviteData.leadAllocation,
      teamsIds,
      defaultTeamId,
      rolesIds: inviteData.rolesIds || [],
    };

    if (inviteData.password) {
      payload.password = inviteData.password;
      payload.passwordConfirm = inviteData.password;
    }

    try {
      setIsLoading(true);
      if (isEdit) {
        await updateUser(inviteData.id, payload);
        // Backend syncs cLeadAllocation to CUserProfile (2026-12-10).
        toast.success("User updated successfully ✅");
      } else {
        await createUser(payload);
        toast.success("User created successfully ✅");
      }

      queryClient.invalidateQueries({ queryKey: ["users"] });

      setIsInviteModalOpen(false);
    } catch (err) {
      // Surface the duplicate case specifically; keep a clean generic message
      // for everything else (don't leak raw backend bodies into the toast).
      const msg = String(err?.message || "");
      if (/already exist/i.test(msg)) {
        toast.error("User already exists");
      } else {
        toast.error(
          isEdit ? "Failed to update user ❌" : "Failed to create user ❌",
        );
      }
    } finally {
      setIsLoading(false);
    }
  };
  /**
   * Open the detail modal.
   *
   * OPEN FIRST, FETCH SECOND. This used to await the request and only then
   * set isShowDetails, so a tap did nothing visible for as long as the gateway
   * took — which reads as a dead button, and people tap again.
   *
   * The row we already hold carries name, email, username, role and status,
   * which is most of what the modal shows. It paints from that immediately and
   * the full record replaces it when it lands.
   */
  const fetchuserById = async (member) => {
    setSelectedUser(member); // paint from the row we already have
    setIsShowDetails(true); // ...and open now, not in 800ms

    try {
      setDetailsLoadingId(member.id);
      const data = await fetchUserById(member.id);

      // Merge rather than replace: if the detail response omits a field the
      // list row had, the modal would blank it out mid-view.
      setSelectedUser((prev) =>
        prev?.id === member.id ? { ...member, ...data } : prev,
      );
    } catch (err) {
      console.error("failed to fetch data", err);
      toast.error("Failed to load full user details");
    } finally {
      setDetailsLoadingId(null);
    }
  };

  const teamOptions = team?.map((t) => ({
    value: t.id,
    label: t.name,
  }));
  const roleOptions = role?.map((t) => ({
    value: t.id,
    label: t.name,
  }));
  /**
   * Members of the selected team, as a Set of user ids.
   *
   * WHY THIS IS A SEPARATE REQUEST rather than reading `m.teamsIds` off each
   * row: the users list endpoint does not return link-multiple fields. That is
   * the same fact documented on the edit handler above, which has to re-fetch
   * the full record to populate the Teams box. Filtering on `m.teamsIds` here
   * would therefore match nothing at all — and, being a filter, it would show
   * an empty table rather than an error, so it would look like "this team has
   * no users" instead of "this code is broken".
   *
   * `/team/{id}/users` is used instead. Not a new endpoint: it already backs
   * the Team filter on the Leads page, so it is proven against this backend.
   *
   * Costs nothing until a team is picked (`enabled: !!teamId` in the hook),
   * and the result is cached for 10 minutes, so flipping between teams is
   * mostly free.
   */
  const { data: teamUsersData, isPending: teamUsersPending } = useTeamUsers(
    filters.teamId,
  );

  const teamMemberIds = React.useMemo(() => {
    if (!filters.teamId) return null; // null = "no team filter", not "empty team"
    return new Set((teamUsersData?.list || []).map((u) => u.id));
  }, [filters.teamId, teamUsersData]);

  // True while a team is selected but its membership hasn't arrived yet. Every
  // other filter on this page is synchronous; without this the table would
  // flash "Users (0)" for the duration of the request, which reads as an empty
  // team. The table shows its loading state instead.
  const teamFilterPending = !!filters.teamId && teamUsersPending;

  const filteredMembers = React.useMemo(() => {
    const q = (filters.search || "").trim().toLowerCase();
    return (teamMembers || []).filter((m) => {
      if (teamMemberIds && !teamMemberIds.has(m?.id)) return false;
      if (q) {
        const name = (m?.name || "").toLowerCase();
        const userName = (m?.userName || "").toLowerCase();
        if (!name.includes(q) && !userName.includes(q)) return false;
      }
      if (!matchesDateFilter(m?.createdAt, filters)) return false;
      // Status filter — values come from STATUS_FILTER_OPTIONS
      // ("Active" / "InActive"). Match against the boolean isActive
      // flag on each user record. Empty string = no filter.
      if (filters.statusType === "Active" && !m?.isActive) return false;
      if (filters.statusType === "InActive" && m?.isActive) return false;
      return true;
    });
    // teamMemberIds is its own dependency: it arrives from the network AFTER
    // `filters` has already changed, so depending on `filters` alone would
    // leave the memo holding a stale, unfiltered list once the request landed.
  }, [teamMembers, filters, teamMemberIds]);

  const paginatedMembers = React.useMemo(() => {
    const startIndex = (currentPage - 1) * itemsPerPage;
    const endIndex = startIndex + itemsPerPage;
    return filteredMembers.slice(startIndex, endIndex);
  }, [filteredMembers, currentPage, itemsPerPage]);

  const handleFilterChange = (key, value) => {
    setFilters((prev) => {
      const next = { ...prev, [key]: value };
      if (key === "dateType") {
        next.dateFrom = "";
        next.dateTo = "";
        next.xDays = "";
      }
      return next;
    });
    setCurrentPage(1);
  };

  const clearFilters = () => {
    setFilters({ search: "", dateType: "", statusType: "", teamId: "", dateFrom: "", dateTo: "", xDays: "" });
    setCurrentPage(1);
  };

  const showDateInputs = ["on", "before", "after", "between"].includes(filters.dateType);
  const showXDaysInput = filters.dateType === "lastXDays";
  /**
   * "More filters" on phones only.
   *
   * The filter grid is grid-cols-1 below md, so all four controls stack and
   * the Users list itself is pushed off the bottom of a phone screen before
   * anyone has seen a single row. Search and Team cover most of what people
   * come here to do; Date and Status fold away behind a toggle.
   *
   * ONLY BELOW md. From md the grid is two columns and the whole set is two
   * rows, so there is nothing to save and a toggle would just be a control
   * hiding controls that already fit.
   */
  const [showMoreFilters, setShowMoreFilters] = useState(false);

  // Never leave a filter applied with no way to see it. If Date or Status is
  // set — restored, or set before the panel was collapsed — open the panel.
  // This only ever opens: collapsing stays the user's decision.
  useEffect(() => {
    if (filters.dateType || filters.statusType) setShowMoreFilters(true);
  }, [filters.dateType, filters.statusType]);

  const activeFiltersCount = [filters.search, filters.dateType, filters.statusType, filters.teamId].filter(Boolean).length;

  const [isInviteModalOpen, setIsInviteModalOpen] = useState(false);

  const typeOptions = [
    { value: "regular", label: "Regular" },
    { value: "admin", label: "Admin" },
    { value: "portal", label: "Portal" },
    { value: "api", label: "API" },
  ];
  const GenderOptions = [
    { value: "", label: "Not Set" },
    { value: "Male", label: "Male" },
    { value: "Female", label: "Female" },
    { value: "Neutral", label: "Neutral" },
  ];
  const SalutationOptions = [
    { value: "", label: "—" },
    { value: "Mr.", label: "Mr." },
    { value: "Mrs.", label: "Mrs." },
    { value: "Ms.", label: "Ms." },
    { value: "Dr.", label: "Dr." },
  ];
  const PhoneTypeOptions = [
    { value: "Mobile", label: "Mobile" },
    { value: "Office", label: "Office" },
    { value: "Home", label: "Home" },
    { value: "Fax", label: "Fax" },
    { value: "Other", label: "Other" },
  ];

  const handleInviteChange = (field, value) => {
    setInviteData((prev) => ({
      ...prev,
      [field]: value,
    }));
  };

  const updateEmailField = (index, field, value) => {
    setInviteData((prev) => {
      const emails = prev.emails.map((e, i) => (i === index ? { ...e, [field]: value } : e));
      if (field === "primary" && value) {
        emails.forEach((e, i) => { e.primary = i === index; });
      }
      return { ...prev, emails };
    });
  };
  const addEmail = () => {
    setInviteData((prev) => ({ ...prev, emails: [...prev.emails, emptyEmail()] }));
  };
  const removeEmail = (index) => {
    setInviteData((prev) => {
      const emails = prev.emails.filter((_, i) => i !== index);
      if (!emails.some((e) => e.primary) && emails.length) emails[0].primary = true;
      return { ...prev, emails: emails.length ? emails : [emptyEmail()] };
    });
  };

  const updatePhoneField = (index, field, value) => {
    setInviteData((prev) => {
      const phones = prev.phones.map((p, i) => (i === index ? { ...p, [field]: value } : p));
      if (field === "primary" && value) {
        phones.forEach((p, i) => { p.primary = i === index; });
      }
      return { ...prev, phones };
    });
  };
  const addPhone = () => {
    setInviteData((prev) => ({ ...prev, phones: [...prev.phones, emptyPhone()] }));
  };
  const removePhone = (index) => {
    setInviteData((prev) => {
      const phones = prev.phones.filter((_, i) => i !== index);
      if (!phones.some((p) => p.primary) && phones.length) phones[0].primary = true;
      return { ...prev, phones: phones.length ? phones : [emptyPhone()] };
    });
  };

  const handleRemoveUser = async () => {
    if (!selectedUserId) return;

    try {
      setIsLoading(true);

      await deleteUser(selectedUserId);

      toast.success("User deleted successfully ✅");

      queryClient.invalidateQueries({ queryKey: ["users"] });

      setIsDeleteModalOpen(false);
      setSelectedUserId(null);
    } catch (err) {
      toast.error("Failed to delete user ❌");
    } finally {
      setIsLoading(false);
    }
  };

  /**
   * "2026-05-05 10:59:51" -> "5 May 2026".
   *
   * The card showed the raw value, seconds and all, with no label — a
   * timestamp precise to the second for an account that was created months
   * ago, and nothing saying what the number meant.
   *
   * THE SPACE HAS TO BECOME A "T". `new Date("2026-05-05 10:59:51")` is not a
   * format the spec requires engines to accept; Chrome takes it, Safari
   * returns Invalid Date. The ISO form works everywhere.
   *
   * An unparseable value falls back to its date half rather than to nothing,
   * so a backend that changes format degrades to "2026-05-05" instead of a
   * blank space where a date should be.
   */
  const formatJoined = (raw) => {
    if (!raw) return "";
    const d = new Date(String(raw).replace(" ", "T"));
    if (Number.isNaN(d.getTime())) {
      // Only strip the time half when what is left actually looks like a
      // date. Splitting unconditionally turned "not a date" into "not",
      // which is a worse answer than showing the value as it came.
      const head = String(raw).split(" ")[0];
      return /^\d{4}-\d{2}-\d{2}$/.test(head) ? head : String(raw);
    }
    return d.toLocaleDateString(undefined, {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  };

  const getStatusBadge = (status) => {
    const statusConfig = {
      Active: {
        bg: "bg-success/10",
        text: "text-success",
        icon: "CheckCircle",
      },
      Invited: { bg: "bg-warning/10", text: "text-warning", icon: "Clock" },
      Inactive: {
        bg: "bg-muted",
        text: "text-muted-foreground",
        icon: "XCircle",
      },
    };

    const config = statusConfig?.[status] || statusConfig?.Inactive;

    return (
      <span
        className={`inline-flex items-center px-2 py-1 rounded-full text-xs font-medium ${config?.bg} ${config?.text}`}
      >
        <Icon name={config?.icon} size={12} className="mr-1" />
        {status}
      </span>
    );
  };

  // Avatar palette — same hash + colors as the deals/projects/charts
  // avatar pills so a user's color stays consistent across the app.
  const ASSIGNEE_PALETTE = [
    "#6366F1", "#22C55E", "#F59E0B", "#EF4444",
    "#06B6D4", "#8B5CF6", "#EC4899", "#14B8A6",
  ];
  const getNameColor = (name = "") => {
    let hash = 0;
    for (let i = 0; i < name.length; i++) hash = (hash + name.charCodeAt(i)) >>> 0;
    return ASSIGNEE_PALETTE[hash % ASSIGNEE_PALETTE.length];
  };
  const getInitials = (name = "") => {
    const parts = name.trim().split(/[\s_]+/);
    if (!parts[0]) return "?";
    if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
    return (
      parts[0].charAt(0) + parts[parts.length - 1].charAt(0)
    ).toUpperCase();
  };

  // EspoCRM `type` enum → pill palette. Admin gets a strong rose tint
  // (matches the brand maroon — signals elevated permission). Manager
  // and owner are commented as future-proofing in case the schema
  // changes; everything else falls back to slate.
  const getRolePillClass = (type) => {
    const map = {
      admin: "bg-rose-50 text-rose-700 dark:text-rose-300 border-rose-200",
      manager: "bg-indigo-50 text-indigo-700 dark:text-indigo-300 border-indigo-200",
      owner: "bg-amber-50 text-amber-700 dark:text-amber-300 border-amber-200",
      regular: "bg-slate-50 text-slate-700 border-slate-200",
      portal: "bg-cyan-50 text-cyan-700 dark:text-cyan-300 border-cyan-200",
      api: "bg-violet-50 text-violet-700 dark:text-violet-300 border-violet-200",
    };
    return map[type] || "bg-gray-50 text-gray-700 border-gray-200";
  };

  const totalPages = Math.ceil(filteredMembers?.length / itemsPerPage);
  const handlePageChange = (page) => {
    setCurrentPage(page);
  };

  const handleItemsPerPageChange = (newItemsPerPage) => {
    setItemsPerPage(newItemsPerPage);
    setCurrentPage(1);
  };
  useEffect(() => {
    setCurrentPage(1);
  }, [itemsPerPage]);
  const ROLES = ["apiread", "calling", "Executive", "Manager"];
  const generatePassword = (length = 10) => {
    const chars =
      "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*";
    let password = "";

    for (let i = 0; i < length; i++) {
      password += chars.charAt(Math.floor(Math.random() * chars.length));
    }

    return password;
  };
  const handleGeneratePassword = () => {
    const newPassword = generatePassword(12);

    setInviteData((prev) => ({
      ...prev,
      password: newPassword,
      confirmPassword: newPassword,
    }));

    toast.success("Password generated ✅");
  };
  const SkeletonRow = () => (
    <tr className="animate-pulse border-t border-border">

      {/* Company */}
      <td className="p-4">
        <div className="flex items-center space-x-3">
          <div className="w-8 h-8 bg-gray-300/60 rounded-lg"></div>
          <div>
            <div className="h-4 w-24 bg-gray-300/70 rounded mb-1"></div>
            <div className="h-3 w-32 bg-gray-300/50 rounded"></div>
          </div>
        </div>
      </td>

      {/* Industry */}
      <td className="p-4">
        <div className="h-4 w-20 bg-gray-300/60 rounded"></div>
      </td>

      {/* Type */}
      <td className="p-4">
        <div className="h-4 w-16 bg-gray-300/60 rounded"></div>
      </td>

      {/* status */}
      <td className="p-4">
        <div className="h-4 w-24 bg-gray-300/60 rounded"></div>
      </td>
      {/* Next Contact */}
      <td className="p-4">
        <div className="h-4 w-24 bg-gray-300/60 rounded"></div>
      </td>
      {/* Actions */}
      <td className="p-4">
        <div className="flex space-x-2">
          <div className="h-8 w-8 bg-gray-300/60 rounded"></div>
          <div className="h-8 w-8 bg-gray-300/60 rounded"></div>
        </div>
      </td>
    </tr>
  );
  return (
    <div>
      {/* Team Overview.
          No border or padding on a phone: the stat cards and the user cards
          below already draw their own, and a wrapper around them left two
          nested frames squeezing the content into the middle. The frame comes
          back from lg, where there is width to spare. */}
      <div className="lg:rounded-xl lg:border lg:border-border lg:bg-card lg:p-6">
        {/* Header.
            Stacks below sm. Side by side, the heading and its description
            take all the width they want (neither could shrink) and pushed
            the action button off the right edge of a phone — it rendered
            half-visible and partly unreachable. From sm there is room for
            the original row. */}
        <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-3 sm:gap-4">
            <Icon name="Users" size={24} className="shrink-0 text-primary" />
            {/* min-w-0 lets the text wrap instead of forcing the flex row
                wider than its container. */}
            <div className="min-w-0">
              <h3 className="text-lg font-semibold text-card-foreground">
                User Management
              </h3>
              <p className="text-sm text-muted-foreground">
                Manage users, roles, and permissions
              </p>
            </div>
          </div>
          {canCreate('User') && (
            <Button
              variant="default"
              onClick={() => {
                setIsEdit(false);
                setChangePassword(false);
                setInviteData({
                  userName: "",
                  salutationName: "",
                  firstName: "",
                  lastName: "",
                  title: "",
                  emails: [emptyEmail()],
                  phones: [emptyPhone()],
                  gender: "",
                  type: "regular",
                  isActive: true,
                  teamsIds: [],
                  defaultTeamId: "",
                  rolesIds: [],
                  password: "",
                  confirmPassword: "",
                });
                setIsInviteModalOpen(true);
              }}
              iconName="UserPlus"
              iconPosition="left"
              className="linearbg-1 w-full shrink-0 text-white hover:text-white sm:w-auto"
            >
              Create User
            </Button>
          )}
        </div>

        {/* Team Stats */}
        <div className="mb-6 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          {[
            {
              label: "Total Members",
              value: teamMembers?.length ?? 0,
              icon: "Users",
              accent: "#8A1B29",
            },
            {
              label: "Active",
              value: teamMembers?.filter((m) => m?.isActive)?.length ?? 0,
              icon: "CheckCircle",
              accent: "#10B981",
            },
            {
              label: "Regular",
              value:
                teamMembers?.filter((m) => m?.type === "regular")?.length ?? 0,
              icon: "Clock",
              accent: "#F59E0B",
            },
            {
              label: "Admins",
              value:
                teamMembers?.filter((m) => m?.type === "admin")?.length ?? 0,
              icon: "Shield",
              accent: "#6366F1",
            },
          ].map((c) => {
            const tint = hexToRgba(c.accent, 0.12); // icon tile
            const wash = hexToRgba(c.accent, 0.06); // the card's own gradient
            const blob = hexToRgba(c.accent, 0.22); // corner glow
            const glow = hexToRgba(c.accent, 0.35); // hover halo

            return (
              <div
                key={c.label}
                style={{
                  "--kpi-glow": glow,
                  backgroundImage: `linear-gradient(135deg, ${wash} 0%, transparent 60%)`,
                }}
                className="group relative h-full overflow-hidden rounded-2xl border border-border bg-card p-4 shadow-[0_1px_2px_rgba(16,24,40,.04),0_2px_8px_rgba(16,24,40,.05)] transition-all duration-300 ease-premium hover:-translate-y-1 hover:shadow-[0_1px_2px_rgba(16,24,40,.04),0_20px_44px_-16px_var(--kpi-glow)] motion-reduce:transition-none motion-reduce:hover:translate-y-0 sm:p-5"
              >
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -right-8 -top-8 h-28 w-28 rounded-full opacity-70 blur-2xl transition-opacity duration-300 group-hover:opacity-100 motion-reduce:transition-none"
                  style={{
                    background: `radial-gradient(circle, ${blob}, transparent 70%)`,
                  }}
                />

                <div className="relative flex flex-col gap-3 sm:flex-row sm:items-start sm:gap-4">
                  <span
                    className="grid h-10 w-10 shrink-0 place-items-center rounded-xl transition-transform duration-300 ease-premium group-hover:scale-105 motion-reduce:transition-none sm:h-12 sm:w-12"
                    style={{ backgroundColor: tint }}
                  >
                    <Icon name={c.icon} size={20} color={c.accent} />
                  </span>

                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                      {c.label}
                    </p>
                    <p className="mt-1.5 text-2xl font-bold leading-none tabular-nums tracking-tight text-foreground sm:text-3xl">
                      {c.value}
                    </p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Filters */}
        <div className="mb-4 rounded-2xl border border-border bg-card p-4">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-3">
              <h4 className="text-sm font-medium text-card-foreground">
                {/* The count is suppressed while the team membership request
                    is in flight. Showing "Users (0)" for that moment would
                    state, as fact, that the team is empty. */}
                Users ({teamFilterPending ? "…" : filteredMembers.length})
              </h4>
              {activeFiltersCount > 0 && (
                <>
                  <span className="px-2 py-0.5 bg-primary/10 text-primary text-xs font-medium rounded-full">
                    {activeFiltersCount} filter{activeFiltersCount !== 1 ? "s" : ""} active
                  </span>
                  <Button variant="ghost" size="sm" onClick={clearFilters} className="text-xs">
                    Clear all
                  </Button>
                </>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
            <Input
              type="search"
              placeholder="Search by name or user name..."
              value={filters.search}
              onChange={(e) => handleFilterChange("search", e?.target?.value)}
              className="lg:col-span-2"
            />
            {/* Teams — placed directly after Search, matching the Search →
                Client order agreed for the Leads filter bar.

                `searchable` because an org can run to dozens of teams and
                scrolling a bare list to find one is slower than typing three
                letters of it. Value is the team ID, which is what
                /team/{id}/users needs. */}
            <Select
              placeholder="Filter by Team"
              options={teamOptions}
              value={filters.teamId}
              onChange={(value) => handleFilterChange("teamId", value || "")}
              searchable
              clearable
            />
            {/* Date + Status, and the extra inputs the date mode brings with
                it, collapse together below md.

                `contents` rather than a plain wrapper: these are grid items,
                and a real box around them would make the pair occupy ONE cell
                instead of two. display:contents removes the wrapper from the
                layout entirely while still giving us something to toggle. */}
            <div className={showMoreFilters ? "contents" : "hidden md:contents"}>
            <Select
              placeholder="Filter by date"
              options={DATE_FILTER_OPTIONS}
              value={filters.dateType}
              onChange={(value) => handleFilterChange("dateType", value)}
              clearable
            />
            <Select
              placeholder="Filter by Status"
              options={STATUS_FILTER_OPTIONS}
              value={filters.statusType}
              onChange={(value) => handleFilterChange("statusType", value)}
              clearable
            />
            {showXDaysInput && (
              <Input
                type="number"
                placeholder="Enter days"
                value={filters.xDays}
                onChange={(e) => handleFilterChange("xDays", e?.target?.value)}
              />
            )}
            {showDateInputs && (
              <div className="flex gap-2">
                <Input
                  type="date"
                  max={todayLocal()}
                  value={filters.dateFrom}
                  onChange={(e) => handleFilterChange("dateFrom", e?.target?.value)}
                />
                {filters.dateType === "between" && (
                  <Input
                    type="date"
                    max={todayLocal()}
                    min={filters.dateFrom || undefined}
                    value={filters.dateTo}
                    onChange={(e) => handleFilterChange("dateTo", e?.target?.value)}
                  />
                )}
              </div>
            )}
            </div>

            {/* The toggle. Phones only, and it says what the NEXT tap does,
                not what state the panel is in. Sits last in the grid so it
                reads as the end of the filter set. */}
            <button
              type="button"
              onClick={() => setShowMoreFilters((v) => !v)}
              aria-expanded={showMoreFilters}
              className="md:hidden inline-flex items-center justify-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground hover:bg-muted"
            >
              <Icon name="SlidersHorizontal" size={15} />
              {showMoreFilters ? "Hide filters" : "More filters"}
              <Icon
                name="ChevronDown"
                size={15}
                className={`transition-transform ${showMoreFilters ? "rotate-180" : ""}`}
              />
            </button>
          </div>
        </div>

        {/* Team Members — cards on phones, table from lg.
            The table carries six columns; below lg it needed a horizontal
            scroller, and the columns that matter (role, status, actions) were
            the ones off-screen. */}
        <div className="space-y-3 lg:hidden">
          {usersLoading || teamFilterPending ? (
            Array.from({ length: 4 }).map((_, i) => (
              <div
                key={i}
                className="animate-pulse rounded-2xl border border-border bg-card p-4"
              >
                <div className="mb-2 h-4 w-32 rounded bg-muted" />
                <div className="h-3 w-44 rounded bg-muted/70" />
              </div>
            ))
          ) : !paginatedMembers?.length ? (
            <div className="rounded-2xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">
              No User Available
            </div>
          ) : (
            paginatedMembers.map((member) => (
              <div
                key={member?.id}
                className="rounded-2xl border border-border bg-card p-4 shadow-sm transition-shadow hover:shadow-md"
              >
                <div className="flex items-start gap-3">
                  <div className="h-11 w-11 shrink-0 overflow-hidden rounded-full">
                    {member?.avatar ? (
                      <Image
                        src={member.avatar}
                        alt={member?.name}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <Avatar
                        name={member?.name || member?.userName || "User"}
                        size="44"
                        round
                        textSizeRatio={2}
                        className="font-medium"
                      />
                    )}
                  </div>

                  {/* Identity: name, then the handle directly under it.
                      THE EMAIL MOVED OUT of this column — see below. Squeezed
                      in beside a 44px avatar and two action buttons it had
                      barely half the card to live in, so it truncated inside
                      the domain ("akhilaajneeti@gm…"), which is the least
                      useful place to cut an address. The handle is short and
                      never truncates, so it belongs here instead. */}
                  <div className="min-w-0 flex-1">
                    <p
                      className="cursor-pointer truncate font-semibold leading-tight text-card-foreground transition-colors hover:text-primary"
                      onClick={() => fetchuserById(member)}
                    >
                      {member?.name}
                    </p>
                    {member?.userName && (
                      <p className="truncate text-xs text-muted-foreground">
                        @{member.userName}
                      </p>
                    )}
                  </div>

                  {/* Actions stay on the card rather than behind a menu: with
                      two of them, a menu is an extra tap for nothing. */}
                  <div className="flex shrink-0 items-center gap-1">
                    {canEditMember(member) ? (
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleEdit(member)}
                        aria-label="Edit member"
                      >
                        <Icon name="Edit" size={16} />
                      </Button>
                    ) : (
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => fetchuserById(member)}
                        aria-label="View member"
                        loading={detailsLoadingId === member.id}
                      >
                        <Icon name="Eye" size={16} />
                      </Button>
                    )}
                    {canEntityRecord("User", "delete", member) && (
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => {
                          setSelectedUserId(member?.id);
                          setIsDeleteModalOpen(true);
                        }}
                        aria-label="Remove member"
                      >
                        <Icon name="Trash2" size={16} />
                      </Button>
                    )}
                  </div>
                </div>

                {/* Email on its own full-width row. It is the longest thing
                    on the card and the one people actually read, so it gets
                    the whole width before truncating — and the icon says what
                    it is even when the tail is cut. */}
                <div className="mt-2.5 flex items-center gap-2 text-sm text-muted-foreground">
                  <Icon name="Mail" size={14} className="shrink-0 opacity-70" />
                  <span className="truncate">{member?.emailAddress || "—"}</span>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border/60 pt-3">
                  {member?.type && (
                    <span
                      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wide ${getRolePillClass(
                        member.type,
                      )}`}
                    >
                      {member.type}
                    </span>
                  )}
                  {getStatusBadge(member?.isActive ? "Active" : "InActive")}
                  {member?.createdAt && (
                    // LABELLED. A bare date in the corner of a user card
                    // could be a join date, a last login or a password
                    // change; the word is what makes it information.
                    <span className="ml-auto whitespace-nowrap text-xs text-muted-foreground">
                      Added {formatJoined(member.createdAt)}
                    </span>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        <div className="hidden overflow-x-auto lg:block">
          <table className="w-full">
            <thead>
              <tr className="border-b border-border">
                <th className="text-left py-3 px-4 font-medium text-muted-foreground">
                  Name
                </th>
                <th className="text-left py-3 px-4 font-medium text-muted-foreground">
                  Role
                </th>
                <th className="text-left py-3 px-4 font-medium text-muted-foreground">
                  User Name
                </th>
                <th className="text-left py-3 px-4 font-medium text-muted-foreground">
                  Status
                </th>
                <th className="text-left py-3 px-4 font-medium text-muted-foreground">
                  Created At
                </th>
                <th className="text-right py-3 px-4 font-medium text-muted-foreground">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {usersLoading || teamFilterPending ? (
                Array.from({ length: 6 }).map((_, i) => <SkeletonRow key={i} />)
              ) : !paginatedMembers?.length ? (
                <tr>
                  <td colSpan="4">
                    <div className="flex items-center justify-center h-[200px] text-gray-400 text-sm">
                      No User Available
                    </div>
                  </td>
                </tr>
              ) : (
                paginatedMembers?.map((member) => (
                  <tr
                    key={member?.id}
                    className="cursor-pointer border-b border-border transition-smooth hover:bg-muted/50"
                  >
                    <td className="py-4 px-4">
                      <div className="flex items-center space-x-3">
                        <div className="w-10 h-10 rounded-full overflow-hidden flex items-center justify-center">
                          {member?.avatar ? (
                            <Image
                              src={member.avatar}
                              alt={member?.name}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <Avatar
                              name={member?.name || member?.userName || "User"}
                              size="40"
                              round
                              textSizeRatio={2}
                              className="font-medium"
                            />
                          )}
                        </div>

                        <div>
                          <p
                            className="cursor-pointer font-medium text-card-foreground transition-colors hover:text-primary hover:underline"
                            onClick={() => {
                              fetchuserById(member);
                            }}
                          >
                            {member?.name}
                          </p>
                          <p className="text-sm text-muted-foreground">
                            {member?.emailAddress}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="py-4 px-4">
                      {member?.type ? (
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold uppercase tracking-wide border ${getRolePillClass(
                            member.type,
                          )}`}
                        >
                          {member.type}
                        </span>
                      ) : (
                        <span className="text-sm text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="py-4 px-4">
                      {member?.userName ? (
                        <div className="inline-flex items-center gap-2 pl-1 pr-2.5 py-0.5 rounded-full bg-slate-50 border border-slate-200 hover:bg-slate-100 transition-colors max-w-full">
                          <span
                            className="w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold text-white shrink-0"
                            style={{
                              backgroundColor: getNameColor(member.userName),
                            }}
                          >
                            {getInitials(member.userName)}
                          </span>
                          <span className="text-sm font-medium text-slate-700 truncate">
                            {member.userName}
                          </span>
                        </div>
                      ) : (
                        <span className="text-sm text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="py-4 px-4">
                      {getStatusBadge(member?.isActive ? "Active" : "InActive")}
                    </td>
                    <td className="py-4 px-4">
                      <span className="text-sm text-muted-foreground">
                        {member?.createdAt}
                      </span>
                    </td>
                    <td className="py-4 px-4 text-right">
                      <div className="flex items-center justify-end space-x-2">
                        {canEditMember(member) ? (
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => handleEdit(member)}
                            aria-label="Edit member"
                          >
                            <Icon name="Edit" size={16} />
                          </Button>
                        ) : (
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => fetchuserById(member)}
                            aria-label="view member"
                            loading={detailsLoadingId === member.id}
                          >
                            <Icon name="Eye" size={16} />
                          </Button>
                        )}
                        {canEntityRecord('User', 'delete', member) && (
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => {
                              setSelectedUserId(member?.id);
                              setIsDeleteModalOpen(true);
                            }}
                            aria-label="Remove member"
                          >
                            <Icon name="Trash2" size={16} />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Teams Pagination */}
        <TablePagination
          currentPage={currentPage}
          totalPages={totalPages}
          totalItems={filteredMembers?.length}
          itemsPerPage={itemsPerPage}
          onPageChange={handlePageChange}
          onItemsPerPageChange={handleItemsPerPageChange}
        />
      </div>
      {/* Invite Modal */}

      {
        isInviteModalOpen && (
          <>
            {/* Overlay */}
            <div
              className="fixed inset-0 bg-black/50 z-50"
              onClick={() => setIsInviteModalOpen(false)}
            />

            {/* Modal Wrapper */}
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
              {/* Modal Box */}
              <div
                className="relative bg-card border border-border rounded-xl w-full max-w-4xl
                      max-h-[90vh] overflow-hidden shadow-xl"
              >
                {/* Header (Sticky) */}
                <div className="sticky top-0 bg-card z-10 flex items-center justify-between p-6 border-b border-border">
                  <h3 className="text-lg font-semibold text-card-foreground">
                    {isEdit ? "Update User" : "Create User"}
                  </h3>

                  <button
                    onClick={() => setIsInviteModalOpen(false)}
                    className="p-2 rounded-lg hover:bg-muted transition"
                  >
                    <Icon name="X" size={20} />
                  </button>
                </div>

                {/* Scrollable Body */}
                <div className="p-6 overflow-y-auto max-h-[calc(90vh-80px)]">
                  <form onSubmit={handleSubmit}>
                    <div className="space-y-4">
                      {/* Personal Info */}
                      <div className="bg-card border border-border rounded-lg p-4 space-y-4">
                        {/* User Name */}
                        <div className="grid grid-cols-2 gap-4">
                          <Input
                            label="User Name"
                            type="text"
                            value={inviteData?.userName}
                            onChange={(e) => {
                              // Normalize as the rep types: lowercase, and
                              // strip whitespace entirely rather than swapping
                              // it for an underscore. "Akhil Kumar" becomes
                              // "akhilkumar". Removing it also means a leading
                              // or trailing space (easy to hit when pasting a
                              // name) can't leave a stray "_" at either end,
                              // which the underscore version did.
                              const raw = e?.target?.value || "";
                              const normalized = raw
                                .toLowerCase()
                                .replace(/\s+/g, "");
                              handleInviteChange("userName", normalized);
                            }}
                            placeholder="username"
                            required
                          />
                        </div>

                        {/* Name (Salutation + First + Last) | Designation */}
                        <div className="grid grid-cols-2 gap-4">
                          <div>
                            <label className="text-sm font-medium mb-2 block">
                              Name <span className="text-destructive">*</span>
                            </label>
                            <div className="grid grid-cols-[90px_1fr_1fr] gap-2">
                              <Select
                                options={SalutationOptions}
                                value={inviteData?.salutationName}
                                onChange={(value) =>
                                  handleInviteChange("salutationName", value)
                                }
                                placeholder=""
                              />
                              <Input
                                type="text"
                                value={inviteData?.firstName}
                                onChange={(e) =>
                                  handleInviteChange("firstName", e?.target?.value)
                                }
                                placeholder="First Name"
                                required
                              />
                              <Input
                                type="text"
                                value={inviteData?.lastName}
                                onChange={(e) =>
                                  handleInviteChange("lastName", e?.target?.value)
                                }
                                placeholder="Last Name"
                              />
                            </div>
                          </div>
                          <Input
                            label="Designation"
                            type="text"
                            value={inviteData?.title}
                            onChange={(e) =>
                              handleInviteChange("title", e?.target?.value)
                            }
                            placeholder="Designation"
                          />
                        </div>

                        {/* Emails (multi) | Phones (multi) */}
                        <div className="grid grid-cols-2 gap-4">
                          {/* Emails */}
                          <div>
                            <label className="text-sm font-medium mb-2 block">Email</label>
                            <div className="space-y-2">
                              {inviteData.emails.map((email, idx) => (
                                <div key={idx} className="flex gap-2 items-start">
                                  <Input
                                    type="email"
                                    value={email.emailAddress}
                                    onChange={(e) =>
                                      updateEmailField(idx, "emailAddress", e?.target?.value)
                                    }
                                    placeholder="name@example.com"
                                    className="flex-1"
                                  />

                                  {inviteData.emails.length > 1 && (
                                    <button
                                      type="button"
                                      onClick={() => removeEmail(idx)}
                                      className="h-10 w-10 flex items-center justify-center rounded-md border border-border text-muted-foreground hover:bg-muted"
                                    >
                                      <Icon name="X" size={16} />
                                    </button>
                                  )}
                                </div>
                              ))}
                              <button
                                type="button"
                                onClick={addEmail}
                                className="h-10 w-10 flex items-center justify-center rounded-md border border-border text-muted-foreground hover:bg-muted"
                              >
                                <Icon name="Plus" size={16} />
                              </button>
                            </div>
                          </div>

                          {/* Phones */}
                          <div>
                            <label className="text-sm font-medium mb-2 block">Phone</label>
                            <div className="space-y-2">
                              {inviteData.phones.map((phone, idx) => (
                                <div key={idx} className="flex gap-2 items-start">
                                  <div className="w-28">
                                    <Select
                                      options={PhoneTypeOptions}
                                      value={phone.type}
                                      onChange={(value) =>
                                        updatePhoneField(idx, "type", value)
                                      }
                                    />
                                  </div>
                                  <Input
                                    type="tel"
                                    value={phone.phoneNumber}
                                    onChange={(e) =>
                                      updatePhoneField(idx, "phoneNumber", e?.target?.value)
                                    }
                                    placeholder="+91 00000 00000"
                                    className="flex-1"
                                  />

                                  {inviteData.phones.length > 1 && (
                                    <button
                                      type="button"
                                      onClick={() => removePhone(idx)}
                                      className="h-10 w-10 flex items-center justify-center rounded-md border border-border text-muted-foreground hover:bg-muted"
                                    >
                                      <Icon name="X" size={16} />
                                    </button>
                                  )}
                                </div>
                              ))}
                              <button
                                type="button"
                                onClick={addPhone}
                                className="h-10 w-10 flex items-center justify-center rounded-md border border-border text-muted-foreground hover:bg-muted"
                              >
                                <Icon name="Plus" size={16} />
                              </button>
                            </div>
                          </div>
                        </div>

                        {/* Gender */}
                        <div className="grid grid-cols-2 gap-4">
                          <Select
                            label="Gender"
                            options={GenderOptions}
                            value={inviteData?.gender}
                            onChange={(value) =>
                              handleInviteChange("gender", value)
                            }
                          />
                        </div>
                      </div>

                      {/* Teams and Access Control */}
                      <div className="bg-card border border-border rounded-lg p-4 space-y-4">
                        <label className="text-sm font-medium">Teams and Access Control</label>

                        {/* Type | Is Active */}
                        <div className="grid grid-cols-2 gap-4">
                          <Select
                            label="Type"
                            options={typeOptions}
                            value={inviteData?.type}
                            onChange={(value) =>
                              handleInviteChange("type", value)
                            }
                          />
                          <div>
                            <label className="text-sm font-medium mb-2 block">Is Active</label>
                            <Input
                              type="checkbox"
                              checked={!!inviteData?.isActive}
                              onChange={(e) =>
                                handleInviteChange("isActive", e?.target?.checked)
                              }
                            />
                          </div>
                        </div>

                        {/* Lead allocation — on by default for new users. */}
                        <div>
                          <label className="text-sm font-medium mb-2 block">Lead Allocation</label>
                          <label className="flex items-center gap-2 text-sm text-muted-foreground">
                            <Input
                              type="checkbox"
                              checked={!!inviteData?.leadAllocation}
                              onChange={(e) =>
                                handleInviteChange("leadAllocation", e?.target?.checked)
                              }
                            />
                            Assign new leads to this user
                          </label>
                        </div>

                        {/* Teams (multi) | Default Team */}
                        <div className="grid grid-cols-2 gap-4">
                          <Select
                            label="Teams"
                            multiple
                            searchable
                            options={teamOptions}
                            value={inviteData?.teamsIds}
                            onChange={(value) =>
                              handleInviteChange("teamsIds", value)
                            }
                          />
                          <Select
                            label="Default Team"
                            clearable
                            options={(teamOptions || []).filter((t) =>
                              (inviteData?.teamsIds || []).includes(t.value)
                            )}
                            value={inviteData?.defaultTeamId}
                            onChange={(value) =>
                              handleInviteChange("defaultTeamId", value)
                            }
                          />
                        </div>

                        {/* Roles (multi) */}
                        <div className="grid grid-cols-2 gap-4">
                          <Select
                            label="Roles"
                            multiple
                            searchable
                            options={roleOptions}
                            value={inviteData?.rolesIds}
                            onChange={(value) =>
                              handleInviteChange("rolesIds", value)
                            }
                          />
                        </div>
                      </div>
                      {/* Password — required on create, optional on edit. On
                          edit it stays blurred + inert behind a toggle so an
                          admin can't change it by accident, and an untouched
                          password is never sent in the payload. */}
                      {(() => {
                        const passwordLocked = isEdit && !changePassword;

                        return (
                          <div className="bg-card border border-border rounded-lg p-4 space-y-4">
                            <div className="flex items-center justify-between gap-3">
                              <div className="flex items-center gap-2">
                                <Icon
                                  name={passwordLocked ? "Lock" : "LockOpen"}
                                  size={16}
                                  className="text-muted-foreground"
                                />
                                <div>
                                  <h4 className="text-sm font-semibold text-foreground">
                                    Password
                                  </h4>
                                  {passwordLocked && (
                                    <p className="text-xs text-muted-foreground">
                                      Left unchanged — the current password stays.
                                    </p>
                                  )}
                                </div>
                              </div>

                              {isEdit && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant={changePassword ? "outline" : "default"}
                                  iconName={changePassword ? "X" : "KeyRound"}
                                  iconPosition="left"
                                  onClick={() => {
                                    const next = !changePassword;
                                    setChangePassword(next);
                                    if (!next) {
                                      // Re-locking clears the fields, so nothing
                                      // gets sent in the payload.
                                      setInviteData((prev) => ({
                                        ...prev,
                                        password: "",
                                        confirmPassword: "",
                                      }));
                                    }
                                  }}
                                >
                                  {changePassword ? "Cancel" : "Change Password"}
                                </Button>
                              )}
                            </div>

                            <div
                              className={
                                passwordLocked
                                  ? "pointer-events-none select-none opacity-60 blur-[3px] transition-all"
                                  : "transition-all"
                              }
                              aria-hidden={passwordLocked}
                            >
                              <div className="grid grid-cols-2 gap-2">
                                <div className="relative">
                                  <Input
                                    label="Password"
                                    type={showPassword ? "text" : "password"}
                                    value={inviteData?.password}
                                    onChange={(e) =>
                                      handleInviteChange("password", e?.target?.value)
                                    }
                                    required={!isEdit}
                                    disabled={passwordLocked}
                                  />
                                  <button
                                    type="button"
                                    tabIndex={passwordLocked ? -1 : 0}
                                    onClick={() => setShowPassword(!showPassword)}
                                    className="absolute right-3 top-[38px] text-muted-foreground hover:text-foreground"
                                  >
                                    <Icon
                                      name={showPassword ? "EyeOff" : "Eye"}
                                      size={18}
                                    />
                                  </button>
                                </div>

                                <div className="relative">
                                  <Input
                                    label="Confirm Password"
                                    type={showConfirmPassword ? "text" : "password"}
                                    value={inviteData?.confirmPassword}
                                    onChange={(e) =>
                                      handleInviteChange(
                                        "confirmPassword",
                                        e?.target?.value,
                                      )
                                    }
                                    required={!isEdit}
                                    disabled={passwordLocked}
                                  />
                                  <button
                                    type="button"
                                    tabIndex={passwordLocked ? -1 : 0}
                                    onClick={() =>
                                      setShowConfirmPassword(!showConfirmPassword)
                                    }
                                    className="absolute right-3 top-[38px] text-muted-foreground hover:text-foreground"
                                  >
                                    <Icon
                                      name={showConfirmPassword ? "EyeOff" : "Eye"}
                                      size={18}
                                    />
                                  </button>
                                </div>

                                <Button
                                  className="col-span-2"
                                  variant="default"
                                  onClick={handleGeneratePassword}
                                  loading={isLoading}
                                  iconName="Send"
                                  iconPosition="left"
                                  fullWidth
                                  type="button"
                                  disabled={passwordLocked}
                                >
                                  Generate Password
                                </Button>
                              </div>
                            </div>
                          </div>
                        );
                      })()}
                      <div className="flex space-x-3 pt-4">
                        <Button
                          variant="outline"
                          onClick={() => setIsInviteModalOpen(false)}
                          fullWidth
                        >
                          Cancel
                        </Button>
                        <Button
                          type="submit"
                          variant="default"
                          loading={isLoading}
                          iconName="Send"
                          iconPosition="left"
                          fullWidth
                        >
                          {isEdit ? "Update User" : "Create User"}
                        </Button>
                      </div>
                    </div>
                  </form>
                </div>
              </div>
            </div>
          </>
        )
      }
      {
        isShowDetails && selectedUser && (
          <UserDetailsModal
            user={selectedUser}
            onClose={() => setIsShowDetails(false)}
            getStatusBadge={getStatusBadge}
          />
        )
      }

      {
        isDeleteModalOpen && (
          <>
            {/* Overlay */}
            <div
              className="fixed inset-0 bg-black/50 z-50"
              onClick={() => setIsDeleteModalOpen(false)}
            />

            {/* Modal */}
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
              <div className="bg-card border border-border rounded-xl w-full max-w-md shadow-xl p-6">
                <div className="flex items-center space-x-3 mb-4">
                  <Icon name="AlertTriangle" size={24} className="text-error" />
                  <h3 className="text-lg font-semibold text-card-foreground">
                    Confirm Delete
                  </h3>
                </div>

                <p className="text-sm text-muted-foreground mb-6">
                  Are you sure you want to delete this user? This action cannot be
                  undone.
                </p>

                <div className="flex justify-end space-x-3">
                  <Button
                    variant="outline"
                    onClick={() => setIsDeleteModalOpen(false)}
                  >
                    Cancel
                  </Button>

                  <Button
                    variant="destructive"
                    onClick={handleRemoveUser}
                    loading={isLoading}
                  >
                    Delete
                  </Button>
                </div>
              </div>
            </div>
          </>
        )
      }
    </div >
  );
};

export default UserTab;
