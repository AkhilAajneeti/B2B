import React, { useState, useMemo, useEffect } from "react";
import { canCreate, canDeleteRecord, canEntityRecord, canRead, getStoredAcl, getStoredUser, isAdminOrManager, isOwnRecord, isSupAdmin } from "../../utils/permission.js";
import { Helmet } from "react-helmet";
import toast from "react-hot-toast";

import TricolorBurst from "../../components/TricolorBurst";
import Icon from "../../components/AppIcon";
import Button from "../../components/ui/Button";
import DealsTable from "./components/DealsTable";
import DealsFilters from "./components/DealsFilters";
import DealDrawer from "./components/DealDrawer";
import ProjectCard from "./components/ProjectCard";
import ProjectKpis from "./components/ProjectKpis";
import Papa from "papaparse";
import TablePagination from "./components/TablePagination";
import {
  invalidateProjectOptions,
  useProject,
  useProjects,
} from "hooks/useProjects";
import {
  bulkDeleteProject,
  createProject,
  deleteProject,
  updateProject,
} from "services/projects.service";
import { useQueryClient } from "@tanstack/react-query";

const ProjectsPage = () => {
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [selectedDeal, setSelectedDeal] = useState(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [selectedDeals, setSelectedDeals] = useState([]);

  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(25);
  const [mode, setMode] = useState("view");
  const [viewMode, setViewMode] = useState("cards"); // "cards" | "table"

  const [sortConfig, setSortConfig] = useState({
    key: "createdAt",
    direction: "desc",
  });

  const [filters, setFilters] = useState({
    search: "",
    // "Client" — matches the project's own clientNomen. See DealsFilters.
    clientNomen: "",
    assignUser: "",
    dateType: "",
    closeDateFrom: "",
    closeDateTo: "",
  });
  const queryClient = useQueryClient();


  const { data, isLoading } = useProjects({
    page: currentPage,
    limit: itemsPerPage,
    filters,
    orderBy: sortConfig?.key || "createdAt",
    order: sortConfig?.direction || "desc"
  });
  const loading = isLoading;
  const { data: selectedDealData } = useProject(
    selectedDeal?.id,
    isDrawerOpen && !!selectedDeal?.id,
  );

  // Open the drawer from the ROW WE ALREADY HAVE, then let the by-id fetch
  // fill in what the list endpoint leaves out (collaboratorsNames, mainly).
  //
  // The drawer used to be handed `selectedDealData` alone, so clicking a
  // project showed an empty panel until that request came back — even though
  // the list response already held the name, nomen, dates, configuration and
  // collaborator ids. Spreading detail over row means every field the list
  // has is there instantly and the fetched copy wins as soon as it lands.
  const drawerDeal = useMemo(
    () =>
      selectedDealData
        ? { ...selectedDeal, ...selectedDealData }
        : selectedDeal,
    [selectedDeal, selectedDealData],
  );

  const handleDealClick = async (deal) => {
    setSelectedDeal(deal); // only store basic info (id)
    setMode("view");
    setIsDrawerOpen(true);
  };

  const currentUser = getStoredUser();

  const projects = data?.list || [];
  const totalItems = data?.total || 0;

  const totalPages = Math.ceil(totalItems / itemsPerPage);

  // Is any campaign filter actually narrowing the list? Drives whether the KPI
  // row counts leads company-wide or only across the filtered campaigns.
  const isFiltered = useMemo(
    () =>
      Object.values(filters).some(
        (v) => v !== "" && v !== null && v !== undefined,
      ),
    [filters],
  );

  // The KPI row must reflect EVERY filtered campaign, not just the page the
  // user happens to be on — `projects` above is one page (25 by default), so
  // scoping from it would under-count as soon as the filter matched more than
  // a page. Fetch the filtered set once, unpaginated, for scoping only.
  // Skipped entirely when no filter is active (the KPIs count company-wide
  // then, so the campaign list isn't needed).
  const { data: scopeData } = useProjects({
    page: 1,
    limit: 200,
    filters,
    orderBy: "createdAt",
    order: "desc",
    enabled: isFiltered,
  });
  // Fall back to the current page while the scope query is in flight, so the
  // cards show a filtered-ish number rather than flashing the global total.
  const scopeProjects = isFiltered ? scopeData?.list || projects : null;

  const exportLeadsToCSV = (rows, fileName = "projects_export") => {
    if (!rows || rows.length === 0) {
      toast.error("No data to export");
      return;
    }

    const exportData = rows.map((project) => ({
      Name: project?.name || "",
      Status: project?.status || "",
      Priority: project?.priority || "",
      "Assigned User": project?.assignedUserName || "",
      "Created At": project?.createdAt || "",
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
    setSelectedDeal(null);
    setMode("add");
    setIsDrawerOpen(true);
  };

  const handleDrawerClose = () => {
    setIsDrawerOpen(false);
    setSelectedDeal(null);
    setMode("view");
  };

  const handleCreateLead = async (payload) => {
    try {
      await createProject(payload); // API
      queryClient.invalidateQueries(["projects"]);
      // The dropdowns and the lead drawer's WhatsApp pitch read a separate
      // cached list — refresh it too, or an edited template keeps going out.
      invalidateProjectOptions(queryClient);
      toast.success("Project created successfully");
    } catch (err) {
      console.error("Project creation failed", err);
      toast.error("Project is not created!");
      // RE-THROWN so the caller learns it failed. Swallowing it here made
      // this resolve like a success, so the drawer closed and discarded
      // whatever the user had typed. Every caller handles the rejection
      // (DealDrawer.handleSubmit keeps its form open).
      throw err;
    }
  };

  const handleUpdateTasks = async (id, payload) => {
    try {
      await updateProject(id, payload);
      queryClient.invalidateQueries(["projects"]);
      // The dropdowns and the lead drawer's WhatsApp pitch read a separate
      // cached list — refresh it too, or an edited template keeps going out.
      invalidateProjectOptions(queryClient);
      toast.success("Project Update successfully");
    } catch (err) {
      console.error("Project update failed", err);
      toast.error("Project is not Update!");
      // RE-THROWN — see handleCreateLead. This one matters most for the Lead
      // Distribution panel: it clears its "unsaved changes" flag right after
      // the await, so a swallowed error left the panel claiming the new
      // split was stored when the server had rejected it.
      throw err;
    }
  };
  const handleBulkUpdateTasks = async (ids, payload) => {
    try {
      toast.loading("Updating projects...", { id: "bulk-update" });

      await Promise.all(ids.map((id) => updateProject(id, payload)));
      // 🔥 MISSING LINE (IMPORTANT)
      queryClient.invalidateQueries(["projects"]);
      // The dropdowns and the lead drawer's WhatsApp pitch read a separate
      // cached list — refresh it too, or an edited template keeps going out.
      invalidateProjectOptions(queryClient);
      toast.success(`${ids.length} Projects updated`, { id: "bulk-update" });
      setSelectedDeals([]);
    } catch (err) {
      console.error(err);
      toast.error("Mass update failed", { id: "bulk-update" });
    }
  };

  //deletion delete
  const handleDeleteLead = async (id) => {
    // Record-level guard — see meeting/index.jsx for full rationale.
    // NOTE: the ACL scope / entity type is "CProjects" (matches the REST
    // endpoint /CProjects), NOT "Project" — the wrong name made this guard
    // always resolve to "no" and blocked deletes the backend actually allows.
    const record = projects.find((p) => p.id === id);
    if (record && !canDeleteRecord("CProjects", record)) {
      toast.error("You do not have permission to delete this project");
      return;
    }
    try {
      toast.loading("Deleting Project...", { id: "delete-project" });
      await deleteProject(id); // API call
      queryClient.invalidateQueries(["projects"]);
      // The dropdowns and the lead drawer's WhatsApp pitch read a separate
      // cached list — refresh it too, or an edited template keeps going out.
      invalidateProjectOptions(queryClient);
      toast.success("Project deleted successfully", {
        id: "delete-project",
      });
    } catch (err) {
      console.error("Delete failed", err);
      // Dismiss the "Deleting…" loader and surface the failure (was silently
      // left spinning forever before).
      toast.error("Failed to delete Project", { id: "delete-project" });
    }
  };
  const handleBulkDelete = async () => {
    if (!selectedDeals.length) {
      toast.error("Please select at least one projects");
      return;
    }

    const ok = window.confirm(
      `Delete ${selectedDeals.length} selected projects?`,
    );
    if (!ok) return;

    try {
      toast.loading("Deleting projects...", { id: "bulk-delete" });
      await bulkDeleteProject(selectedDeals);

      queryClient.invalidateQueries(["projects"]);
      // The dropdowns and the lead drawer's WhatsApp pitch read a separate
      // cached list — refresh it too, or an edited template keeps going out.
      invalidateProjectOptions(queryClient);

      setSelectedDeals([]);
      toast.success("Project deleted successfully", {
        id: "bulk-delete",
      });
    } catch (err) {
      console.error("Bulk delete failed", err);
      toast.error("Failed to delete Project", {
        id: "bulk-delete",
      });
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
      const currentPageDeals = projects.map((deal) => deal.id);
      setSelectedDeals([...new Set([...selectedDeals, ...currentPageDeals])]);
    } else {
      const currentPageDeals = projects
        ?.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage)
        ?.map((deal) => deal?.id);
      setSelectedDeals(
        selectedDeals?.filter((id) => !currentPageDeals?.includes(id)),
      );
    }
  };

  const handleFiltersChange = (newFilters) => {
    setFilters(newFilters);
    setCurrentPage(1);
  };

  const handleSort = (key) => {
    setSortConfig(prev => ({
      key,
      direction: prev.key === key && prev.direction === "asc" ? "desc" : "asc"
    }));
    setCurrentPage(1);
  };

  const handleClearFilters = () => {
    setFilters({
      search: "",
      // Must be listed here as well as in the initial state — "Clear filters"
      // REPLACES the object, so a key omitted from this literal would survive
      // the clear and keep narrowing the list with every control reset.
      clientNomen: "",
      assignUser: "",
      dateType: "",
      closeDateFrom: "",
      closeDateTo: "",
    });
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

      const selectedRows = projects.filter((deal) =>
        selectedDeals.includes(deal.id),
      );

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

  // Reset page when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [filters]);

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
                  My Projects
                </h1>
                {/* Names lead distribution in plain words. The sidebar label
                    is "My Campaigns", so without this nothing on screen tells
                    someone looking for distribution that they have arrived. */}
                <p className="text-muted-foreground mt-1">
                  Create and track projects, and manage{" "}
                  <span className="font-medium text-foreground">
                    lead distribution
                  </span>{" "}
                  — who receives leads from each project and how many.
                </p>
              </div>
              <div className="flex items-center space-x-3">
               
               
                <Button
                  onClick={handleAddLeads}
                  className="linearbg-1 text-white hover:text-white border border-[#6E1420]/30 shadow-[0_1px_2px_rgba(16,24,40,.06),0_6px_16px_-6px_rgba(110,20,32,.45)] hover:shadow-[0_2px_4px_rgba(16,24,40,.08),0_10px_22px_-6px_rgba(110,20,32,.55)] transition-shadow"
                >
                  <Icon name="Plus" size={16} className="mr-2" />
                  New Campaign
                </Button>

              </div>
            </div>

            {/* KPI row — lead counts scope to the filtered campaigns so they
                agree with the cards below instead of showing company-wide
                totals next to a filtered project count. */}
            <ProjectKpis
              totalProjects={totalItems}
              scopeProjects={scopeProjects}
              isFiltered={isFiltered}
            />

            {/* Filters + view toggle */}
            <div className="flex flex-col gap-3 lg:flex-row lg:items-start">
              <div className="min-w-0 flex-1">
                <DealsFilters
                  filters={filters}
                  onFiltersChange={handleFiltersChange}
                  onClearFilters={handleClearFilters}
                  dealCount={totalItems}
                  onBulkAction={handleBulkAction}
                  selectedCount={selectedDeals?.length}
                />
              </div>
              {/* Two equal pills, full width and centred on a phone — the
                  pair sat hard against the left edge of an otherwise empty
                  row. From lg it shrinks back to its own width beside the
                  filters. */}
              <div className="mx-auto flex w-full shrink-0 rounded-full border border-[#6E1420]/15 bg-card p-1 shadow-[0_1px_2px_rgba(16,24,40,.06),0_4px_12px_-4px_rgba(16,24,40,.12)] sm:w-auto sm:max-w-[260px] lg:mx-0">
                {["cards", "table"].map((v) => (
                  <button
                    key={v}
                    onClick={() => setViewMode(v)}
                    className={`flex-1 rounded-full px-5 py-2 text-sm font-semibold capitalize transition-colors sm:flex-none ${
                      viewMode === v
                        ? "bg-[#6E1420] text-white shadow-sm"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {v}
                  </button>
                ))}
              </div>
            </div>

            {/* List — cards (default) or table */}
            {viewMode === "cards" ? (
              loading ? (
                <div className="flex items-center justify-center py-20 text-muted-foreground">
                  <Icon name="Loader" size={22} className="mr-2 animate-spin" />
                  Loading campaigns…
                </div>
              ) : projects.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-20 text-center">
                  <Icon name="Layers" size={28} className="mb-2 text-muted-foreground" />
                  <p className="text-sm font-medium text-foreground">No projects found</p>
                </div>
              ) : (
                <div className="mt-4 grid grid-cols-1 gap-[26px] sm:grid-cols-2 xl:grid-cols-3">
                  {projects.map((project, i) => (
                    <ProjectCard
                      key={project.id}
                      project={project}
                      index={i}
                      onOpen={handleDealClick}
                    />
                  ))}
                </div>
              )
            ) : (
              /* Table + pagination — one rounded card: table is the body,
                 pagination is the footer, sharing border/shadow/corners.
                 Matches the deals & reports tables. */
              <div className="overflow-hidden rounded-2xl border border-[rgba(20,20,30,0.08)] shadow-[0_1px_2px_rgba(16,24,40,.04),0_4px_16px_rgba(16,24,40,.06)]">
                <DealsTable
                  deals={projects}
                  selectedDeals={selectedDeals}
                  onSelectDeal={handleSelectDeal}
                  onSelectAll={handleSelectAll}
                  onDealClick={handleDealClick}
                  sortConfig={sortConfig}
                  onSort={handleSort}
                  currentPage={currentPage}           
                  itemsPerPage={itemsPerPage}
                  onDelete={handleDeleteLead}
                  isLoading={loading}
                />

                <TablePagination
                  currentPage={currentPage}
                  totalPages={totalPages}
                  totalItems={totalItems}
                  itemsPerPage={itemsPerPage}
                  onPageChange={handlePageChange}
                  onItemsPerPageChange={handleItemsPerPageChange}
                />
              </div>
            )}

            {viewMode === "cards" && (
              <TablePagination
                currentPage={currentPage}
                totalPages={totalPages}
                totalItems={totalItems}
                itemsPerPage={itemsPerPage}
                onPageChange={handlePageChange}
                onItemsPerPageChange={handleItemsPerPageChange}
              />
            )}
          </div>
        </main>

        {/* Deal Drawer */}
        <DealDrawer
          deal={drawerDeal}
          mode={mode}
          isOpen={isDrawerOpen}
          onCreate={handleCreateLead}
          onUpdate={handleUpdateTasks}
          onClose={handleDrawerClose}
          selectedIds={selectedDeals}
          onBulkUpdate={handleBulkUpdateTasks} // 👈 NEW
        />
      </div>
    </>
  );
};

export default ProjectsPage;
