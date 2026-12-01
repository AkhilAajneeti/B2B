import React, { useEffect, useState } from "react";
import { canCreate, canEntityRecord } from "../../../utils/permission.js";
import Icon from "../../../components/AppIcon";
import Image from "../../../components/AppImage";
import Button from "../../../components/ui/Button";
import Input from "../../../components/ui/Input";
import Avatar from "react-avatar";
import ReactSelect from "react-select";
import CreatableSelect from "react-select/creatable";
import TablePagination from "./TablePagination";
import {
  createTeam,
  deleteTeam,
  fetchTeamUser,
  updateTeam,
} from "services/team.service";
import toast from "react-hot-toast";
import Select from "../../../components/ui/Select";
import { DATE_FILTER_OPTIONS, matchesDateFilter, todayLocal } from "../../../utils/dateFilter";
import { useQueryClient } from "@tanstack/react-query";
import { useTeams } from "../../../hooks/useTeams";
import { useRoles } from "../../../hooks/useRoles";
/**
 * Team membership cache.
 *
 * Module-level on purpose: component state would be thrown away every time
 * the settings tab unmounts, which is exactly when someone is most likely to
 * come back and open the same team again. Five minutes is long enough to make
 * repeat opens instant and short enough that an edit elsewhere surfaces soon.
 */
const TEAM_USERS_TTL = 1000 * 60 * 5;
const teamUsersCache = new Map();

const readTeamUsers = (id) => {
  const hit = teamUsersCache.get(id);
  if (!hit) return null;
  if (Date.now() - hit.at > TEAM_USERS_TTL) {
    teamUsersCache.delete(id);
    return null;
  }
  return hit.list;
};

const writeTeamUsers = (id, list) =>
  teamUsersCache.set(id, { list, at: Date.now() });

/** Drop a team's cached members after it is edited or deleted. */
const invalidateTeamUsers = (id) => {
  if (id) teamUsersCache.delete(id);
  else teamUsersCache.clear();
};

/** Three dots that lift in sequence, left to right. */
const DotsLoader = ({ label = "Loading" }) => (
  <div
    className="flex flex-col items-center justify-center gap-3 py-10"
    role="status"
    aria-live="polite"
  >
    <span className="dot-wave flex items-end gap-1.5">
      <span className="h-2.5 w-2.5 rounded-full bg-primary" />
      <span className="h-2.5 w-2.5 rounded-full bg-primary" />
      <span className="h-2.5 w-2.5 rounded-full bg-primary" />
    </span>
    <span className="text-xs text-muted-foreground">{label}</span>
  </div>
);

