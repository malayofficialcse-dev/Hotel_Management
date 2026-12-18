"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { api, type AdminDepartment, type AdminEmployee, type AdminHotel, type AdminRoom, type HousekeepingTask, type UserSession } from "@/lib/api-client";
import { FigmaIcon } from "@/components/figma-icon";
import { adminNavigation, type AdminSection } from "./admin-data";
import { getEffectivePermissions, type AdminModule } from "@/lib/rbac";

type SearchItem = { label: string; detail: string; href: string };

const icons: Record<AdminSection, string> = {
  dashboard: "▦",
  hotels: "⌂",
  rooms: "▤",
  reservations: "▣",
  customers: "♙",
  departments: "♧",
  employees: "♙",
  payroll: "₹",
  holidays: "☀",
  leave: "▤",
  attendance: "✓",
  letters: "✉",
  "my-attendance": "✓",
  "my-leave": "▤",
  "my-letters": "✉",
  "my-payslips": "₹",
  housekeeping: "♧",
  "guest-requests": "✉",
  roles: "⛨",
  payments: "▱",
  offers: "◇",
  reviews: "☆",
  restaurants: "♨",
  "restaurant-dining": "▦",
  "restaurant-front-desk": "✓",
  "restaurant-orders": "▤",
  "restaurant-payments": "₹",
  reports: "▥",
  notifications: "♧",
  audit: "◷",
  settings: "⚙",
  profile: "♙",
};

