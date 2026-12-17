import React, { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import Icon from "../AppIcon";
import Button from "./Button";

import { fetchNotifications } from "services/notification.service";
import NotificationDropdown from "components/NotificationDropdown";
import { useNotification } from "NotificationContext";
import { useNotificationCount } from "hooks/useNotificationCount";
import Avatar from "react-avatar";
import { useQueryClient } from "@tanstack/react-query";
import { isMaskedUser } from "utils/permission";
import ThemeToggle from "components/ThemeToggle";
import { resetElevation } from "utils/elevation";
import { motion, useReducedMotion } from "framer-motion";
import { readCollapsed, subscribeCollapsed, toggleCollapsed } from "utils/sidebarCollapse";
const Header = ({ onMenuToggle, isSidebarOpen = false }) => {
  // `login_object` may be missing (fresh tab, mid-logout race) or
  // malformed (manual clear). Default to an empty object so the
  // unguarded `(LogInuser.username || "User")` reads below return undefined
  // instead of throwing and crashing the whole authenticated layout.
  // try/catch covers the malformed-JSON case where the bare
  // `JSON.parse` would throw a SyntaxError.
  const LogInuserstr = localStorage.getItem("login_object");
  let LogInuser = {};
  try {
    LogInuser = LogInuserstr ? JSON.parse(LogInuserstr) || {} : {};
  } catch {
    LogInuser = {};
  }

  // Restricted accounts get no notification bell. The feed carries
  // assignment and follow-up notices — internal-team workflow they have no
  // surface to act on, since Tasks, Activities and Next Contact are all
  // hidden from them. Gating the COUNT QUERY as well as the button stops the
  // poll outright rather than fetching a number nobody will see.
  const masked = isMaskedUser();

  /**
   * One button, two jobs.
   *
   * Desktop: collapses the sidebar to its icon rail. Mobile: opens and closes
   * the drawer. Those are different meanings, so the button has to know which
   * it is doing — and a media query can only switch a CLASS, never a prop or
   * a handler, which is why this is JS state rather than an `lg:` variant.
   */
  const reduceMotion = useReducedMotion();
  const [isDesktop, setIsDesktop] = useState(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia("(min-width: 1024px)").matches,
  );
  const [isRailCollapsed, setIsRailCollapsed] = useState(readCollapsed);

  useEffect(() => {
    const mql = window.matchMedia("(min-width: 1024px)");
    const onChange = (e) => setIsDesktop(e.matches);
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, []);

  // Also fires for OTHER TABS, so two windows open side by side stay in step
  // instead of disagreeing about the rail until one is reloaded.
  useEffect(() => subscribeCollapsed(setIsRailCollapsed), []);

  const handleMenuClick = () => {
    if (isDesktop) toggleCollapsed();
    else onMenuToggle?.();
  };

  const [isUserDropdownOpen, setIsUserDropdownOpen] = useState(false);
  const [isHelpDropdownOpen, setIsHelpDropdownOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const handleUserDropdownToggle = () => {
    setIsUserDropdownOpen(!isUserDropdownOpen);
    setIsHelpDropdownOpen(false);
  };

  const handleHelpDropdownToggle = () => {
    setIsHelpDropdownOpen(!isHelpDropdownOpen);
    setIsUserDropdownOpen(false);
  };

  const handleDropdownClose = () => {
    setIsUserDropdownOpen(false);
    setIsHelpDropdownOpen(false);
  };

  const handleLogout = () => {
    // Clear react-query cache
    queryClient.clear();

    // Step-up elevation goes with the session — see utils/elevation.
    resetElevation();

    // Explicit removes instead of `localStorage.clear()`. Wiping
    // everything also nuked unrelated keys: the
    // `followup_fired_*` dedupe set (so the same followup
    // reminders re-fire on next login), theme/sidebar prefs, and
    // any persisted React Query cache. List the auth-related keys
    // explicitly so additions don't accidentally clobber unrelated
    // state.
    [
      "auth_token",
      "login_object",
      "acl",
      "isAuthenticated",
      // Gateway pinned at sign-in (services/apiBase). Must go with the
      // session, or the next user inherits the previous one's gateway.
      "api_gateway",
    ].forEach((k) => localStorage.removeItem(k));

    // Also flush any per-user count caches set by leads.service.js
    // (key shape: `leads_count_cache_<userId>`). Even though the cache
    // is namespaced per user now, leaving previous-session entries
    // around just bloats localStorage and could resurrect stale data
    // if the same user logs in again within the TTL.
    Object.keys(localStorage).forEach((k) => {
      if (
        k.startsWith("leads_count_cache_") ||
        k.startsWith("users_cache_") ||
        k.startsWith("teams_cache_")
      ) {
        localStorage.removeItem(k);
      }
    });

    handleDropdownClose();
    navigate("/login", { replace: true });
  };

  const handleProfileClick = () => {
    // Navigate to profile
    console.log("Profile clicked");
    navigate("/profile");
    handleDropdownClose();
  };

  const handleSettingsClick = () => {
    // Navigate to settings
    console.log("Settings clicked");
    handleDropdownClose();
  };
  const { open, setOpen, setNotifications } = useNotification();
  const notificationRef = useRef(null);

  // Close the notification dropdown when clicking anywhere outside the bell + dropdown area.
  useEffect(() => {
    if (!open) return;
    const handleOutsideClick = (e) => {
      if (notificationRef.current && !notificationRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [open, setOpen]);

  // Shake the bell whenever there are unread notifications (count > 0): once on
  // load, again with sound on each new arrival, and as a periodic reminder. It
  // goes quiet only when the unread count reaches 0. `prevCountRef` starts null
  // so we can tell the very first server value apart from a live increase.
  const prevCountRef = useRef(null);
  const audioCtxRef = useRef(null);
  // True when notifications were already unread at page load: their chime is
  // played on the first user gesture (see the unlock effect).
  const pendingChimeRef = useRef(false);
  const [bellRinging, setBellRinging] = useState(false);
  // Holds the current shake's stop-timer so overlapping triggers don't leave
  // the bell stuck ringing.
  const ringTimerRef = useRef(null);
  // Latest count, mirrored into a ref so the 30-min reminder interval (which is
  // set up once) reads the current value instead of a stale closure.
  const countRef = useRef(0);

  // Shake the bell once (auto-stops after the 900ms animation). `withSound`
  // plays the chime — on for genuine new arrivals, off for the quieter 30-min
  // reminder.
  const triggerRing = (withSound) => {
    setBellRinging(true);
    if (withSound) playChime();
    if (ringTimerRef.current) clearTimeout(ringTimerRef.current);
    ringTimerRef.current = setTimeout(() => setBellRinging(false), 900);
  };

  const handleClick = async () => {
    setOpen(!open);

    // fetch only when opening
    if (!open) {
      const data = await fetchNotifications();
      setNotifications(data.list || []);
    }
  };
  const { data } = useNotificationCount(!open && !masked);
  const count = data || 0;

  // Short two-tone chime generated with the Web Audio API so we don't ship an
  // audio asset. Browsers block audio until the user has interacted with the
  // page; by then they've navigated/clicked, so the context resumes fine, and
  // if it's still blocked this fails silently rather than throwing.
  const playChime = () => {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtxRef.current) audioCtxRef.current = new Ctx();
      const ctx = audioCtxRef.current;
      if (ctx.state === "suspended") ctx.resume();
      const now = ctx.currentTime;
      [
        { freq: 880, start: 0 },
        { freq: 1174, start: 0.14 },
      ].forEach(({ freq, start }) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.0001, now + start);
        gain.gain.exponentialRampToValueAtTime(0.18, now + start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + start + 0.35);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + start);
        osc.stop(now + start + 0.36);
      });
    } catch {
      /* audio unavailable / blocked — ignore */
    }
  };

  // Keep the ref in sync for the reminder interval to read.
  useEffect(() => {
    countRef.current = count;
  }, [count]);

  useEffect(() => {
    // Wait for the first real value from the server; while it's still loading
    // `data` is undefined and `count` is a placeholder 0.
    if (data === undefined) return;
    const prev = prevCountRef.current;
    prevCountRef.current = count;
    if (count <= 0) return; // all read → nothing to shake about
    if (prev === null) {
      // First server value this session and there are unread notifications —
      // shake now; the chime waits for the user's first click/keypress,
      // because browsers refuse audio on a page nobody has touched yet.
      triggerRing(false);
      pendingChimeRef.current = true;
    } else if (count > prev) {
      // A genuinely new notification arrived while the page was open — shake
      // and play the chime.
      triggerRing(true);
    }
  }, [data, count]);

  // Reminder: every 30 minutes, as long as there are still unread
  // notifications (count > 0), shake the bell again (with the chime) so it doesn't
  // get forgotten. Stops on its own once everything is read. Set up once; reads
  // the live count via a ref.
  useEffect(() => {
    const THIRTY_MIN = 30 * 60 * 1000;
    const id = setInterval(() => {
      if (countRef.current > 0) {
        // Chimes too (2026-12-17): every shake of the bell is heard. If no
        // gesture has unlocked audio yet, the chime waits for the first one.
        triggerRing(true);
        if (!audioCtxRef.current || audioCtxRef.current.state !== "running") {
          pendingChimeRef.current = true;
        }
      }
    }, THIRTY_MIN);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Unlock audio on the first user gesture (browsers block it until then), and
  // play the chime owed for notifications that were already unread at load.
  useEffect(() => {
    const unlock = () => {
      try {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (Ctx) {
          if (!audioCtxRef.current) audioCtxRef.current = new Ctx();
          if (audioCtxRef.current.state === "suspended") audioCtxRef.current.resume();
        }
      } catch {
        /* audio unavailable — nothing to unlock */
      }
      if (pendingChimeRef.current && countRef.current > 0) playChime();
      pendingChimeRef.current = false;
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Clean up any pending shake timer on unmount.
  useEffect(() => () => clearTimeout(ringTimerRef.current), []);

  return (
    <>
      {/* z-30, not z-40.
          The header is persistent chrome, so it needs to sit above ordinary
          page content — but BELOW anything modal, or it covers the thing the
          user just opened. At z-40 it tied with the lead drawer's backdrop and
          won on DOM order, clipping the top of every drawer.

          Stacking scale in use:
            content   auto
            sidebar   lg:z-30   (z-50 on mobile, where it IS the modal)
            header    z-30
            drawers   z-40 backdrop / z-50 panel
            reminders z-60
            dialogs   z-70                                                */}
      <header className="fixed top-0 left-0 right-0 h-16 bg-background border-b border-border z-30">
        <div className="flex items-center justify-between h-full px-4 lg:px-6">
          {/* Left Section - Mobile Menu & Logo */}
          <div className="flex items-center space-x-4">
            {/* Menu button — NOT `lg:hidden` any more: on desktop it is the
                sidebar's collapse control.

                WHY IT LIVES HERE AND NOT IN THE SIDEBAR. A control that hides
                the sidebar must not be able to disappear with it. The old
                chevron sat on the rail's edge and shrank along with it.

                THE PADDING IS NOT COSMETIC. The header is `left-0` and the
                sidebar paints over it (both z-30, sidebar later in the DOM),
                so a button at the header's left edge is invisible on desktop
                and still keyboard-focusable — worse than absent. The
                `header-menu-btn` class in index.css pushes it clear of the
                rail, keyed off the same `sidebar-collapsed` body class
                everything else here uses, so it slides with the sidebar
                instead of being covered by it. */}
            {/* The offset lives on a WRAPPER, never on the button. With
                border-box sizing a 16rem padding-left on an h-10 w-10 button
                makes the BUTTON 16rem wide — a hit area and focus ring
                stretching across the whole sidebar. The span carries the
                offset; the button stays 40x40. */}
            <span className="header-menu-btn inline-flex">
            <Button
              variant="ghost"
              size="icon"
              onClick={handleMenuClick}
              className="h-10 w-10"
              aria-expanded={isDesktop ? !isRailCollapsed : isSidebarOpen}
              aria-controls="app-sidebar"
              aria-label={
                isDesktop
                  ? isRailCollapsed
                    ? "Expand navigation menu"
                    : "Collapse navigation menu"
                  : "Toggle navigation menu"
              }
            >
              {/* The icon TURNS on desktop rather than cutting between two
                  glyphs, so it reads as one control changing state. Mobile
                  keeps the hard Menu/X swap: "close the drawer" is a
                  different meaning from "collapse the rail" and the two
                  should not blur into the same gesture. */}
              <motion.span
                className="inline-flex"
                animate={{
                  rotate: reduceMotion ? 0 : isDesktop && isRailCollapsed ? 90 : 0,
                }}
                whileTap={reduceMotion ? undefined : { scale: 0.88 }}
                transition={{ type: "spring", stiffness: 420, damping: 24 }}
              >
                <Icon name={!isDesktop && isSidebarOpen ? "X" : "Menu"} size={20} />
              </motion.span>
            </Button>
            </span>

            {/* Desktop brand. Shown only when the sidebar is collapsed to its
                icon rail — while the sidebar is expanded it already shows the
                same logo and name, and this sat underneath it.
                Visibility and offset live in index.css, keyed off the
                `sidebar-collapsed` body class the Sidebar already sets. No
                Tailwind display utility here on purpose: `lg:flex` and the
                rule in index.css have identical specificity, so whichever
                landed later would win by accident. */}
            <div className="header-brand items-center space-x-3">
              {/* No logo tile here on purpose. This brand only appears while
                  the sidebar is collapsed to its icon rail — and that rail is
                  already showing the logo a few pixels to the left. A second
                  copy sat right beside it, half-hidden behind the rail. Just
                  the wordmark now. */}
              <div className="flex items-center space-x-2">
                <span className="text-lg font-semibold flag-flow">
                  CRM
                </span>
                <span className="px-2 py-0.5 text-xs font-medium bg-mahroon text-white rounded-full">
                  By Aajneeti Connect ltd.
                </span>
              </div>
            </div>

            {/* Compact brand — TABLETS ONLY, not phones.
                Hidden below sm because on a 375px screen the wordmark and the
                ACL pill ate the room the header actions needed: the avatar and
                the dropdown caret were being pushed off the right edge. The
                hamburger already identifies the app on a phone, and the
                sidebar carries the full brand once opened.
                Above lg the desktop .header-brand takes over, so this stays
                lg:hidden as well — the three states are: phone (nothing),
                tablet (this), desktop (.header-brand, and only while the rail
                is collapsed). */}
            <div className="hidden sm:flex items-center space-x-3 lg:hidden">
              <div className="flex items-center space-x-2" onClick={()=>navigate('/')}>
                <span className="text-lg font-semibold flag-flow">
                  CRM
                </span>
                <span className="px-2 py-0.5 text-xs font-medium bg-mahroon-200 text-accent-foreground rounded-full">
                  ACL
                </span>
              </div>
            </div>
          </div>

          {/* Right Section - Actions & User */}
          <div className="flex items-center space-x-2">
            {/* Light / dark switch, immediately left of the bell. Outside the
                `!masked` guard below on purpose — restricted accounts lose the
                bell because its feed is internal workflow, but a theme is
                nobody's business but the person looking at the screen. */}
            <ThemeToggle />

            {!masked && (
            <div className="relative" ref={notificationRef}>
              {/* Notifications */}
              {/* Notification button — matched to the reference icon by
                  sampling its pixels rather than by eye.

                  The key finding: the reference has NO coloured rim. Its blue
                  is a RADIAL FILL, strongest at the circumference
                  (rgb(208,231,254)) and fading inward to near-white
                  (rgb(245,249,253)) over about a quarter of the radius. The
                  only saturated colour anywhere in it is the glyph.

                  A first attempt used a conic gradient clipped to a rim, which
                  produced a hard rainbow ring the reference doesn't have — the
                  pixel profile showed saturation jumping to 107 at the edge
                  against the reference's 46, and in the wrong hue.

                  Hover keeps the request for moving gradient, but in blues
                  only and heavily blurred, so it reads as light drifting round
                  the rim rather than a spinning ring. Both animations sit
                  behind motion-safe:. */}
              <button
                type="button"
                aria-label="Notifications"
                onClick={handleClick}
                className="group relative grid h-10 w-10 place-items-center overflow-hidden rounded-full transition-shadow duration-300 hover:shadow-[0_0_14px_4px_rgba(96,165,250,0.40)]"
                style={{
                  // Matched to the reference's measured profile: strongest blue
                  // at the circumference, fading smoothly inward to near-white
                  // by the halfway point. The blue lives entirely in the FILL.
                  //
                  // The three stops are --bell-* in styles/tailwind.css so the
                  // dark theme can restate them; hardcoded here they made the
                  // bell a white porthole punched through a dark header.
                  //
                  // No rim shadow and no resting glow, deliberately. A 1px rim
                  // showed up in the pixel profile as a saturation spike (83
                  // against the reference's smooth 46 and falling) and an outer
                  // glow added a fuzzy halo the reference doesn't have. Both
                  // read as "not quite right" without being obvious why.
                  //
                  // Hover still lifts a glow — that's an affordance, and it
                  // doesn't disturb the resting shape.
                  background:
                    "radial-gradient(circle, var(--bell-core) 0%, var(--bell-mid) 46%, var(--bell-edge) 100%)",
                }}
              >
                {/* Drifting light — blue only, blurred, and under the glyph.
                    Invisible at rest; fades in and rotates on hover. */}
                <span
                  className="pointer-events-none absolute inset-[-50%] opacity-0 blur-md transition-opacity duration-300 group-hover:opacity-70 motion-safe:group-hover:animate-[spin_7s_linear_infinite]"
                  style={{
                    background:
                      "conic-gradient(from 0deg, transparent 0%, transparent 55%, #BFDBFE 72%, #7FB4FB 85%, transparent 100%)",
                  }}
                />

                {/* The glyph carries the only real colour, as in the reference. */}
                <svg
                  width="19"
                  height="19"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="url(#bellGradient)"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className={`relative origin-top motion-safe:group-hover:animate-bell-vibrate ${bellRinging ? "animate-bell-swing" : ""}`}
                >
                  <defs>
                    <linearGradient
                      id="bellGradient"
                      x1="0"
                      y1="24"
                      x2="24"
                      y2="0"
                      gradientUnits="userSpaceOnUse"
                    >
                      <stop offset="0%" stopColor="#F4C72B" />
                      <stop offset="45%" stopColor="#34A853" />
                      <stop offset="100%" stopColor="#4295FC" />
                    </linearGradient>
                  </defs>
                  <path d="M10.268 21a2 2 0 0 0 3.464 0" />
                  <path d="M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326" />
                </svg>
              </button>

              {/* Count badge — a sibling of the button, not a child: the button
                  now clips to a circle (overflow-hidden) so the gradient can't
                  escape it, and a badge inside would be clipped with it. */}
              {count > 0 && (
                <span className="pointer-events-none absolute -top-1.5 -right-1.5 flex items-center justify-center">
                  {bellRinging && (
                    <span className="absolute inline-flex h-full w-full rounded-full bg-red-500 opacity-70 animate-ping" />
                  )}
                  <span className="relative inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 bg-red-500 text-white text-[11px] font-semibold leading-none rounded-full ring-2 ring-background">
                    {count > 99 ? "99+" : count}
                  </span>
                </span>
              )}
              {open && <NotificationDropdown />}
            </div>
            )}
            {/* User Dropdown */}
            <div className="relative">
              <button
                onClick={handleUserDropdownToggle}
                className="flex items-center space-x-3 p-2 rounded-lg bg-muted hover:bg-muted transition-smooth"
                aria-label="User account menu"
              >
                <div className="w-8 h-8 rounded-full flex items-center justify-center">
                  <span className="text-sm font-medium text-primary-foreground">
                    <Avatar name={(LogInuser.username || "User")} size="32" round={true} />
                  </span>
                </div>
                <div className="hidden sm:block text-left">
                  <div className="text-sm font-medium text-foreground">
                    {(LogInuser.username || "User")}
                  </div>
                 
                </div>
                <Icon
                  name="ChevronDown"
                  size={16}
                  className={`transition-transform ${isUserDropdownOpen ? "rotate-180" : ""}`}
                />
              </button>
              {isUserDropdownOpen && (
                <>
                  {/* blur overlay */}
                  <div
                    className="fixed inset-0 z-[10] bg-black/10 backdrop-blur-[2px]"
                    onClick={handleDropdownClose}
                  />

                  {/* dropdown */}
                  <div className="absolute right-0 top-full mt-3 w-72 overflow-hidden rounded-2xl border border-white/20 bg-card/75 backdrop-blur-2xl shadow-[0_12px_40px_rgba(15,23,42,0.12)] z-[60] animate-in fade-in zoom-in-95 duration-200">

                    {/* top user section */}
                    <div className="p-5">
                      <div className="flex items-center gap-3">

                        {/* avatar */}
                        <div className="relative shrink-0">
                          <Avatar
                            name={(LogInuser.username || "User")}
                            size="46"
                            round={true}
                          />

                          <div className="absolute -bottom-1 -right-1 w-3.5 h-3.5 rounded-full bg-emerald-500 border-2 border-white" />
                        </div>

                        {/* user info */}
                        <div className="min-w-0">
                          <h3 className="text-sm font-semibold text-slate-900 truncate">
                            {(LogInuser.username || "User")}
                          </h3>

                          <p className="text-xs text-slate-500 truncate mt-0.5">
                            Aajneeti Connect ltd
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* divider */}
                    <div className="h-px bg-slate-200/70" />

                    {/* menu */}
                    <div className="p-2">

                      {/* profile */}
                      <button
                        onClick={handleProfileClick}
                        className="flex items-center gap-3 w-full rounded-xl px-3 py-3 text-sm text-slate-700 transition-all hover:bg-card/70"
                      >
                        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100">
                          <Icon name="User" size={17} />
                        </div>

                        <div className="flex-1 text-left">
                          <div className="font-medium">
                            Profile Settings
                          </div>

                          <div className="text-xs text-slate-500">
                            Manage account
                          </div>
                        </div>
                      </button>

                      {/* logout */}
                      <button
                        onClick={handleLogout}
                        className="flex items-center gap-3 w-full rounded-xl px-3 py-3 text-sm text-red-500 dark:text-red-400 transition-all hover:bg-red-50/80"
                      >
                        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-red-50">
                          <Icon name="LogOut" size={17} />
                        </div>

                        <div className="flex-1 text-left">
                          <div className="font-medium">
                            Sign Out
                          </div>

                          <div className="text-xs text-red-400">
                            Logout from account
                          </div>
                        </div>
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Backdrop for mobile dropdowns */}
      {/* {(isUserDropdownOpen || isHelpDropdownOpen) && (
        <div
          className="fixed inset-0 bg-black/20 z-40 lg:hidden"
          onClick={handleDropdownClose}
        />
      )} */}
    </>
  );
};

export default Header;
