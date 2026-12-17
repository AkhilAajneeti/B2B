import React, { useState, useMemo, useEffect } from "react";
import { Helmet } from "react-helmet";
import toast from "react-hot-toast";

import TricolorBurst from "../../components/TricolorBurst";
import Icon from "../../components/AppIcon";
import Button from "../../components/ui/Button";
import DealsTable from "./components/DealsTable";
import DealsFilters from "./components/DealsFilters";
import DealDrawer from "./components/DealDrawer";
import Papa from "papaparse";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import TablePagination from "./components/TablePagination";
import {
  createTasks,
  deleteTasks,
  updateTasks,
  bulkDeleteTasks,
  deleteActivity,
  fetchAllMatchingTasks,
  TASK_SELECTION_LIMIT,
} from "services/tasks.service";
import { useQueryClient } from "@tanstack/react-query";
import { useTasks, useTasksAll } from "hooks/useTasks";
import { useTask } from "hooks/useTask";
import { canCreate, canDelete, canDeleteRecord, canEdit, isMaskedUser } from "utils/permission";
const TaskPage = () => {
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [selectedDeal, setSelectedDeal] = useState(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [selectedDeals, setSelectedDeals] = useState([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(25);
  const [mode, setMode] = useState("view");
  // 25, not 20: the page-size dropdown offers 10/25/50/100, and 20 matched
  // none of them, so it showed a size the table was not using.
  const [limit, setLimit] = useState(25);
  const [page, setPage] = useState(1);
  const canCreateTask = canCreate("Task");
  const canEditTask = canEdit("Task");
  const canDeleteTask = canDelete("Task");
  const location = useLocation();
  const navigate = useNavigate();
  // URL deep-link param — /tasks/:taskId opens that task's drawer (shareable).
  const { taskId: taskIdFromUrl } = useParams();

  const taskIdFromState = location.state?.taskId;
  const [sortConfig, setSortConfig] = useState({
    key: "name",
    direction: "asc",
  });
  const [filters, setFilters] = useState({
    search: "",
    status: "",
    priority: "",
    assignUser: "",
    startDate: "",
    endDate: "",
    dateType: "",
  });

  const queryClient = useQueryClient();
  const { data, isLoading } = useTasksAll({ limit, page, filters });;

  const leads = data?.list || [];
  const total = data?.total || 0;
  const loading = isLoading;

  /* ── Cross-page "select all matching" — same behaviour as Leads ──────────
     Ticking the whole page offers to select every task matching the filter
     (up to TASK_SELECTION_LIMIT). Records are kept, not just ids, so Export
     can write rows that are not on screen. Delete stays page-bound (see
     handleBulkDelete): it is irreversible. */
  const [offPageRecords, setOffPageRecords] = useState([]);
  const [selectingAll, setSelectingAll] = useState(false);
  // { fetched, total } once a select-all has run, null otherwise.
  const [selectAllRun, setSelectAllRun] = useState(null);

  const pageFullySelected =
    leads.length > 0 &&
    leads.every((t) => selectedDeals.includes(t.id)) &&
    total > leads.length;
  const allMatchingSelected =
    selectedDeals.length > 0 && selectedDeals.length >= total;
  const selectionCapped = total > TASK_SELECTION_LIMIT;
  const selectionTruncated =
    Boolean(selectAllRun) && selectAllRun.fetched < selectAllRun.total;
  const showSelectionBanner =
    pageFullySelected ||
    (Boolean(selectAllRun) && (allMatchingSelected || selectionTruncated));

  const clearSelection = () => {
    setSelectedDeals([]);
    setOffPageRecords([]);
    setSelectAllRun(null);
  };

  const handleSelectAllMatching = async () => {
    if (!total) return;
    const target = Math.min(total, TASK_SELECTION_LIMIT);
    const toastId = "select-all-tasks";
    setSelectingAll(true);
    toast.loading(`Selecting ${target.toLocaleString()} tasks…`, { id: toastId });
    try {
      const records = await fetchAllMatchingTasks({ filters });
      setOffPageRecords(records);
      setSelectedDeals(records.map((t) => t.id).filter(Boolean));
      setSelectAllRun({ fetched: records.length, total });
      toast.success(
        records.length < total
          ? `${records.length.toLocaleString()} of ${total.toLocaleString()} tasks selected${
              records.length >= TASK_SELECTION_LIMIT ? " — the maximum" : ""
            }`
          : `${records.length.toLocaleString()} tasks selected`,
        { id: toastId },
      );
    } catch (err) {
      toast.error(err?.message || "Could not select all tasks", { id: toastId });
    } finally {
      setSelectingAll(false);
    }
  };

  /** Selected records, page first (fresher), then those from select-all. */
  const selectedRecords = () => {
    const byId = new Map();
    offPageRecords.forEach((t) => t?.id && byId.set(t.id, t));
    leads.forEach((t) => t?.id && byId.set(t.id, t));
    return selectedDeals.map((id) => byId.get(id)).filter(Boolean);
  };

  // Mock deals data
  const handleDealClick = async (deal) => {
    setSelectedDeal(deal);
    setMode("view");
    setIsDrawerOpen(true);
    // Reflect the open task in the URL so it can be shared / deep-linked.
    navigate(`/tasks/${deal.id}`);
  };
  const { data: selectedDealData } = useTask(
    selectedDeal?.id,
    isDrawerOpen && !!selectedDeal?.id
  );

  // Deep-link fetch — pull the task named in the URL by id (works even when it
  // isn't on the current page / filter). Shares its ["task", id] queryKey with
  // the drawer's own detail fetch, so React Query dedupes — no extra request.
  const { data: deepLinkTask } = useTask(taskIdFromUrl, !!taskIdFromUrl);

  const totalPages = Math.ceil(total / limit);

  const exportLeadsToCSV = (rows, fileName = "leads_export") => {
    // Contact details are most of what this export is FOR, so a restricted
    // user doesn't get one at all — masking the table while letting them
    // download the raw numbers would defeat the whole thing. Guarded here
    // rather than only on the button, so the bulk "export selected" action
    // can't reach it either.
    if (isMaskedUser()) {
      toast.error("Export isn't available for your account");
      return;
    }

    if (!rows || rows.length === 0) {
      toast.error("No data to export");
      return;
    }

    const exportData = rows.map((lead) => ({
      Name: lead?.name || "",
      Email: lead?.emailAddress || "",
      Status: lead?.status || "",
      "Parent Name": lead?.parentName || "",
      "Assigned User": lead?.assignedUserName || "",
      "Created At": lead?.createdAt || "",
    }));

    const csv = Papa.unparse(exportData);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${fileName}_${new Date().toISOString().split("T")[0]}.csv`;

    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleMenuToggle = () => {
    setIsSidebarOpen(!isSidebarOpen);
  };

  const handleSidebarClose = () => {
    setIsSidebarOpen(false);
  };

  const handleAddLeads = () => {
    if (!canCreateTask) return; // e.g. TeleCaller: tasks are view + update only
    setSelectedDeal(null);
    setMode("add");
    setIsDrawerOpen(true);
    // Clear any deep-link id so an "add" drawer never sits on a /tasks/:id URL.
    if (taskIdFromUrl) navigate("/tasks");
  };

  const handleDrawerClose = () => {
    setIsDrawerOpen(false);
    setSelectedDeal(null);
    setMode("view");
    // Drop the task id from the URL when closing (back to the plain list URL).
    if (taskIdFromUrl) navigate("/tasks");
  };

  const handleCreateLead = async (payload) => {
    if (!canCreateTask) {
      toast.error("You do not have permission to create tasks");
      return;
    }
    try {
      await createTasks(payload); // API
      queryClient.invalidateQueries(["tasks"]);
      toast.success("Task created successfully");
    } catch (err) {
      console.error("Task creationd failed", err);
    }
  };

  const handleUpdateTasks = async (id, payload) => {
    await updateTasks(id, payload);
    queryClient.invalidateQueries(["tasks"]);
  };
  const handleBulkUpdateTasks = async (ids, payload) => {
    try {
      toast.loading("Updating tasks...", { id: "bulk-update" });

      // allSettled, not all: with a cross-page selection some tasks may be
      // refused (e.g. not the user's own) while others save. Report both
      // honestly instead of "failed" over a half-applied update.
      const results = await Promise.allSettled(ids.map((id) => updateTasks(id, payload)));
      const failed = results.filter((r) => r.status === "rejected").length;
      queryClient.invalidateQueries(["tasks"]);
      if (failed === 0) {
        toast.success(`${ids.length} tasks updated`, { id: "bulk-update" });
      } else if (failed < ids.length) {
        toast.error(`${ids.length - failed} tasks updated, ${failed} could not be updated`, { id: "bulk-update" });
      } else {
        toast.error("Mass update failed", { id: "bulk-update" });
      }
      clearSelection();
    } catch (err) {
      console.error(err);
      toast.error("Mass update failed", { id: "bulk-update" });
    }
  };

  //deletion delete
  const handleDeleteLead = async (id) => {
    // Record-level guard — see meeting/index.jsx for full rationale.
    const record = (data?.list || []).find((t) => t.id === id);
    if (record && !canDeleteRecord("Task", record)) {
      toast.error("You do not have permission to delete this task");
      return;
    }
    try {
      toast.loading("Deleting task...", { id: "delete-task" });
      await deleteTasks(id); // API call
      queryClient.invalidateQueries(["tasks"]);
      toast.success("Task deleted successfully", {
        id: "delete-task",
      });
    } catch (err) {
      console.error("Delete failed", err);
    }
  };
  const handleBulkDelete = async () => {
    if (!selectedDeals.length) {
      toast.error("Please select at least one task");
      return;
    }

    // Page-bound, like Leads: a cross-page selection is never deleted in one
    // click — only what is on screen.
    const pageIds = new Set(leads.map((t) => t.id));
    const offPage = selectedDeals.filter((id) => !pageIds.has(id)).length;
    if (offPage > 0) {
      toast.error(
        `${selectedDeals.length} tasks are selected across pages, but Delete only acts on the page you are viewing. Clear the selection and select on this page, or narrow the filter.`,
      );
      return;
    }

    const ok = window.confirm(`Delete ${selectedDeals.length} selected tasks?`);
    if (!ok) return;

    try {
      toast.loading("Deleting tasks...", { id: "bulk-delete" });

      await bulkDeleteTasks(selectedDeals);
      // ✅ Remove from UI
      queryClient.invalidateQueries(["tasks"]);

      // ✅ Clear selection
      clearSelection();

      toast.success("Tasks deleted successfully", {
        id: "bulk-delete",
      });
    } catch (err) {
      console.error("Bulk delete failed", err);
      toast.error("Failed to delete tasks", {
        id: "bulk-delete",
      });
    }
  };

  const handleDeleteActivity = async (id) => {
    try {
      await deleteActivity(id); // API call
      toast.success("Activity deleted successfully");
    } catch (err) {
      console.error("Delete failed", err);
    }
  };

  const handleSelectDeal = (dealId, isSelected) => {
    if (isSelected) {
      setSelectedDeals([...selectedDeals, dealId]);
    } else {
      setSelectedDeals(selectedDeals?.filter((id) => id !== dealId));
    }
  };

  const handleSelectAll = (isSelected) => {
    if (isSelected) {
      // `leads` IS the server page (size `limit`), so every row of it.
      const currentPageDeals = leads?.map((deal) => deal?.id);
      setSelectedDeals([...new Set([...selectedDeals, ...currentPageDeals])]);
    } else {
      const currentPageDeals = leads?.map((deal) => deal?.id);
      setSelectedDeals(
        selectedDeals?.filter((id) => !currentPageDeals?.includes(id)),
      );
    }
  };

  const handleSort = (key) => {
    setSortConfig((prevConfig) => ({
      key,
      direction:
        prevConfig?.key === key && prevConfig?.direction === "asc"
          ? "desc"
          : "asc",
    }));
  };

  const handleFiltersChange = (newFilters) => {
    setFilters(newFilters);
    // The live query + pagination component read `page`, not the
    // legacy `currentPage`. Reset both so future cleanup of the dead
    // state doesn't reintroduce the "filter applied → still on page 5"
    // empty-table bug.
    setPage(1);
    setCurrentPage(1);
  };

  const handleClearFilters = () => {
    setFilters({
      search: "",
      status: "",
      priority: "",
      assignUser: "",
      startDate: "",
      endDate: "",
      dateType: "",
    });
    setPage(1);
    setCurrentPage(1);
  };

  const handleBulkAction = (action) => {
    if (!selectedDeals.length) {
      toast.error("Please select at least one task");
      return;
    }
    if (action === "export") {
      if (!selectedDeals.length) {
        toast.error("Select at least one lead");
        return;
      }

      // All selected rows — including those picked by "select all matching"
      // that are not on this page.
      const selectedRows = selectedRecords();

      exportLeadsToCSV(selectedRows, "selected_leads");
      return;
    }

    if (action === "delete") {
      handleBulkDelete();
    }

    if (action === "massupdate") {
      setMode("mass-update");
      setIsDrawerOpen(true);
    }
  };

  const handlePageChange = (page) => {
    setCurrentPage(page);
  };

  const handleItemsPerPageChange = (newItemsPerPage) => {
    setItemsPerPage(newItemsPerPage);
    setCurrentPage(1);
  };

  // Reset page — and the selection — when filters change: a carried-over
  // selection would hold tasks that no longer match what is on screen.
  useEffect(() => {
    setCurrentPage(1);
    setPage(1);
    setSelectedDeals([]);
    setOffPageRecords([]);
    setSelectAllRun(null);
  }, [filters]);
  useEffect(() => {
    if (!taskIdFromState || !leads?.length) return;

    const foundTask = leads.find(
      (item) => item.id === taskIdFromState
    );

    if (foundTask) {
      setSelectedDeal(foundTask);
      setMode("view");
      setIsDrawerOpen(true);
    }
  }, [taskIdFromState, leads]);

  // URL deep-link (/tasks/:taskId) → open that task's drawer. Fetched by id, so
  // it works on direct load / shared link / refresh regardless of pagination.
  // Deps are ONLY [taskIdFromUrl, deepLinkTask] so editing inside the drawer
  // (which touches neither) never yanks the mode back to "view".
  useEffect(() => {
    if (!taskIdFromUrl || !deepLinkTask) return;
    if (String(deepLinkTask.id) === String(taskIdFromUrl)) {
      setSelectedDeal(deepLinkTask);
      setMode("view");
      setIsDrawerOpen(true);
    }
  }, [taskIdFromUrl, deepLinkTask]);

  // Reverse sync: when the task id LEAVES the URL (browser Back from
  // /tasks/:id → /tasks), close a deep-linked drawer so state matches the URL.
  // Only a view-mode drawer is URL-bound; add / mass-update drawers aren't, so
  // they stay open. Setting isDrawerOpen(false) re-runs this and then no-ops.
  useEffect(() => {
    if (taskIdFromUrl) return;
    if (isDrawerOpen && mode === "view") {
      setIsDrawerOpen(false);
      setSelectedDeal(null);
    }
  }, [taskIdFromUrl, isDrawerOpen, mode]);

  return (
    <>
      <Helmet>
        <meta
          name="description"
          content="Manage and track your sales deals with comprehensive filtering and pipeline management tools."
        />
      </Helmet>
      <div className="min-h-screen bg-background relative">
      <TricolorBurst />
        
        

        <main className="lg:ml-64 pt-16">
          <div className="p-4 lg:p-6">
            {/* Page Header */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-6">
              <div>
                <h1 className="text-2xl lg:text-3xl font-bold heading-gradient">
                  Tasks
                </h1>
                <p className="text-muted-foreground mt-1">
                  Easily create, assign, and track tasks to ensure every
                  activity is completed on time and nothing is missed in your
                  workflow
                </p>
              </div>
              <div className="flex items-center space-x-3">
                <Button
                className="hidden"
                  variant="outline"
                  onClick={() =>
                    exportLeadsToCSV(leads, "all_leads")
                  }
                >
                  <Icon name="Download" size={16} className="mr-2" />
                  Export All
                </Button>
                {canCreateTask && (
                  <Button
                    onClick={handleAddLeads}
                    className="linearbg-1 text-white hover:text-white"
                  >
                    <Icon name="Plus" size={16} className="mr-2" />
                    New Tasks
                  </Button>
                )}
              </div>
            </div>

            {/* Filters */}
            <DealsFilters
              filters={filters}
              onFiltersChange={handleFiltersChange}
              onClearFilters={handleClearFilters}
              dealCount={total}
              onBulkAction={handleBulkAction}
              selectedCount={selectedDeals?.length}
            />

            {/* CROSS-PAGE SELECT ALL — same three states as Leads. */}
            {showSelectionBanner && (
              <div className="mb-3 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 rounded-xl border border-[#AC2334]/20 bg-[#AC2334]/[0.06] px-4 py-2.5 text-sm text-foreground">
                {selectionTruncated ? (
                  <>
                    <span>
                      <strong>{selectedDeals.length.toLocaleString()}</strong> of{" "}
                      {total.toLocaleString()} tasks selected
                      {selectAllRun.fetched >= TASK_SELECTION_LIMIT
                        ? " — the most that can be selected at once."
                        : "."}
                    </span>
                    <button type="button" onClick={clearSelection} className="font-semibold text-[#AC2334] underline underline-offset-2 hover:opacity-80">
                      Clear selection
                    </button>
                  </>
                ) : allMatchingSelected ? (
                  <>
                    <span>
                      All <strong>{selectedDeals.length.toLocaleString()}</strong>{" "}
                      tasks matching this filter are selected.
                    </span>
                    <button type="button" onClick={clearSelection} className="font-semibold text-[#AC2334] underline underline-offset-2 hover:opacity-80">
                      Clear selection
                    </button>
                  </>
                ) : (
                  <>
                    <span>
                      All <strong>{leads.length}</strong> tasks on this page are selected.
                      {selectionCapped && (
                        <>
                          {" "}This filter matches <strong>{total.toLocaleString()}</strong>, and
                          only {TASK_SELECTION_LIMIT} can be selected at once.
                        </>
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={handleSelectAllMatching}
                      disabled={selectingAll}
                      className="font-semibold text-[#AC2334] underline underline-offset-2 hover:opacity-80 disabled:opacity-50"
                    >
                      {selectingAll
                        ? "Selecting…"
                        : selectionCapped
                          ? `Select the first ${TASK_SELECTION_LIMIT} of ${total.toLocaleString()}`
                          : `Select all ${total.toLocaleString()} matching this filter`}
                    </button>
                  </>
                )}
              </div>
            )}

            {/* Deals Table */}
            <DealsTable
              deals={leads}
              selectedDeals={selectedDeals}
              onSelectDeal={handleSelectDeal}
              onSelectAll={handleSelectAll}
              onDealClick={handleDealClick}
              sortConfig={sortConfig}
              onSort={handleSort}
              // The list is already one server page (size `limit`); the table
              // must show all of it. Passing the old 1/25 hid rows 26+ when
              // 50 or 100 per page was chosen.
              currentPage={1}
              itemsPerPage={limit}
              onDelete={handleDeleteLead}
              isLoading={loading}
              canEdit={canEditTask}
              canDelete={canDeleteTask}
            />

            {/* Pagination */}
            <TablePagination
              currentPage={page}
              totalPages={totalPages}
              totalItems={total}
              itemsPerPage={limit}
              onPageChange={(p) => setPage(p)}
              onItemsPerPageChange={(newLimit) => {
                setLimit(newLimit);
                setPage(1);
              }}
            />
          </div>
        </main>

        {/* Deal Drawer */}
        <DealDrawer
          deal={selectedDealData}
          mode={mode}
          isOpen={isDrawerOpen}
          onCreate={handleCreateLead}
          onUpdate={handleUpdateTasks}
          onClose={handleDrawerClose}
          onDelete={handleDeleteActivity}
          selectedIds={selectedDeals}
          onBulkUpdate={handleBulkUpdateTasks} // 👈 NEW
        />
      </div>
    </>
  );
};

export default TaskPage;
