import { motion, AnimatePresence } from "framer-motion";
import { useNotification } from "NotificationContext";
import { useState, useRef, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { markAllNotificationsRead } from "services/notification.service";
import { ChevronLeft, ChevronRight } from "lucide-react";

/**
 * Where a notification's record lives, for the types that can actually be
 * opened.
 *
 * Both pages read the id off `location.state` and open the record's drawer,
 * fetching it BY ID — so this works even when the record is filtered out of
 * the list or sits on page nine.
 *
 * Deliberately a short list. A row is only given a click target when there is
 * somewhere real to land: `/call` and `/sales-team` were removed as routes,
 * and Account/Contact have no page of their own, so those stay inert rather
 * than navigating somewhere misleading.
 */
const RECORD_ROUTES = {
  Lead: (id) => ["/leads", { state: { leadId: id } }],
  Task: (id) => ["/tasks", { state: { taskId: id } }],
};

// 8 per page keeps pagination clicks manageable for users with dozens of
// notifications, while each page still scrolls cleanly within the body cap.
const PAGE_SIZE = 5;

const NotificationDropdown = () => {
  const audioRef = useRef(null);
  const prevCountRef = useRef(0);
  // Body scroll container — used to bounce back to the top whenever the
  // user flips to a new page, so the new items are visible immediately.
  const bodyRef = useRef(null);
  const [activeTab, setActiveTab] = useState("all");
  const [page, setPage] = useState(1);
  const { open, setOpen, notifications, setNotifications } = useNotification();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  /**
   * Opens the record a notification is about.
   *
   * The rows have carried `cursor-pointer` since they were written but never
   * had a handler, so clicking one did nothing — worse than showing little
   * detail, because the pointer promises something. The id is already in the
   * payload (`relatedParentId`), so this needs no extra request.
   */
  const openRecord = (item) => {
    const route = RECORD_ROUTES[item.recordType];
    if (!route || !item.recordId) return;
    setOpen(false); // close the panel first, or it hangs over the drawer
    navigate(...route(item.recordId));
  };

  // Reset to page 1 whenever the tab switches or the notifications list size
  // changes — otherwise switching to "Unread" with a higher page index would
  // render an empty page.
  useEffect(() => {
    setPage(1);
  }, [activeTab, notifications.length]);

  // Smoothly scroll the inner list to top whenever the active page changes.
  useEffect(() => {
    if (bodyRef.current) {
      bodyRef.current.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, [page]);
  useEffect(() => {
    if (notifications.length > prevCountRef.current) {
      // `.play()` returns a PROMISE, and it rejects routinely: the browser
      // blocks audio before the user has interacted with the page, and
      // `/notification.mp3` is not in public/ at all, so it rejects with
      // NotSupportedError every time. Unhandled, that surfaced as
      // "Uncaught (in promise)" in the console on every new notification —
      // noise that buries real errors while debugging.
      //
      // A chime failing is not worth telling anyone about, so it is swallowed
      // rather than reported.
      audioRef.current?.play?.()?.catch(() => {});
    }
    prevCountRef.current = notifications.length;
  }, [notifications]);

  if (!open) return null;

  const handleMarkAllRead = async () => {
    try {
      await markAllNotificationsRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
      queryClient.setQueryData(["notification-count"], 0);
    } catch (err) {
      console.error("Failed to mark all notifications as read", err);
    }
  };


  // logged-in user id (used to detect "assigned ... to you")
  const currentUserId = (() => {
    try {
      return JSON.parse(localStorage.getItem("login_object") || "{}")?.id || null;
    } catch {
      return null;
    }
  })();

  // "Lead" -> "lead", "CAttendanceRequest" -> "attendance request"
  const entityLabel = (type) => {
    if (!type) return "record";
    const map = {
      Lead: "lead",
      Task: "task",
      Meeting: "meeting",
      Call: "call",
      Account: "account",
      Contact: "contact",
      Case: "case",
      Project: "project",
      Opportunity: "deal",
      CAttendanceRequest: "attendance request",
    };
    return map[type] || type.replace(/([A-Z])/g, " $1").trim().toLowerCase();
  };

  // "dateEnd" -> "date end", "assignedUserId" -> "assigned user"
  const fieldLabel = (field) =>
    String(field || "")
      .replace(/([A-Z])/g, " $1")
      .replace(/\bId\b/gi, "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();

  // build one readable sentence from a notification
  const parseNotification = (n) => {
    const note = n.noteData || {};
    const data = note.data || {};

    // "Record" rows in the list payload carry no actor at all — noteData,
    // data and createdById are all null — so there is genuinely nobody to
    // name. Keep it null here rather than inventing a "Someone" that made
    // every row read identically.
    const actorName = note.createdByName || n.data?.userName || null;

    const parentType = note.parentType || n.relatedParentType || "";
    // `relatedParentName` is where the record's name lives on the raw list
    // payload (e.g. "Sandeep Verma"). It was missing from this chain, so every
    // Record notification lost its name and collapsed to a bare "lead".
    const parentName =
      note.parentName || n.data?.entityName || n.relatedParentName || "";
    const entity = entityLabel(parentType);
    // With a known actor the record name belongs inside the sentence. Without
    // one the record itself becomes the bold subject, so leave its name out of
    // the message to avoid "Sandeep Verma updated lead Sandeep Verma".
    const target =
      actorName && parentName ? `${entity} ${parentName}` : entity;

    const noteType = note.type || n.type;

    // Where this row points. `relatedParentId` is the grouped "Record" row's
    // id for the lead/task itself; `note.parentId` covers the ungrouped rows.
    const recordId = note.parentId || n.relatedParentId || null;
    const recordType = parentType || null;

    // How many unread updates this group holds. The list payload gives
    // `groupedUnreadCount` (populated) but `groupedCount: -1` (never is), so
    // "2 new" is sayable and "2 of 7" is not.
    const unreadInGroup = Number(n.groupedUnreadCount) || 0;

    // No actor → passive voice, with the record name as the subject:
    // "**Sandeep Verma** was updated".
    if (!actorName) {
      // A grouped Record row carries NO note at all — no type, no data, no
      // actor — so `passive[undefined]` fell through to a bare "was updated"
      // on every one of them. When the payload tells us how many unread
      // updates are behind the row, say that instead: it is the only real
      // information these rows have, and it is more use than the fallback.
      if (!noteType && unreadInGroup > 0) {
        return {
          id: n.id,
          actor: parentName || entity,
          message: `has ${unreadInGroup} new update${unreadInGroup === 1 ? "" : "s"}`,
          entity: parentType,
          time: n.createdAt,
          read: n.read,
          recordId,
          recordType,
          unreadInGroup,
        };
      }

      const passive = {
        Post: "has a new comment",
        Create: "was created",
        CreateRelated: "has a new related record",
        Assign: "was assigned",
        Status: `status changed${data.value ? ` to ${data.value}` : ""}`,
        Update: "was updated",
        Relate: "was linked",
        EmailReceived: "received a new email",
        EmailSent: "had an email sent",
      };
      return {
        id: n.id,
        actor: parentName || entity,
        message: passive[noteType] || "was updated",
        entity: parentType,
        time: n.createdAt,
        read: n.read,
        recordId,
        recordType,
        unreadInGroup,
      };
    }

    let message;
    switch (noteType) {
      case "Post":
        message = note.post
          ? `commented on ${target}: "${note.post}"`
          : `commented on ${target}`;
        break;
      case "Create":
        message = `created ${target}`;
        break;
      case "CreateRelated":
        message = `created ${entityLabel(data.entityType)} ${data.entityName || ""}`.trim();
        break;
      case "Assign": {
        const toMe =
          data.assignedUserId && data.assignedUserId === currentUserId;
        const who = toMe ? "you" : data.assignedUserName || "someone";
        message = `assigned ${target} to ${who}`;
        break;
      }
      case "Status":
        message = `changed ${fieldLabel(data.field) || "status"} of ${target} to ${data.value || ""}`.trim();
        break;
      case "Update": {
        const fields = Array.isArray(data.fields)
          ? data.fields.map(fieldLabel).filter(Boolean)
          : [];
        message = fields.length
          ? `updated ${fields.join(", ")} of ${target}`
          : `updated ${target}`;
        break;
      }
      case "Relate":
        message = `linked ${target}`;
        break;
      case "EmailReceived":
        message = `received a new email on ${target}`;
        break;
      case "EmailSent":
        message = `sent an email on ${target}`;
        break;
      default:
        message = `updated ${target}`;
    }

    return {
      id: n.id,
      actor: actorName,
      message,
      entity: parentType,
      time: n.createdAt,
      read: n.read,
      recordId,
      recordType,
      unreadInGroup,
    };
  };

  const formatTime = (date) => {
    const d = new Date(date);
    const now = new Date();
    const diff = (now - d) / 1000;

    if (diff < 60) return "Just now";
    if (diff < 3600) return `${Math.floor(diff / 60)} min ago`;
    if (diff < 86400) return `${Math.floor(diff / 3600)} hrs ago`;

    return d.toLocaleDateString();
  };
  const formatEntity = (type) => {
    const map = {
      Meeting: "📅 Meeting",
      Lead: "👤 Lead",
      Task: "✅ Task",
      Call: "📞 Call",
      Account: "🏢 Account",
      Contact: "👤 Contact",
      Case: "📂 Case",
      Project: "📁 Project",
      Note: "📝 Update",
    };
    return map[type] || "🔔 Notification";
  };
  // notification filter
  const filterNotification =
    activeTab == "unread"
      ? notifications.filter((n) => !n.read)
      : notifications;

  // Page-based pagination
  const pageCount = Math.max(1, Math.ceil(filterNotification.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount);
  const visibleNotification = filterNotification.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE,
  );

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0, y: -10, scale: 0.95 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -10, scale: 0.95 }}
          transition={{ duration: 0.25 }}
          // Mobile: FIXED to the viewport (anchored to the header's bottom +
          // even horizontal margins) so it can't drift off-screen because the
          // bell button is inset by the avatar + header padding.
          // sm+: original behaviour — absolute, right-anchored to the bell.
          className="fixed inset-x-3 top-16 mt-2 z-50 sm:absolute sm:inset-auto sm:right-0 sm:top-auto sm:mt-3 sm:w-96"
        >
          {/* Caret only shows on sm+ where the dropdown is anchored to the
              bell. On mobile the dropdown spans the viewport, so a caret
              pointing at the bell would be misleading. */}
          <div className="hidden sm:block absolute -top-1.5 right-5 w-3 h-3 rotate-45 bg-card border-l border-t border-border z-[51]" />

          {/* Inner panel — rounded + overflow-hidden so the inner sections
              (header, body, pagination footer) clip cleanly to the corners. */}
          <div className="bg-card shadow-2xl rounded-2xl border border-border overflow-hidden">
            <audio ref={audioRef} src="/notification.mp3" preload="auto" />
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 px-3 sm:px-4 py-3 border-b">
            <h3 className="font-semibold text-gray-800">Notifications</h3>

            <div className="flex items-center flex-wrap gap-1.5 sm:gap-2 text-xs">
              <button
                onClick={() => setActiveTab("all")}
                className={`px-2 py-1 rounded-full ${activeTab === "all" ? "bg-gray-100" : "text-gray-500"}`}
              >
                All
              </button>
              <button
                onClick={() => setActiveTab("unread")}
                className={`px-2 py-1 rounded-full ${activeTab === "unread" ? "bg-gray-100" : "text-gray-500"}`}
              >
                Unread
              </button>
              {notifications.some((n) => !n.read) && (
                <button
                  onClick={handleMarkAllRead}
                  className="px-2 py-1 rounded-full font-medium text-blue-600 dark:text-blue-300 hover:bg-blue-50"
                >
                  Mark all read
                </button>
              )}
            </div>
          </div>
          {/* Body — height capped so each page fits without internal scroll;
              when a page is taller than the cap, overflow-y-auto + scroll-smooth
              keeps the scroll polite. */}
          <div
            ref={bodyRef}
            className="max-h-[360px] overflow-y-auto scroll-smooth"
          >
            {filterNotification.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-10 text-center">
                <div className="text-3xl mb-2">🔔</div>
                <p className="text-sm text-gray-500">
                  {activeTab === "unread"
                    ? "You're all caught up 🎉"
                    : "No notifications yet"}
                </p>
              </div>
            ) : (
              visibleNotification.map((n) => {
                const item = parseNotification(n);
                const isUnread = !item.read;
                // Only rows that can actually open something get the pointer,
                // the hover and the keyboard affordances.
                const canOpen = Boolean(
                  item.recordId && RECORD_ROUTES[item.recordType],
                );

                return (
                  <motion.div
                    key={item.id}
                    initial={{ opacity: 0, x: 20 }}
                    animate={{ opacity: 1, x: 0 }}
                    role={canOpen ? "button" : undefined}
                    tabIndex={canOpen ? 0 : undefined}
                    onClick={canOpen ? () => openRecord(item) : undefined}
                    onKeyDown={
                      canOpen
                        ? (e) => {
                            // Space scrolls the panel by default; both keys
                            // activate a button, so handle them together.
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              openRecord(item);
                            }
                          }
                        : undefined
                    }
                    aria-label={
                      canOpen
                        ? `Open ${item.actor} — ${item.message}`
                        : undefined
                    }
                    className={`flex gap-3 px-4 py-3 border-b focus:outline-none ${
                      canOpen
                        ? "cursor-pointer hover:bg-gray-50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#AC2334]"
                        : "cursor-default"
                    } ${isUnread ? "bg-gray-50" : ""}`}
                  >
                    {/* Avatar */}
                    <div className="relative">
                      <div className="w-10 h-10 rounded-full bg-gray-200 flex items-center justify-center font-semibold">
                        {item.actor?.[0]?.toUpperCase()}
                      </div>
                    </div>

                    {/* Content */}
                    <div className="flex-1 min-w-0">
                      {/* Readable message */}
                      <p className="text-sm text-gray-800 leading-snug">
                        <span className="font-semibold">{item.actor}</span>{" "}
                        <span className="text-gray-600">{item.message}</span>
                      </p>

                      {/* Entity tag + time */}
                      <p className="text-xs text-gray-400 mt-1">
                        {formatEntity(item.entity)} · {formatTime(item.time)}
                      </p>
                    </div>

                    {/* Unread marker. A count when the payload gives one —
                        grouped rows stand for several updates, and a single
                        dot made "1 new" and "6 new" look identical. Falls
                        back to the plain dot otherwise. */}
                    {isUnread &&
                      (item.unreadInGroup > 1 ? (
                        <span
                          className="mt-1 shrink-0 self-start rounded-full bg-green-500 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white tabular-nums"
                          title={`${item.unreadInGroup} unread updates`}
                        >
                          {item.unreadInGroup}
                        </span>
                      ) : (
                        <div className="w-2 h-2 bg-green-500 rounded-full mt-2 shrink-0" />
                      ))}
                  </motion.div>
                );
              })
            )}
          </div>

          {/* Pagination footer — shows the moment the list has more than one
              page worth of items. Sticky-feeling bar with arrow buttons and a
              clear "Page X of Y · N total" indicator. */}
          {filterNotification.length > PAGE_SIZE && (
            <div className="flex items-center justify-between gap-2 px-3 sm:px-4 py-2.5 border-t bg-gray-50">
              <button
                type="button"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={safePage <= 1}
                aria-label="Previous page"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-gray-200 bg-card text-xs font-medium text-gray-700 hover:bg-gray-50 hover:border-gray-300 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Prev
              </button>

              <div className="text-[11px] sm:text-xs text-gray-500 tabular-nums text-center min-w-0">
                <span className="hidden sm:inline">Page </span>
                <span className="font-semibold text-gray-800">{safePage}</span>
                <span className="mx-1">/</span>
                <span className="font-semibold text-gray-800">{pageCount}</span>
                <span className="ml-1.5 hidden sm:inline text-gray-400">
                  · {filterNotification.length} total
                </span>
              </div>

              <button
                type="button"
                onClick={() => setPage((p) => Math.min(pageCount, p + 1))}
                disabled={safePage >= pageCount}
                aria-label="Next page"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-gray-200 bg-card text-xs font-medium text-gray-700 hover:bg-gray-50 hover:border-gray-300 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                Next
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default NotificationDropdown;
