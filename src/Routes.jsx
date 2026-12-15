import React, { lazy, Suspense } from "react";
import { BrowserRouter, Routes as RouterRoutes, Route } from "react-router-dom";
import ScrollToTop from "components/ScrollToTop";
import DocumentTitle from "components/DocumentTitle";
import ErrorBoundary from "components/ErrorBoundary";
import FollowupReminderManager from "components/FollowupReminderManager";
import ProtectedRoute from "routes/ProtectedRoute";
import {
  canSeeTeamPerformance,
  isElevated,
  canManageTeamMembers,
  canSeeVerifiedLeads,
  canSeeTasks,
  isSupAdmin,
} from "utils/permission";
import AppLayout from "components/ui/AppLayout";

// Eager: Login is the first screen for unauthenticated users — no point
// splitting it into its own chunk and showing a fallback spinner BEFORE
// the page they're trying to log into. NotFound is tiny so eager is fine.
import Login from "./pages/login";
import NotFound from "pages/NotFound";
import SiteVisitePage from "pages/sitevisites";

// Lazy: every protected page becomes its own chunk loaded on demand.
// Reps land on /leads and stay there 90% of the session — no reason to
// ship Reports, Settings, Help, Imports JS upfront.
const Dashboard       = lazy(() => import("./pages/dashboard"));
const Settings        = lazy(() => import("./pages/settings"));
const IntegrationsPage = lazy(() => import("./pages/integrations"));
const DealsPage       = lazy(() => import("./pages/deals"));
const InactiveLeadsPage = lazy(() => import("./pages/inactive-leads"));
const VerifiedLeadsPage = lazy(() => import("./pages/verified-leads"));
const EmailsPage      = lazy(() => import("./pages/emails"));
const Reports         = lazy(() => import("./pages/reports"));
const TeamPerformance = lazy(() => import("./pages/team-performance"));
const TeamMembers = lazy(() => import("./pages/team-members"));
const Activities      = lazy(() => import("./pages/activities"));
const Profile         = lazy(() => import("pages/profile"));
const TaskPage        = lazy(() => import("pages/tasks"));
const MeetingPage     = lazy(() => import("pages/meeting"));
const ImportPage      = lazy(() => import("pages/import"));
const Pipeline        = lazy(() => import("pages/pipeline"));
const ProjectsPage    = lazy(() => import("pages/campaigns"));
const ProjectDemoPage = lazy(() => import("pages/project"));
const HelpPage        = lazy(() => import("pages/help"));
// CallPage ("pages/call") and SalesTeam ("pages/sales-team") are deliberately
// NOT imported: both routes were removed because the pages throw on render.
// See the notes at their former <Route> positions below.

// Lightweight fallback shown while a route's chunk is being fetched.
// Centered spinner avoids layout shift; muted color so it doesn't fight
// any in-page loaders that might also be running.
const RouteFallback = () => (
  <div className="min-h-screen flex items-center justify-center bg-background">
    <div className="flex flex-col items-center gap-3">
      <div className="w-8 h-8 rounded-full border-2 border-primary/20 border-t-primary animate-spin" />
      <span className="text-xs text-muted-foreground">Loading…</span>
    </div>
  </div>
);

