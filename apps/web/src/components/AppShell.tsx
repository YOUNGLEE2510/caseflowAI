import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent } from "react";
import {
  Bell,
  Activity,
  BookOpen,
  CheckCheck,
  FilePlus2,
  Inbox,
  LayoutDashboard,
  LogOut,
  Menu,
  Search,
  Siren,
  Users,
  Warehouse,
  ClipboardList,
  UserCog,
  Building2,
  Lock,
  X
} from "lucide-react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { CommandPalette } from "./CommandPalette";
import { PushToggle } from "./PushToggle";
import { syncPush } from "../push";
import { api } from "../api";
import { useAuth } from "../auth";
import { useLocale } from "../i18n";
import type { NotificationRecord, Role } from "../types";
import { LocaleSwitcher } from "./LocaleSwitcher";
import { ThemeSwitcher } from "./ThemeSwitcher";
import { DensitySwitcher } from "./DensitySwitcher";
import { LogoMark } from "./BrandLogo";
import { formatRelative } from "./ui";
import { useConfirmation } from "./ConfirmationProvider";
import { AccountMenu } from "./AccountMenu";
import "./SidebarMotion.css";

interface NavItem {
  to: string;
  label: { vi: string; en: string };
  icon: typeof LayoutDashboard;
  badge?: string;
  roles?: Role[];
}

const workspaceItems: NavItem[] = [
  { to: "/overview", label: { vi: "Tổng quan", en: "Overview" }, icon: LayoutDashboard },
  { to: "/cases/new", label: { vi: "Tạo yêu cầu", en: "New request" }, icon: FilePlus2 },
  { to: "/cases", label: { vi: "Hồ sơ", en: "Cases" }, icon: Inbox },
  {
    to: "/incidents",
    label: { vi: "Sự cố", en: "Incidents" },
    icon: Siren,
    roles: ["agent", "manager", "org_admin", "platform_admin"]
  },
  { to: "/knowledge", label: { vi: "Kho tri thức", en: "Knowledge" }, icon: BookOpen }
];

const adminItems: NavItem[] = [
  { to: "/units", label: { vi: "Căn hộ", en: "Units" }, icon: Building2, roles: ["agent", "manager", "org_admin", "platform_admin"] },
  { to: "/rental", label: { vi: "Cơ sở và thiết bị", en: "Properties and assets" }, icon: Warehouse, roles: ["agent", "manager", "org_admin", "platform_admin"] },
  { to: "/personnel", label: { vi: "Nhân sự", en: "Personnel" }, icon: Users, roles: ["agent", "manager", "org_admin", "platform_admin"] },
  { to: "/system", label: { vi: "Vận hành", en: "System" }, icon: Activity, roles: ["manager", "org_admin", "platform_admin"] },
  {
    to: "/services",
    label: { vi: "Dịch vụ", en: "Services" },
    icon: ClipboardList,
    roles: ["manager", "org_admin", "platform_admin"]
  },
  {
    to: "/users",
    label: { vi: "Tài khoản", en: "Accounts" },
    icon: UserCog,
    roles: ["manager", "org_admin", "platform_admin"]
  }
];

const mobileItems = [
  { to: "/overview", label: { vi: "Trang chủ", en: "Home" }, icon: LayoutDashboard, end: true },
  { to: "/cases/new", label: { vi: "Tạo mới", en: "New" }, icon: FilePlus2, end: true },
  { to: "/cases", label: { vi: "Hồ sơ", en: "Cases" }, icon: Inbox, end: true },
  { to: "/knowledge", label: { vi: "Tra cứu", en: "Search" }, icon: Search, end: true }
];