export function AdminShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const current = pathname.split("/")[2] || "dashboard";
  const [adminUser, setAdminUser] = useState<UserSession | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [searchOpen, setSearchOpen] = useState(false);
  const [hrExpanded, setHrExpanded] = useState(["employees", "payroll", "holidays", "leave", "attendance", "letters"].includes(current));
  const [employeeExpanded, setEmployeeExpanded] = useState(["my-attendance", "my-leave", "my-letters", "my-payslips"].includes(current));
  const [restaurantsExpanded, setRestaurantsExpanded] = useState(["restaurants", "restaurant-dining", "restaurant-front-desk", "restaurant-orders", "restaurant-payments"].includes(current));

  const [rbacVersion, setRbacVersion] = useState(0);

  useEffect(() => {
    const syncUser = () => {
      const user = api.getUser();
      setAdminUser(user);
    };
    const syncRbac = () => {
      setRbacVersion((v) => v + 1);
      setHasLoadedSearch(false);
      setSearchItems([]);
    };
    syncUser();
    window.addEventListener("stayease-user-updated", syncUser);
    window.addEventListener("stayease-rbac-updated", syncRbac);
    return () => {
      window.removeEventListener("stayease-user-updated", syncUser);
      window.removeEventListener("stayease-rbac-updated", syncRbac);
    };
  }, []);

  const effectivePermissions = useMemo(() => {
    return getEffectivePermissions(adminUser);
  }, [adminUser, rbacVersion]);

  const isSuperAdmin = adminUser?.role === "ADMIN" || adminUser?.email?.toLowerCase() === "mala@gmail.com";
  const isHrManager = ["ADMIN", "SUPER_ADMIN", "HOTEL_ADMIN", "HOTEL_MANAGER", "HOTEL_HEAD", "MANAGER", "HR", "HR_ADMIN"].includes(String(adminUser?.role || "").toUpperCase());

  const visibleNavItems = useMemo(() => {
    function canViewSection(secId: AdminSection): boolean {
      if (isSuperAdmin) return true;
      if (secId === "profile") return true;
      if (secId.startsWith("my-")) return Boolean(adminUser?.employeeCode);
      if (secId === "settings") return false;
      if (secId === "roles") return Boolean(effectivePermissions.roles?.view);
      if (secId === "audit") return false;
      if (secId === "notifications") {
        return Object.values(effectivePermissions).some((p) => p && p.view);
      }
      if (["payroll", "holidays", "leave", "attendance", "letters"].includes(secId)) {
        return isHrManager || Boolean(
          effectivePermissions.employees?.view &&
          (effectivePermissions.employees.create || effectivePermissions.employees.edit),
        );
      }
      const moduleId = (["payroll", "holidays", "leave", "attendance"].includes(secId)
        ? "employees"
        : secId === "guest-requests"
          ? "housekeeping"
          : secId === "restaurant-dining"
            ? "restaurants"
            : secId === "restaurant-front-desk"
              ? "restaurantFrontDesk"
            : secId === "restaurant-orders"
              ? "restaurantOrders"
            : secId === "restaurant-payments"
              ? "restaurantPayments"
            : secId) as AdminModule;
      const modPerm = effectivePermissions[moduleId];
      return Boolean(modPerm && modPerm.view);
    }
    return adminNavigation.filter((item) => canViewSection(item.id));
  }, [adminUser, effectivePermissions, isHrManager, isSuperAdmin]);

  function handleLogout() {
    api.logout();
    router.push("/admin/login");
  }
  const [searchQuery, setSearchQuery] = useState("");
  const [searchItems, setSearchItems] = useState<SearchItem[]>([]);
  const [searchErrors, setSearchErrors] = useState<string[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [hasLoadedSearch, setHasLoadedSearch] = useState(false);
  const searchInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    function handleShortcut(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearchOpen(true);
      }
      if (event.key === "Escape") setSearchOpen(false);
    }
    document.addEventListener("keydown", handleShortcut);
    return () => document.removeEventListener("keydown", handleShortcut);
  }, []);

  useEffect(() => {
    if (!searchOpen) return;
    searchInput.current?.focus();
    if (hasLoadedSearch) return;

    let active = true;
    setSearchLoading(true);
    Promise.allSettled([
      effectivePermissions.hotels.view ? api.getAdminHotels() : Promise.resolve([]),
      effectivePermissions.rooms.view ? api.getAdminRooms() : Promise.resolve([]),
      effectivePermissions.departments.view ? api.getAdminDepartments() : Promise.resolve([]),
      effectivePermissions.employees.view ? api.getAdminEmployees() : Promise.resolve([]),
      effectivePermissions.housekeeping.view ? api.getAdminHousekeepingTasks() : Promise.resolve([]),
    ]).then(([hotels, rooms, departments, employees, tasks]) => {
      if (!active) return;
      const items: SearchItem[] = [];
      const errors: string[] = [];
      if (hotels.status === "fulfilled") {
        items.push(...hotels.value.map((hotel: AdminHotel) => ({
          label: hotel.name,
          detail: `${hotel.city} · Hotel`,
          href: `/admin/hotels/${encodeURIComponent(hotel.slug || hotel._id)}`,
        })));
      } else if (effectivePermissions.hotels.view) errors.push("Hotels");
      if (rooms.status === "fulfilled") {
        items.push(...rooms.value.map((room: AdminRoom) => ({
          label: room.name,
          detail: `${room.hotelId} · Room`,
          href: "/admin/rooms",
        })));
      } else if (effectivePermissions.rooms.view) errors.push("Rooms");
      if (departments.status === "fulfilled") {
        items.push(...departments.value.map((department: AdminDepartment) => ({
          label: department.name,
          detail: "Shared department · All properties",
          href: "/admin/departments",
        })));
      } else if (effectivePermissions.departments.view) errors.push("Departments");
      if (employees.status === "fulfilled") {
        items.push(...employees.value.map((employee: AdminEmployee) => ({
          label: employee.name,
          detail: `${employee.email} · Employee`,
          href: `/admin/employees/${encodeURIComponent(employee.id)}`,
        })));
      } else if (effectivePermissions.employees.view) errors.push("Employees");
      if (tasks.status === "fulfilled") {
        items.push(...tasks.value.map((task: HousekeepingTask) => ({
          label: `Room ${task.roomNumber}`,
          detail: `${task.hotelId} · Housekeeping`,
          href: "/admin/housekeeping",
        })));
      } else if (effectivePermissions.housekeeping.view) errors.push("Housekeeping");

      setSearchItems(items);
      setSearchErrors(errors);
      setHasLoadedSearch(true);
    }).catch((error: unknown) => {
      if (active) {
        console.error("[Admin workspace] search failed", error);
        setSearchErrors(["workspace records"]);
      }
    }).finally(() => {
      if (active) setSearchLoading(false);
    });
    return () => { active = false; };
  }, [searchOpen, hasLoadedSearch, effectivePermissions]);

  const matchingSections = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return visibleNavItems.filter((item) => !query || item.label.toLowerCase().includes(query));
  }, [searchQuery, visibleNavItems]);
  const matchingRecords = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return searchItems
      .filter((item) => !query || `${item.label} ${item.detail}`.toLowerCase().includes(query))
      .slice(0, 8);
  }, [searchItems, searchQuery]);

  function navigateFromSearch(href: string) {
    setSearchOpen(false);
    setSearchQuery("");
    router.push(href);
  }

  return (
    <div className={`admin-root ${sidebarOpen ? "" : "is-sidebar-collapsed"}`}>
      <aside className="admin-sidebar">
        <Link href="/admin" className="admin-brand">
          <span className="admin-brand-mark">S</span>
          <span>StayEase</span>
        </Link>
        <div className="admin-side-caption">PORTFOLIO WORKSPACE</div>
        <div className="admin-property-picker">
          <span className="admin-property-avatar">A</span>
          <span>
            <strong>{isSuperAdmin ? "All properties" : "Assigned property"}</strong>
            <small>{isSuperAdmin ? "Portfolio workspace" : [adminUser?.hotelId, adminUser?.department?.name].filter(Boolean).join(" · ") || "No property or department assigned"}</small>
          </span>
          <span className="admin-picker-arrow">⌄</span>
        </div>
        <nav className="admin-nav" aria-label="Admin navigation">
          {(() => {
            let lastGroup = "";
            return visibleNavItems.map((item) => {
              const currentGroup = item.group || (
                ["dashboard", "hotels", "rooms", "reservations", "customers", "departments", "employees", "housekeeping", "guest-requests", "roles", "payments", "offers", "reviews"].includes(item.id)
                  ? "WORKSPACE"
                  : ["reports"].includes(item.id)
                    ? "INSIGHTS"
                    : "SYSTEM"
              );
              const showGroupHeader = currentGroup !== lastGroup;
              const isCollapsibleGroup = ["HR", "EMPLOYEE", "RESTAURANTS"].includes(currentGroup);
              const groupExpanded = currentGroup === "HR" ? hrExpanded : currentGroup === "EMPLOYEE" ? employeeExpanded : restaurantsExpanded;
              const groupLabel = currentGroup === "HR" ? "HUMAN RESOURCES" : currentGroup === "EMPLOYEE" ? "EMPLOYEE" : "RESTAURANTS";
              if (showGroupHeader) {
                lastGroup = currentGroup;
              }
              return (
                <div key={item.id}>
                  {showGroupHeader && isCollapsibleGroup && (
                    <button type="button" className="admin-nav-group w-full cursor-pointer border-0 bg-transparent text-left" aria-expanded={groupExpanded} onClick={() => currentGroup === "HR" ? setHrExpanded((expanded) => !expanded) : currentGroup === "EMPLOYEE" ? setEmployeeExpanded((expanded) => !expanded) : setRestaurantsExpanded((expanded) => !expanded)}>
                      <span className="flex items-center justify-between"><span>{groupLabel}</span><span aria-hidden="true">{groupExpanded ? "⌄" : "›"}</span></span>
                    </button>
                  )}
                  {showGroupHeader && !isCollapsibleGroup && <div className="admin-nav-group">{currentGroup}</div>}
                  {(!isCollapsibleGroup || groupExpanded) && <>
                  <Link
                    href={item.id === "dashboard" ? "/admin" : `/admin/${item.id}`}
                    className={`admin-nav-link ${current === item.id ? "is-active" : ""}`}
                    style={isCollapsibleGroup ? { paddingLeft: "1.75rem" } : undefined}
                    aria-current={current === item.id ? "page" : undefined}
                  >
                    <span className="admin-nav-icon" aria-hidden="true">{icons[item.id]}</span>
                    <span>{item.label}</span>
                  </Link>
                  </>}
                  {item.id === "reservations" && (
                    <Link
                      href="/admin/check-in"
                      className={`admin-nav-link ${current === "check-in" ? "is-active" : ""}`}
                      style={{ paddingLeft: "1.75rem", fontSize: "0.75rem" }}
                    >
                      <span className="admin-nav-icon" aria-hidden="true">🔑</span>
                      <span>QR Check-In Scanner</span>
                    </Link>
                  )}
                </div>
              );
            });
          })()}
        </nav>
        <div className="admin-sidebar-bottom">
          <div className="admin-sidebar-note">Portfolio operations</div>
          <Link href="/" className="admin-customer-link">← View customer website</Link>
          <div
            className="admin-user"
            style={{ cursor: "pointer" }}
            onClick={() => router.push("/admin/profile")}
            title="Click to view and edit administrator profile"
          >
            <span className="admin-user-avatar">{adminUser?.name?.[0] || "M"}</span>
            <span><strong>{adminUser?.name || "Mala Admin"}</strong><small>{adminUser?.email || "mala@gmail.com"} &middot; Profile</small></span>
            <span className="admin-picker-arrow">→</span>
          </div>
        </div>
      </aside>
      <div className="admin-main">
        <header className="admin-topbar">
          <button
            type="button"
            className="admin-sidebar-toggle"
            aria-label={sidebarOpen ? "Close sidebar" : "Open sidebar"}
            aria-expanded={sidebarOpen}
            title={sidebarOpen ? "Close sidebar" : "Open sidebar"}
            onClick={() => setSidebarOpen((open) => !open)}
          >
            <span aria-hidden="true">{sidebarOpen ? "‹" : "›"}</span>
          </button>
          <div className="admin-breadcrumb"><span>Workspace</span><span className="admin-crumb-sep">/</span><strong>Portfolio</strong></div>
          <div className="admin-top-actions">
            <button type="button" className="admin-search-global" aria-label="Search workspace" onClick={() => setSearchOpen(true)}>⌕ <span>Search anything...</span><kbd>⌘ K</kbd></button>
            <button type="button" className="admin-icon-button" aria-label="Help">?</button>
            <button type="button" className="admin-icon-button admin-bell" aria-label="Open notifications" onClick={() => router.push("/admin/notifications")}>
              <FigmaIcon name="bell" className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => router.push("/admin/profile")}
              className="admin-secondary-button"
              style={{ padding: "4px 10px", fontSize: "11px", height: "auto" }}
              title="View and edit profile"
            >
              My Profile
            </button>
            <button type="button" onClick={handleLogout} className="admin-secondary-button" style={{ padding: "4px 10px", fontSize: "11px", height: "auto" }}>Log out</button>
            <Link
              href="/admin/profile"
              className="admin-top-avatar"
              title={`Signed in as ${adminUser?.name || "Admin"} · View profile`}
              style={{ textDecoration: "none", cursor: "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center" }}
            >
              {adminUser?.name?.[0] || "M"}
            </Link>
          </div>
        </header>
        <main className="admin-content">{children}</main>
        <footer className="admin-footer"><span>StayEase Admin · All times in property local time</span><span>Privacy&nbsp;&nbsp; · &nbsp;&nbsp;Help centre</span></footer>
      </div>
      {searchOpen && (
        <div className="admin-command-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setSearchOpen(false); }}>
          <section className="admin-command-dialog" role="dialog" aria-modal="true" aria-label="Search workspace">
            <div className="admin-command-input">⌕
              <input
                ref={searchInput}
                aria-label="Search workspace"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Search pages, hotels, rooms, and teams"
              />
              <button type="button" onClick={() => setSearchOpen(false)} aria-label="Close search">Esc</button>
            </div>
            {searchLoading && <p className="admin-command-message">Loading workspace records…</p>}
            {searchErrors.length > 0 && (
              <p className="admin-command-error" role="status">
                Some services could not be searched: {searchErrors.join(", ")}.
                <button type="button" onClick={() => { setHasLoadedSearch(false); setSearchErrors([]); setSearchItems([]); }}>Retry</button>
              </p>
            )}
            {!searchLoading && (
              <div className="admin-command-results">
                {matchingSections.length > 0 && (
                  <div>
                    <p className="admin-command-heading">Pages</p>
                    {matchingSections.slice(0, 5).map((item) => (
                      <button key={item.id} type="button" onClick={() => navigateFromSearch(item.id === "dashboard" ? "/admin" : `/admin/${item.id}`)}>
                        <span>{icons[item.id]}</span><strong>{item.label}</strong><small>Workspace page</small>
                      </button>
                    ))}
                  </div>
                )}
                {matchingRecords.length > 0 && (
                  <div>
                    <p className="admin-command-heading">Records</p>
                    {matchingRecords.map((item, index) => (
                      <button key={`${item.href}-${item.label}-${index}`} type="button" onClick={() => navigateFromSearch(item.href)}>
                        <span>⌕</span><strong>{item.label}</strong><small>{item.detail}</small>
                      </button>
                    ))}
                  </div>
                )}
                {matchingSections.length === 0 && matchingRecords.length === 0 && (
                  <p className="admin-command-message">{searchQuery ? "No matching pages or records." : "Type to search workspace pages and records."}</p>
                )}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