const Routes = () => {
  return (
    <BrowserRouter>
      <ErrorBoundary>
        <ScrollToTop />
        {/* Browser tab title, route-keyed. See components/DocumentTitle for
            why this is central rather than one <Helmet> per page. */}
        <DocumentTitle />
        {/* Global follow-up reminder timer - lives above the routes so it keeps
            running on every page (mounted once, survives navigation). */}
        <FollowupReminderManager />
        <Suspense fallback={<RouteFallback />}>
          <RouterRoutes>
            {/* Define your route here */}
            <Route path="/login" element={<Login />} />

            {/* Everything below shares one Header + Sidebar, mounted once by
                AppLayout. Previously each page rendered its own pair, so every
                navigation threw the chrome away and built it again. The guard
                sits on the layout, so it runs once per navigation instead of
                once per route element. */}
            <Route
              element={
                <ProtectedRoute>
                  <AppLayout />
                </ProtectedRoute>
              }
            >
            <Route
              path="/"
              element={<Dashboard />}
            />
            <Route
              path="/settings"
              element={
                <ProtectedRoute blockMasked>
                  <Settings />
                </ProtectedRoute>
              }
            />
            <Route
              path="/integrations"
              element={<IntegrationsPage />}
            />

            <Route
              path="/leads"
              element={<DealsPage />}
            />
            {/* Deep-linkable lead — same page, opens that lead's drawer.
                Exists so a pasted /leads/:id URL resolves on a cold load.
                In-app the id is written straight onto the address bar with
                history.replaceState rather than by navigating here, so the
                list never remounts. See the note in pages/deals/index.jsx. */}
            <Route
              path="/leads/:leadId"
              element={<DealsPage />}
            />

            {/* TeleCaller, admin type and the aajneeti account — the same
                predicate as the sidebar entry. */}
            <Route
              path="/verified-leads"
              element={
                <ProtectedRoute allow={canSeeVerifiedLeads}>
                  <VerifiedLeadsPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/inactive-leads"
              element={<InactiveLeadsPage />}
            />
            {/* /sales-team removed 2026-12-01. The page crashed the moment it
                rendered: pages/sales-team/index.jsx calls useLeads() with no
                argument, and the hook destructures `{ limit, page }` from it,
                so opening the URL threw and the app-wide ErrorBoundary took
                over the whole screen. It had no sidebar entry (that was
                already commented out), so nothing linked here and the only
                way in was typing the URL. The page folder is kept on disk;
                restore this route once its data wiring is rebuilt. */}
            <Route
              path="/emails"
              element={<EmailsPage />}
            />
            <Route
              path="/campaigns"
              element={<ProjectsPage />}
            />
            <Route
              path="/project"
              element={<ProjectDemoPage />}
            />
            <Route
              path="/dashboard"
              element={<Dashboard />}
            />
            {/* Internal-team surfaces — Tasks, Activities and Pipeline are
                hidden from restricted accounts in the sidebar, and closed here
                so the URL can't be typed or a shared deep link followed.
                Tasks use canSeeTasks: masked accounts stay out, except the
                aajneeti account (2026-12-15). */}
            <Route
              path="/tasks"
              element={
                <ProtectedRoute allow={canSeeTasks}>
                  <TaskPage />
                </ProtectedRoute>
              }
            />
            {/* Deep-linkable task — same page, opens the given task's drawer
                directly so a particular task can be shared via URL. Guarded
                as well: without it, a pasted /tasks/<id> would walk straight
                past the gate on /tasks above. */}
            <Route
              path="/tasks/:taskId"
              element={
                <ProtectedRoute allow={canSeeTasks}>
                  <TaskPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/reports"
              element={<Reports />}
            />
            {/* Owner role or admin-by-type. The sidebar entry is gated by the
                SAME predicate, but that is presentation — this is what
                actually closes the URL. */}
            <Route
              path="/team-performance"
              element={
                <ProtectedRoute allow={canSeeTeamPerformance}>
                  <TeamPerformance />
                </ProtectedRoute>
              }
            />
            {/* Owners + admins — the same `canManageTeamMembers` the sidebar entry uses, so the
                button and the URL cannot disagree about who may open it.
                Every save here creates or changes a real CRM login. */}
            <Route
              path="/team-members"
              element={
                <ProtectedRoute allow={canManageTeamMembers}>
                  <TeamMembers />
                </ProtectedRoute>
              }
            />
            <Route
              path="/activities"
              element={
                <ProtectedRoute blockMasked>
                  <Activities />
                </ProtectedRoute>
              }
            />
            <Route
              path="/profile"
              element={<Profile />}
            />
            <Route
              path="/meeting"
              element={<MeetingPage />}
            />
            {/* Site Visits is hidden from reps while the section is being
                built — the sidebar entry carries `adminOnly`. The URL was
                still open to anyone signed in, so the guard here closes it
                with the SAME predicate the sidebar now uses (isElevated:
                admin by type, or the Owner / Manager role). Button and URL
                therefore cannot disagree about who may open this. */}
            <Route
              path="/sitevisite"
              element={
                <ProtectedRoute allow={isElevated}>
                  <SiteVisitePage />
                </ProtectedRoute>
              }
            />
            {/* Import's sidebar entry is `isSupAdmin` — admin BY TYPE only,
                stricter than elevated, so Owner and Manager do not see it.
                The route now matches: bulk import rewrites lead data, and it
                was previously reachable by typing the URL as any rep. */}
            <Route
              path="/import"
              element={
                <ProtectedRoute allow={isSupAdmin}>
                  <ImportPage />
                </ProtectedRoute>
              }
            />
            {/* /call ("Training") removed 2026-12-01. pages/call/index.jsx
                references six identifiers that are never declared — `leads`,
                `setLeads`, `currentPage`, `setCurrentPage`, `itemsPerPage`
                and `filteredAndSortedDeals` — so delete threw a
                ReferenceError and the table could not paginate. Its sidebar
                entry was already commented out. The page folder is kept on
                disk; restore this route once the page's state is rebuilt. */}
            <Route
              path="/pipeline"
              element={
                <ProtectedRoute blockMasked>
                  <Pipeline />
                </ProtectedRoute>
              }
            />
            {/* Help Center — three patterns, same component, dispatches via useParams */}
            <Route
              path="/help"
              element={<HelpPage />}
            />
            <Route
              path="/help/:categoryId"
              element={<HelpPage />}
            />
            <Route
              path="/help/:categoryId/:articleId"
              element={<HelpPage />}
            />
            </Route>

            <Route path="*" element={<NotFound />} />
          </RouterRoutes>
        </Suspense>
      </ErrorBoundary>
    </BrowserRouter>
  );
};

export default Routes;