const routeMeta = [
  { prefix: "/system", title: { vi: "Vận hành hệ thống", en: "System operations" }, subtitle: { vi: "Hạ tầng và nhật ký thay đổi", en: "Infrastructure and audit log" } },
  { prefix: "/cases/new", title: { vi: "Tạo yêu cầu", en: "New request" }, subtitle: { vi: "Tiếp nhận có AI hỗ trợ", en: "AI-assisted intake" } },
  { prefix: "/cases/", title: { vi: "Chi tiết hồ sơ", en: "Case detail" }, subtitle: { vi: "Theo dõi xử lý và lịch sử hoạt động", en: "Progress, conversations and audit trail" } },
  { prefix: "/cases", title: { vi: "Hồ sơ dịch vụ", en: "Service cases" }, subtitle: { vi: "Hàng đợi công việc của tổ chức", en: "Your organization’s shared queue" } },
  { prefix: "/incidents", title: { vi: "Trung tâm sự cố", en: "Incident center" }, subtitle: { vi: "Theo dõi sự cố đã ghi nhận", en: "Recorded incidents" } },
  { prefix: "/knowledge", title: { vi: "Kho tri thức", en: "Knowledge base" }, subtitle: { vi: "Tìm kiếm có căn cứ và kiểm soát nguồn", en: "Grounded answers from approved sources" } },
  { prefix: "/services", title: { vi: "Quản trị dịch vụ", en: "Service management" }, subtitle: { vi: "Cấu hình danh mục và quy tắc định tuyến", en: "Catalog, routing and SLA rules" } },
  { prefix: "/units", title: { vi: "Căn hộ", en: "Units" }, subtitle: { vi: "Tình trạng cho thuê, dọn dẹp và sửa chữa từng căn", en: "Letting, cleaning and repair status of each unit" } },
  { prefix: "/rental", title: { vi: "Cơ sở và thiết bị", en: "Properties and assets" }, subtitle: { vi: "Tòa nhà, căn hộ, thiết bị và phiếu sửa chữa", en: "Properties, units, assets and repair tasks" } },
  { prefix: "/personnel", title: { vi: "Nhân sự", en: "Personnel" }, subtitle: { vi: "Hồ sơ, lịch làm việc và nghỉ phép", en: "Staff, schedules and leave" } },
  { prefix: "/users", title: { vi: "Tài khoản và phân quyền", en: "Accounts and access" }, subtitle: { vi: "Quản lý quyền truy cập theo vai trò", en: "Role-based access management" } },
  { prefix: "/overview", title: { vi: "Tổng quan vận hành", en: "Operations overview" }, subtitle: { vi: "Tình trạng dịch vụ theo thời gian thực", en: "Live service health" } }
];

function canAccess(item: NavItem, role?: Role, personnelManager = false) {
  // System operations: admins and the operations head only, not every team lead.
  if (item.to === "/system" && role === "manager" && !personnelManager) return false;
  return !item.roles || (role ? item.roles.includes(role) : false);
}