const TeamsTab = () => {
  const queryClient = useQueryClient();
  const { data: teamsData, isLoading: teamsLoading } = useTeams();
  const { data: rolesData } = useRoles();
  const teamMembers = teamsData?.list || [];
  const role = rolesData?.list || [];

  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);
  const [filters, setFilters] = useState({
    search: "",
    dateType: "",
    dateFrom: "",
    dateTo: "",
    xDays: "",
  });
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [selectedUserId, setSelectedUserId] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isEdit, setIsEdit] = useState(false);
  const [isShowDetails, setIsShowDetails] = useState(false);
  const [selectedUser, setSelectedUser] = useState(null);
  const [teamLoading, setTeamLoading] = useState(false);
  const [isTeamModalOpen, setIsTeamModalOpen] = useState(false);
  const [selectedTeam, setSelectedTeam] = useState(null);
  const [teamUsers, setTeamUsers] = useState([]);
  const [inviteData, setInviteData] = useState({
    id: null,
    name: "",
    positionList: [], // ✅ array
    description: "",
    rolesIds: [], // ✅ array
    rolesNames: {},
  });
  /** The empty form. Kept separate so create always starts from it. */
  const emptyInviteData = {
    id: null,
    name: "",
    positionList: [],
    description: "",
    rolesIds: [],
    rolesNames: {},
  };

  /**
   * Opens the modal in CREATE mode.
   *
   * Must reset both `isEdit` and `inviteData`. The button used to only call
   * setIsInviteModalOpen(true), so after editing a team the modal reopened
   * still holding that team's id with isEdit true — it said "Update Team" and
   * a save PUT over the previously edited team instead of creating a new one.
   */
  const handleOpenCreate = () => {
    setIsEdit(false);
    setInviteData(emptyInviteData);
    setIsInviteModalOpen(true);
  };

  const handleEdit = (member) => {
    setIsEdit(true);
    setIsInviteModalOpen(true);

    setInviteData({
      id: member.id,
      name: member.name || "",
      positionList: member.positionList || [],
      description: member.description || "",
      rolesIds: member.rolesIds || [],
      rolesNames: member.rolesNames || {},
    });
  };

  const handleChange = (key, value) => {
    setInviteData((prev) => ({
      ...prev,
      [key]: value,
    }));
  };
  const handleSubmit = async (e) => {
    e.preventDefault();
    const payload = {
      name: inviteData.name || "",
      positionList: inviteData.positionList || [],
      description: inviteData.description || "",
      rolesIds: inviteData.rolesIds || [],
      rolesNames: inviteData.rolesNames || {},
    };

    try {
      setIsLoading(true);
      // await createUser(payload);
      if (isEdit) {
        await updateTeam(inviteData.id, payload);
        // An edit can change who is in the team, so the cached member list
        // for it is no longer trustworthy.
        invalidateTeamUsers(inviteData.id);
        toast.success("Team updated successfully ✅");
      } else {
        await createTeam(payload);
        toast.success("Team created successfully ✅");
      }

      queryClient.invalidateQueries({ queryKey: ["teams"] });

      setIsInviteModalOpen(false);
    } catch (err) {
      toast.error("Failed to create team ❌");
    } finally {
      setIsLoading(false);
    }
  };

  /**
   * Open a team's member list.
   *
   * OPEN FIRST, FETCH SECOND. This used to await fetchTeamUser and only then
   * set isTeamModalOpen, so a tap did nothing visible for as long as the
   * gateway took — which reads as a dead control, and people tap again.
   *
   * Cached because membership rarely changes: a repeat open paints instantly
   * from the previous result and revalidates behind it, so a stale list is
   * never what you are left looking at. The cache is module-level so it also
   * survives switching tabs and coming back.
   */
  const handleTeamClick = async (team) => {
    setSelectedTeam(team);

    const cached = readTeamUsers(team.id);
    setTeamUsers(cached ?? []);
    setIsTeamModalOpen(true);

    // Only show the spinner when there is nothing to show meanwhile.
    if (!cached) setTeamLoading(true);

    try {
      const data = await fetchTeamUser(team.id);
      const list = data.list || [];
      writeTeamUsers(team.id, list);
      // Guarded on the id: a slow response for one team must not overwrite a
      // different team the user has since opened.
      setSelectedTeam((current) => {
        if (current?.id === team.id) setTeamUsers(list);
        return current;
      });
    } catch (err) {
      // With a cached list on screen this is a background refresh that failed,
      // not a failure to open — so it does not deserve the same alarm.
      if (!cached) toast.error("Failed to load team members ❌");
    } finally {
      setTeamLoading(false);
    }
  };
  const roleOptions = role?.map((t) => ({
    value: t.id,
    label: t.name,
  }));
  const filteredMembers = React.useMemo(() => {
    const q = (filters.search || "").trim().toLowerCase();
    return (teamMembers || []).filter((m) => {
      if (q) {
        const name = (m?.name || "").toLowerCase();
        if (!name.includes(q)) return false;
      }
      if (!matchesDateFilter(m?.createdAt, filters)) return false;
      return true;
    });
  }, [teamMembers, filters]);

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
    setFilters({ search: "", dateType: "", dateFrom: "", dateTo: "", xDays: "" });
    setCurrentPage(1);
  };

  const showDateInputs = ["on", "before", "after", "between"].includes(filters.dateType);
  const showXDaysInput = filters.dateType === "lastXDays";
  const activeFiltersCount = [filters.search, filters.dateType].filter(Boolean).length;

  const [isInviteModalOpen, setIsInviteModalOpen] = useState(false);

  const handleInviteChange = (field, value) => {
    setInviteData((prev) => ({
      ...prev,
      [field]: value,
    }));
  };

  const handleRemoveTeam = async () => {
    if (!selectedUserId) return;

    try {
      setIsLoading(true);

      await deleteTeam(selectedUserId);
      invalidateTeamUsers(selectedUserId);

      toast.success("Team deleted successfully ✅");

      queryClient.invalidateQueries({ queryKey: ["teams"] });

      setIsDeleteModalOpen(false);
      setSelectedUserId(null);
    } catch (err) {
      toast.error("Failed to delete team ❌");
    } finally {
      setIsLoading(false);
    }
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
      {/* Team Overview */}
      <div className="lg:rounded-xl lg:border lg:border-border lg:bg-card lg:p-6">
        {/* Header. Stacks below sm — same reason as the Users tab: the
            heading pair could not shrink, so the action button was pushed
            off the right edge of a phone. */}
        <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-3 sm:gap-4">
            <Icon name="Users" size={24} className="shrink-0 text-primary" />
            <div className="min-w-0">
              <h3 className="text-lg font-semibold text-card-foreground">
                Team Management
              </h3>
              <p className="text-sm text-muted-foreground">
                Manage teams, roles, and permissions
              </p>
            </div>
          </div>
          {canCreate('Team') && (
            <Button
              variant="default"
              onClick={handleOpenCreate}
              iconName="UserPlus"
              iconPosition="left"
              className="w-full shrink-0 sm:w-auto"
            >
              Create Team
            </Button>
          )}
        </div>

        {/* Team Stats */}

        {/* Filters */}
        <div className="mb-4 rounded-2xl border border-border bg-card p-4">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-3">
              <h4 className="text-sm font-medium text-card-foreground">
                Teams ({filteredMembers.length})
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
              placeholder="Search by team name..."
              value={filters.search}
              onChange={(e) => handleFilterChange("search", e?.target?.value)}
              className="lg:col-span-2"
            />
            <Select
              placeholder="Filter by date"
              options={DATE_FILTER_OPTIONS}
              value={filters.dateType}
              onChange={(value) => handleFilterChange("dateType", value)}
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
        </div>

        {/* Team Members Table */}
        {/* Cards on phones, table from lg — same split as the Users tab, so
            the two settings tabs behave the same way on a narrow screen. */}
        <div className="space-y-3 lg:hidden">
          {teamsLoading ? (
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
              No teams available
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
                        name={member?.name || "Team"}
                        size="44"
                        round
                        textSizeRatio={2}
                        className="font-medium"
                      />
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <p
                      className="cursor-pointer truncate font-semibold text-card-foreground transition-colors hover:text-primary"
                      onClick={() => handleTeamClick(member)}
                    >
                      {member?.name}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    {canEntityRecord("Team", "edit", member) ? (
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleEdit(member)}
                        aria-label="Edit team"
                      >
                        <Icon name="Edit" size={16} />
                      </Button>
                    ) : (
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleTeamClick(member)}
                        aria-label="View team"
                      >
                        <Icon name="Eye" size={16} />
                      </Button>
                    )}
                    {canEntityRecord("Team", "delete", member) && (
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => {
                          setSelectedUserId(member?.id);
                          setIsDeleteModalOpen(true);
                        }}
                        aria-label="Remove team"
                      >
                        <Icon name="Trash2" size={16} />
                      </Button>
                    )}
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border/60 pt-3 text-xs text-muted-foreground">
                  {member?.createdAt && (
                    <span className="flex items-center gap-1.5">
                      <Icon name="Calendar" size={13} />
                      Created {member.createdAt}
                    </span>
                  )}
                  {member?.modifiedAt && (
                    <span className="flex items-center gap-1.5">
                      <Icon name="History" size={13} />
                      Modified {member.modifiedAt}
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
                <th className="py-3 ps-5 text-left font-medium text-muted-foreground">
                  Name
                </th>

                <th className="py-3 px-3 text-center font-medium text-muted-foreground">
                  Created At
                </th>
                <th className="py-3 px-3 text-center font-medium text-muted-foreground">
                  Modified At
                </th>
                <th className="py-3 px-4 text-center font-medium text-muted-foreground">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {teamsLoading ? (
                Array.from({ length: 6 }).map((_, i) => <SkeletonRow key={i} />)
              ) : !paginatedMembers?.length ? (
                <tr>
                  <td colSpan="4">
                    <div className="flex items-center justify-center h-[200px] text-gray-400 text-sm">
                      No leads available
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
                      <div className="flex items-center space-x-4">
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
                            onClick={() => handleTeamClick(member)}
                          >
                            {member?.name}
                          </p>
                        </div>
                      </div>
                    </td>

                    <td className="py-4 px-4 text-center">
                      <span className="text-sm text-muted-foreground">
                        {member?.createdAt}
                      </span>
                    </td>
                    <td className="py-4 px-4 text-center">
                      <span className="text-sm text-muted-foreground">
                        {member?.modifiedAt}
                      </span>
                    </td>
                    <td className="py-4 px-4 text-center">
                      <div className="flex items-center justify-center space-x-2">
                        {canEntityRecord('Team', 'edit', member) ? (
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
                            onClick={() => handleTeamClick(member)}
                            aria-label="view member"
                          >
                            <Icon name="Eye" size={16} />
                          </Button>
                        )}
                        {canEntityRecord('Team', 'delete', member) && (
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

      {isInviteModalOpen && (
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
                  {isEdit ? "Update Team" : "Create Team"}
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
                    {/* userName's  && Title*/}
                    <div className="bg-card border border-border rounded-lg p-4 space-y-4">
                      <div className="grid grid-cols-2 gap-2">
                        <Input
                          label="Name"
                          type="text"
                          value={inviteData?.name}
                          onChange={(e) =>
                            handleInviteChange("name", e?.target?.value)
                          }
                          placeholder="Team Name "
                          required
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div className="border-border rounded-lg space-y-2 bg-background placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary">
                          <h2>Position List</h2>
                          <CreatableSelect
                            isMulti
                            options={[]} // 👈 important
                            placeholder="Type & press enter"
                            noOptionsMessage={() => null} // 👈 hides "No options"
                            formatCreateLabel={(inputValue) =>
                              `Add "${inputValue}"`
                            }
                            value={inviteData.positionList.map((pos) => ({
                              value: pos,
                              label: pos,
                            }))}
                            onChange={(selectedOptions) => {
                              const values = selectedOptions
                                ? selectedOptions.map((opt) => opt.value)
                                : [];

                              setInviteData((prev) => ({
                                ...prev,
                                positionList: values,
                              }));
                            }}
                            styles={{
                              control: (base, state) => ({
                                ...base,
                                minHeight: "42px",
                                borderRadius: "0.5rem",
                                borderColor: state.isFocused
                                  ? "#a3d9a5"
                                  : "#a3d9a5",
                                boxShadow: state.isFocused
                                  ? "0 0 0 2px hsl(var(--primary) / 0.2)"
                                  : "none",
                                "&:hover": {
                                  borderColor: "#a3d9a5",
                                },
                              }),
                            }}
                          />
                        </div>
                        <div className="border-border rounded-lg space-y-2 bg-background placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary">
                          <h2>Collaborator</h2>
                          <ReactSelect
                            isMulti
                            options={roleOptions}
                            value={roleOptions.filter((option) =>
                              inviteData.rolesIds.includes(option.value),
                            )}
                            onChange={(selectedOptions) => {
                              const ids = selectedOptions.map(
                                (opt) => opt.value,
                              );

                              const namesObj = {};
                              selectedOptions.forEach((opt) => {
                                namesObj[opt.value] = opt.label;
                              });

                              setInviteData((prev) => ({
                                ...prev,
                                rolesIds: ids,
                                rolesNames: namesObj,
                              }));
                            }}
                            placeholder="Select Roles"
                            classNamePrefix="react-select"
                            styles={{
                              control: (base, state) => ({
                                ...base,
                                minHeight: "42px",
                                borderRadius: "0.5rem",
                                borderColor: state.isFocused
                                  ? "#a3d9a5"
                                  : "#a3d9a5",
                                boxShadow: state.isFocused
                                  ? "0 0 0 2px hsl(var(--primary) / 0.2)"
                                  : "none",
                                "&:hover": {
                                  borderColor: "#a3d9a5",
                                },
                              }),
                            }}
                          />
                        </div>
                      </div>
                      <div>
                        <textarea
                          className="w-full px-3 py-2 border border-border rounded-lg bg-background text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                          label="Description"
                          rows={4}
                          value={inviteData?.description || ""}
                          placeholder="Description"
                          onChange={(e) =>
                            handleInviteChange("description", e?.target?.value)
                          }
                        />
                      </div>
                    </div>
                    <div className="flex space-x-3 pt-4">
                      <Button
                        type="button"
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
                        {isEdit ? "Update Team" : "Create Team"}
                      </Button>
                    </div>
                  </div>
                </form>
              </div>
            </div>
          </div>
        </>
      )}

      {isTeamModalOpen && (
        <>
          {/* Overlay */}
          <div
            className="fixed inset-0 bg-black/50 z-50"
            onClick={() => setIsTeamModalOpen(false)}
          />

          {/* Modal */}
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div className="bg-card border border-border rounded-xl w-full max-w-2xl shadow-xl">
              {/* Header */}
              <div className="flex justify-between items-center p-4 border-b">
                <h3 className="text-lg font-semibold">
                  {selectedTeam?.name} - Team Members
                </h3>
                <button onClick={() => setIsTeamModalOpen(false)}>
                  <Icon name="X" />
                </button>
              </div>

              {/* Body */}
              <div className="p-4 max-h-[400px] overflow-y-auto">
                {/* teamLoading, NOT isLoading — isLoading is the form-submit
                    flag, so while members were being fetched this fell through
                    to the empty state and showed "No users in this team"
                    before the list appeared. */}
                {teamLoading ? (
                  <DotsLoader label="Loading team members" />
                ) : !teamUsers.length ? (
                  <p className="text-center text-gray-400">
                    No users in this team
                  </p>
                ) : (
                  teamUsers.map((user) => (
                    <div
                      key={user.id}
                      className="flex items-center justify-between p-3 border-b"
                    >
                      <div className="flex items-center gap-3">
                        <Avatar name={user.name} size="35" round />
                        <div>
                          <p className="font-medium">{user.name}</p>
                          <p className="text-xs text-gray-500">{user.email}</p>
                        </div>
                      </div>

                      {getStatusBadge(user.status)}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </>
      )}

      {isDeleteModalOpen && (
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
                Are you sure you want to delete this team? This action cannot be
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
                  onClick={handleRemoveTeam}
                  loading={isLoading}
                >
                  Delete
                </Button>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};

export default TeamsTab;