export function AppShell() {
  const { user, logout } = useAuth();
  const { text } = useLocale();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [mobileViewport, setMobileViewport] = useState(() => window.matchMedia("(max-width: 900px)").matches);
  const sidebarRef = useRef<HTMLElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const query = window.matchMedia("(max-width: 900px)");
    const update = () => { setMobileViewport(query.matches); if (!query.matches) setMobileOpen(false); };
    query.addEventListener("change", update);
    update();
    return () => query.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    if (!mobileOpen || !mobileViewport) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const controls = () => [...(sidebarRef.current?.querySelectorAll<HTMLElement>('a[href], button:not([disabled])') || [])].filter(item => item.getClientRects().length && getComputedStyle(item).display !== "none");
    controls()[0]?.focus();
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); setMobileOpen(false); }
      if (event.key !== "Tab") return;
      const items = controls();
      const first = items[0], last = items.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    document.addEventListener("keydown", handleKey);
    return () => { document.body.style.overflow = previousOverflow; document.removeEventListener("keydown", handleKey); menuButtonRef.current?.focus(); };
  }, [mobileOpen, mobileViewport]);
  useEffect(() => setMobileOpen(false), [location.pathname]);
  const confirm = useConfirmation();
  const [collapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem("caseflow.sidebar.collapsed") === "true"; }
    catch { return false; }
  });
  const [globalSearch, setGlobalSearch] = useState("");
  const [paletteOpen, setPaletteOpen] = useState(false);
  useEffect(() => {
    // Ctrl/⌘ K opens the launcher from anywhere in the workspace.
    function handleShortcut(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen(value => !value);
      }
    }
    document.addEventListener("keydown", handleShortcut);
    return () => document.removeEventListener("keydown", handleShortcut);
  }, []);
  const [notificationOpen, setNotificationOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notificationLoading, setNotificationLoading] = useState(false);
  const [notificationError, setNotificationError] = useState("");
  const notificationRef = useRef<HTMLDivElement>(null);
  const meta = routeMeta.find((item) => location.pathname.startsWith(item.prefix)) || routeMeta.at(-1)!;
  const allowedWorkspaceItems = workspaceItems.filter((item) => canAccess(item, user?.role, Boolean(user?.personnelManager)));
  const allowedAdminItems = adminItems.filter((item) => canAccess(item, user?.role, Boolean(user?.personnelManager)));
  const organizationName = user?.organizationName || text("Tổ chức của bạn", "Your organization");
  // Until a required security step is done every page except Profile is locked; say so instead of bouncing silently.
  const securityLocked = Boolean(user?.securityRequired);
  const lockedNavClick = (event: ReactMouseEvent, to: string) => {
    if (!securityLocked || to === "/profile") return;
    event.preventDefault();
    navigate("/profile#account-security");
    document.getElementById("account-security")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  function toggleSidebar() {
    setCollapsed(current => {
      try { localStorage.setItem("caseflow.sidebar.collapsed", String(!current)); } catch { /* The toggle still works when browser storage is unavailable. */ }
      return !current;
    });
  }

  const navRef = useRef<HTMLElement>(null);
  const pillRef = useRef<HTMLSpanElement>(null);
  const pillPlaced = useRef(false);
  const placePill = useCallback((animate = true) => {
    const pill = pillRef.current;
    const item = navRef.current?.querySelector<HTMLElement>(".nav-item.active");
    if (!pill) return;
    if (!item) { pill.classList.remove("is-on"); pillPlaced.current = false; return; }
    const jump = !pillPlaced.current || !animate;
    if (jump) pill.style.transition = "none";
    pill.style.setProperty("--py", `${item.offsetTop}px`);
    pill.style.height = `${item.offsetHeight}px`;
    pill.classList.add("is-on");
    if (jump) { void pill.offsetWidth; pill.style.transition = ""; pillPlaced.current = true; }
  }, []);
  useLayoutEffect(() => { placePill(); });
  // Menu items change height with the window (compact rules for short screens) and when fonts load,
  // so the highlight follows the active item's size and position instead of keeping the first measurement.
  useEffect(() => {
    const nav = navRef.current;
    if (!nav || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => placePill(false));
    observer.observe(nav);
    nav.querySelectorAll(".nav-item, .nav-section-label").forEach(node => observer.observe(node));
    void document.fonts?.ready.then(() => placePill(false));
    return () => observer.disconnect();
  }, [placePill, allowedWorkspaceItems.length, allowedAdminItems.length]);
  function moveInNav(event: ReactKeyboardEvent<HTMLElement>) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const items = Array.from(navRef.current?.querySelectorAll<HTMLElement>(".nav-item") || []);
    const index = items.indexOf(document.activeElement as HTMLElement);
    if (index < 0) return;
    const next = items[index + (event.key === "ArrowDown" ? 1 : -1)];
    if (next) { event.preventDefault(); next.focus(); }
  }

  const loadNotifications = useCallback(async () => {
    setNotificationLoading(true);
    setNotificationError("");
    try {
      const response = await api<{
        notifications: NotificationRecord[];
        unreadCount: number;
      }>("/notifications?limit=8");
      setNotifications(response.notifications);
      setUnreadCount(response.unreadCount);
    } catch (requestError) {
      setNotificationError(
        requestError instanceof Error
          ? requestError.message
          : text("Không thể tải thông báo.", "Unable to load notifications.")
      );
    } finally {
      setNotificationLoading(false);
    }
  }, [text]);

  useEffect(() => {
    // While the account must finish security setup, the API refuses everything else (403).
    if (securityLocked) return;
    void loadNotifications();
    const refresh = () => { if (document.visibilityState === "visible") void loadNotifications(); };
    const interval = window.setInterval(refresh, 45000);
    document.addEventListener("visibilitychange", refresh);
    return () => { window.clearInterval(interval); document.removeEventListener("visibilitychange", refresh); };
  }, [loadNotifications, user?.id, securityLocked]);

  useEffect(() => {
    if (securityLocked || !user?.id || user.role === "requester") return;
    // A failed refresh only means no alerts until the switch in the popover is used again.
    void syncPush(user.id).catch(() => undefined);
  }, [user?.id, user?.role, securityLocked]);

  useEffect(() => {
    function closeOnOutsideClick(event: MouseEvent) {
      if (notificationRef.current && !notificationRef.current.contains(event.target as Node)) {
        setNotificationOpen(false);
      }
    }
    document.addEventListener("mousedown", closeOnOutsideClick);
    return () => document.removeEventListener("mousedown", closeOnOutsideClick);
  }, []);

  useEffect(() => { setNotificationOpen(false); }, [location.pathname]);

  function submitGlobalSearch(event: FormEvent) {
    event.preventDefault();
    const query = globalSearch.trim();
    navigate(query ? `/cases?search=${encodeURIComponent(query)}` : "/cases");
  }

  async function openNotification(notification: NotificationRecord) {
    setNotificationError("");
    try {
      if (!notification.read) {
        await api(`/notifications/${notification._id}/read`, { method: "PATCH" });
        setNotifications((current) =>
          current.map((item) => item._id === notification._id ? { ...item, read: true } : item)
        );
        setUnreadCount((current) => Math.max(0, current - 1));
      }
      setNotificationOpen(false);
      if (notification.actionUrl) navigate(notification.actionUrl);
    } catch (requestError) {
      setNotificationError(
        requestError instanceof Error
          ? requestError.message
          : text("Không thể cập nhật thông báo.", "Unable to update the notification.")
      );
    }
  }

  async function markAllNotificationsRead() {
    setNotificationError("");
    try {
      await api("/notifications/read-all", { method: "POST" });
      setNotifications((current) => current.map((item) => ({ ...item, read: true })));
      setUnreadCount(0);
    } catch (requestError) {
      setNotificationError(
        requestError instanceof Error
          ? requestError.message
          : text("Không thể cập nhật thông báo.", "Unable to update notifications.")
      );
    }
  }

  return (
    <div className={`app-frame service-workspace u417 ${collapsed ? "sidebar-collapsed" : ""} ${user?.role === "requester" ? "resident-workspace" : "staff-workspace"}`}>
      <aside ref={sidebarRef} className={`sidebar ${mobileOpen ? "sidebar-open" : ""}`} id="workspace-sidebar" inert={mobileViewport && !mobileOpen} role={mobileViewport && mobileOpen ? "dialog" : undefined} aria-modal={mobileViewport && mobileOpen ? true : undefined} aria-label={text("Menu chính", "Main menu")}>
        <div className="brand">
          <Link to="/overview" className="brand-link" onClick={() => setMobileOpen(false)}>
            <span className="brand-mark brand-mark-logo">
              <LogoMark size={38} />
            </span>
            <span className="brand-copy">
              <strong>CaseFlow</strong>
              <small>{text("Vận hành căn hộ", "Apartment operations")}</small>
            </span>
          </Link>
          <button
            className="icon-button sidebar-close"
            onClick={() => setMobileOpen(false)}
            title={text("Đóng menu", "Close menu")}
            aria-label={text("Đóng menu", "Close menu")}
          >
            <X size={19} />
          </button>
        </div>

        <nav className="main-nav" ref={navRef} onKeyDown={moveInNav} aria-label={text("Điều hướng chính", "Main navigation")}>
          <span className="u417-pl" ref={pillRef} aria-hidden="true" />
          <span className="nav-section-label">{text("Công việc", "Workspace")}</span>
          {allowedWorkspaceItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                title={text(item.label.vi, item.label.en)}
                aria-label={text(item.label.vi, item.label.en)}
                end={item.to === "/overview" || item.to === "/cases"}
                onClick={event => { setMobileOpen(false); lockedNavClick(event, item.to); }}
                aria-disabled={securityLocked || undefined}
                className={({ isActive }) => `nav-item ${isActive ? "active" : ""} ${securityLocked ? "nav-locked" : ""}`}
              >
                <Icon size={18} />
                <span>{text(item.label.vi, item.label.en)}</span>
                {securityLocked ? <Lock size={14} className="nav-lock" aria-hidden="true" /> : item.badge ? <small className="nav-badge">{item.badge}</small> : null}
              </NavLink>
            );
          })}

          {allowedAdminItems.length ? <span className="nav-section-label nav-admin-label">{text("Quản trị", "Administration")}</span> : null}
          {allowedAdminItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                title={text(item.label.vi, item.label.en)}
                aria-label={text(item.label.vi, item.label.en)}
                onClick={event => { setMobileOpen(false); lockedNavClick(event, item.to); }}
                aria-disabled={securityLocked || undefined}
                className={({ isActive }) => `nav-item ${isActive ? "active" : ""} ${securityLocked ? "nav-locked" : ""}`}
              >
                <Icon size={18} />
                <span>{text(item.label.vi, item.label.en)}</span>
                {securityLocked ? <Lock size={14} className="nav-lock" aria-hidden="true" /> : null}
              </NavLink>
            );
          })}
        </nav>

        <button
          className="u417-tg"
          type="button"
          onClick={toggleSidebar}
          aria-controls="workspace-sidebar"
          aria-expanded={!collapsed}
          aria-label={collapsed ? text("Mở rộng sidebar", "Expand sidebar") : text("Thu gọn sidebar", "Collapse sidebar")}
          title={collapsed ? text("Mở rộng sidebar", "Expand sidebar") : text("Thu gọn sidebar", "Collapse sidebar")}
        >
          <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M7.5 2.5 4 6l3.5 3.5" /></svg>
        </button>

        <div className="sidebar-footer">
          {/* On phones the language and theme switches live here to keep the top bar uncluttered. */}
          <div className="sidebar-preferences"><LocaleSwitcher compact /><ThemeSwitcher /><DensitySwitcher /></div>
          <button className="nav-item logout-button" title={text("Đăng xuất", "Sign out")} aria-label={text("Đăng xuất", "Sign out")} onClick={async () => {
            if (await confirm({ title: text("Đăng xuất?", "Sign out?"), message: text("Bạn sẽ kết thúc phiên làm việc hiện tại.", "Your current session will end.") })) await logout();
          }}>
            <LogOut size={18} />
            <span>{text("Đăng xuất", "Sign out")}</span>
          </button>
        </div>
      </aside>

      {mobileOpen ? (
        <button className="sidebar-scrim" onClick={() => setMobileOpen(false)} aria-label={text("Đóng menu", "Close menu")} />
      ) : null}

      <div className="app-main" inert={mobileViewport && mobileOpen}>
        <header className="topbar">
          <button ref={menuButtonRef} className="mobile-brand" onClick={() => setMobileOpen(true)} aria-expanded={mobileOpen} aria-controls="workspace-sidebar" aria-label={text("Mở menu", "Open menu")}>
            <span className="brand-mark">
              <Menu size={20} />
            </span>
            <span>
              <strong>CaseFlow</strong>
              <small title={organizationName}>{organizationName}</small>
            </span>
          </button>

          <div className="topbar-title">
            <button
              className="icon-button mobile-menu"
              onClick={() => setMobileOpen(true)}
              title={text("Mở menu", "Open menu")}
              aria-label={text("Mở menu", "Open menu")}
            >
              <Menu size={20} />
            </button>
            <div>
              <strong title={text(meta.title.vi, meta.title.en)}>{organizationName}</strong>
            </div>
          </div>

          <form className="global-search" onSubmit={submitGlobalSearch} role="search">
            <Search size={18} />
            <input
              value={globalSearch}
              onChange={(event) => setGlobalSearch(event.target.value)}
              placeholder={text("Tìm hồ sơ...", "Search cases...")}
              aria-label={text("Tìm hồ sơ", "Search cases")}
            />
            <button type="button" className="global-search-shortcut" onClick={() => setPaletteOpen(true)} title={text("Đi nhanh tới trang hoặc hồ sơ", "Jump to a page or case")} aria-label={text("Ctrl K — Mở bảng đi nhanh", "Ctrl K — Open quick jump")}>
              <kbd>Ctrl</kbd> <kbd>K</kbd>
            </button>
          </form>

          <div className="topbar-actions">
            <span className="topbar-preferences"><LocaleSwitcher compact /><ThemeSwitcher /><DensitySwitcher /></span>
            <div className="notification-center" ref={notificationRef}>
              <button
                className="icon-button notification-button"
                type="button"
                title={text("Thông báo", "Notifications")}
                aria-label={text("Thông báo", "Notifications")}
                aria-expanded={notificationOpen}
                onClick={() => {
                  const nextOpen = !notificationOpen;
                  setNotificationOpen(nextOpen);
                  if (nextOpen) void loadNotifications();
                }}
              >
                <Bell size={19} />
                {unreadCount ? <span className="notification-count">{Math.min(unreadCount, 99)}</span> : null}
              </button>
              {notificationOpen ? (
                <section className="notification-popover" aria-label={text("Danh sách thông báo", "Notification list")}>
                  <header>
                    <div>
                      <strong>{text("Thông báo", "Notifications")}</strong>
                      <span>{text(`${unreadCount} chưa đọc`, `${unreadCount} unread`)}</span>
                    </div>
                    <button
                      type="button"
                      className="icon-button"
                      onClick={() => void markAllNotificationsRead()}
                      disabled={!unreadCount}
                      title={text("Đánh dấu tất cả đã đọc", "Mark all as read")}
                      aria-label={text("Đánh dấu tất cả đã đọc", "Mark all as read")}
                    >
                      <CheckCheck size={17} />
                    </button>
                  </header>
                  <div className="notification-list">
                    {notificationLoading && !notifications.length ? (
                      <div className="notification-empty"><span className="spinner" /> {text("Đang tải", "Loading")}</div>
                    ) : null}
                    {notificationError ? <div className="notification-empty">{notificationError}</div> : null}
                    {!notificationLoading && !notificationError && !notifications.length ? (
                      <div className="notification-empty">{text("Bạn chưa có thông báo.", "You have no notifications.")}</div>
                    ) : null}
                    {notifications.map((notification) => (
                      <button
                        type="button"
                        className={`notification-item ${notification.read ? "" : "unread"}`}
                        key={notification._id}
                        onClick={() => void openNotification(notification)}
                      >
                        <span className="notification-item-marker" />
                        <span>
                          <strong>{notification.title}</strong>
                          <small>{notification.message}</small>
                          <time>{formatRelative(notification.createdAt)}</time>
                        </span>
                      </button>
                    ))}
                  </div>
                  {user && user.role !== "requester" && !securityLocked ? <PushToggle userId={user.id} /> : null}
                </section>
              ) : null}
            </div>
            <AccountMenu user={user} onSignOut={async () => {
              if (await confirm({ title: text("Đăng xuất?", "Sign out?"), message: text("Bạn sẽ kết thúc phiên làm việc hiện tại.", "Your current session will end.") })) await logout();
            }} />
          </div>
        </header>

        {paletteOpen && !securityLocked ? <CommandPalette
          destinations={[...workspaceItems, ...adminItems].filter(item => canAccess(item, user?.role, Boolean(user?.personnelManager))).map(item => ({ to: item.to, label: text(item.label.vi, item.label.en), icon: item.icon }))}
          onClose={() => setPaletteOpen(false)}
        /> : null}
        <main className="content">
          {securityLocked ? <div className="security-lock-banner" role="status">
            <Lock size={18} aria-hidden="true" />
            <p><strong>{user?.mustChangePassword ? text("Cần đổi mật khẩu được cấp trước khi dùng hệ thống.", "Change your temporary password before using the system.") : text("Tài khoản quản trị cần bật xác thực hai bước trước khi dùng hệ thống.", "Administrator accounts must turn on two-factor authentication first.")}</strong>
              {" "}{text("Các mục khác tạm khoá cho tới khi hoàn tất bước này.", "Other sections stay locked until this step is done.")}</p>
            {location.pathname !== "/profile" ? <Link className="button button-primary button-small" to="/profile#account-security">{text("Làm ngay", "Do it now")}</Link> : null}
          </div> : null}
          <Outlet />
        </main>

        <nav className="mobile-bottom-nav" aria-label={text("Điều hướng di động", "Mobile navigation")}>
          {mobileItems.map((item) => {
            const Icon = item.icon;
            const isCaseDetail =
              location.pathname.startsWith("/cases/") && location.pathname !== "/cases/new";
            const isActive =
              item.to === "/cases"
                ? location.pathname === "/cases" || isCaseDetail
                : location.pathname === item.to;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={event => lockedNavClick(event, item.to)}
                aria-disabled={securityLocked || undefined}
                className={`${isActive ? "active" : ""} ${securityLocked && item.to !== "/profile" ? "nav-locked" : ""}`}
              >
                <Icon size={20} />
                <span>{text(item.label.vi, item.label.en)}</span>
              </NavLink>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
