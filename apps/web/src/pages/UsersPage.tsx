import { jobTitle } from "../utils/labels";
import { useState } from "react";
import { UserCsvImport } from "../components/UserCsvImport";
import { Check, Plus, Search, ShieldCheck, Pencil, LockKeyhole, UnlockKeyhole, Mail, Minus } from "lucide-react";
import { useAuth } from "../auth";
import { UserEditor } from "../components/AdminEditors";
import { Avatar, ErrorState, LoadingState, PageHeader, Pagination } from "../components/ui";
import { useApiData } from "../hooks/useApiData";
import { useLocale } from "../i18n";
import type { Role, User } from "../types";
import { api } from "../api";
import { useConfirmation } from "../components/ConfirmationProvider";
import { matchesSearch } from "../utils/search";
import { useToast } from "../components/Toast";
import { AiStudySettings } from "../components/AiStudySettings";
import { StudyExport } from "../components/StudyExport";

const roleLabels: Record<Role, { vi: string; en: string }> = {
  requester: { vi: "Người thuê", en: "Resident" },
  agent: { vi: "Nhân viên", en: "Agent" },
  manager: { vi: "Quản lý", en: "Manager" },
  org_admin: { vi: "Quản lý", en: "Manager" },
  platform_admin: { vi: "Quản lý", en: "Manager" }
};
const FILTER_ROLES = ["requester", "agent", "manager"] as const;
const roleGroup = (role: Role) => (role === "org_admin" || role === "platform_admin" ? "manager" : role);

const permissionsByRole: Record<Role, Array<{ vi: string; en: string; enabled: boolean }>> = {
  requester: [
    { vi: "Xem hồ sơ của bản thân", en: "View own requests", enabled: true },
    { vi: "Gửi yêu cầu và phản hồi", en: "Submit requests and replies", enabled: true },
    { vi: "Xem hồ sơ toàn tổ chức", en: "View organization-wide requests", enabled: false }
  ],
  agent: [
    { vi: "Xem hồ sơ thuộc đơn vị phụ trách", en: "View cases in the assigned team", enabled: true },
    { vi: "Cập nhật hồ sơ thuộc đơn vị phụ trách", en: "Update cases in the assigned team", enabled: true },
    { vi: "Phân công trong đơn vị phụ trách", en: "Assign work within the assigned team", enabled: true }
  ],
  manager: [
    { vi: "Xem và tìm kiếm mọi hồ sơ", en: "View and search all requests", enabled: true },
    { vi: "Phân công và cập nhật ưu tiên", en: "Assign and prioritise", enabled: true },
    { vi: "Quản trị thành viên", en: "Manage members", enabled: true },
    { vi: "Cấu hình danh mục dịch vụ", en: "Configure service catalog", enabled: true },
    { vi: "Xem nhật ký kiểm toán", en: "View audit log", enabled: true }
  ],
  org_admin: [
    { vi: "Quản trị thành viên", en: "Manage members", enabled: true },
    { vi: "Cấu hình danh mục dịch vụ", en: "Configure service catalog", enabled: true },
    { vi: "Xem nhật ký kiểm toán", en: "View audit log", enabled: true }
  ],
  platform_admin: [
    { vi: "Quản trị thành viên trong tổ chức", en: "Manage organization members", enabled: true },
    { vi: "Cấu hình dịch vụ", en: "Configure services", enabled: true },
    { vi: "Xem nhật ký kiểm toán", en: "View audit log", enabled: true }
  ]
};

export function UsersPage() {
  const { locale, text } = useLocale();
  const { user } = useAuth();
  const confirm = useConfirmation();
  const toast = useToast();
  const canManage = user && user.role === "manager" && !user.studyCode;
  const { data, loading, error, reload } = useApiData<{ users: User[] }>("/users?includeInactive=true");
  const [editing, setEditing] = useState<User | "new" | null>(null);
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [roleFilter, setRoleFilter] = useState("");
  const [stateFilter, setStateFilter] = useState("");
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const filteredUsers = data?.users.filter(member => matchesSearch([member.name, member.email, member.team, roleLabels[member.role][locale]].join(" "), query)
    && (!roleFilter || roleGroup(member.role) === roleFilter)
    && (!stateFilter || (stateFilter === "active" ? member.active !== false : member.active === false))) || [];
  const totalPages = Math.ceil(filteredUsers.length / 8);
  const displayPage = Math.min(page, Math.max(1, totalPages));
  const visibleUsers = filteredUsers.slice((displayPage - 1) * 8, displayPage * 8);
  const selected = filteredUsers.find(member => member.id === selectedId) || visibleUsers[0];

  async function memberAction(member: User, action: "status" | "reset") {
    if (!canManage || busy) return;
    const title = action === "reset" ? text("Gửi hướng dẫn đổi mật khẩu?", "Send password reset instructions?") : member.active === false ? text("Mở khóa tài khoản?", "Enable account?") : text("Khóa tài khoản?", "Disable account?");
    if (!await confirm({ title, message: `${member.name} · ${member.email}`, danger: action === "status" && member.active !== false })) return;
    setBusy(true);
    try {
      if (action === "reset") {
        const response = await api<{ message: string }>("/auth/password-reset/request", { method: "POST", body: JSON.stringify({ organizationSlug: user!.organizationSlug, email: member.email }) });
        toast.success(response.message);
      } else {
        await api(`/users/${member.id}`, { method: "PATCH", body: JSON.stringify({ active: member.active === false }) });
        await reload();
        toast.success(text("Đã cập nhật tài khoản.", "Account updated."));
      }
    } catch (error) { toast.error(error instanceof Error ? error.message : text("Không thể cập nhật.", "Unable to update.")); }
    finally { setBusy(false); }
  }

  return (
    <div className="page-stack">
      <PageHeader
        title={text("Tài khoản và phân quyền", "Accounts and access")}
        description={text(
          "Quản lý thành viên, vai trò và phạm vi dữ liệu trong tổ chức.",
          "Manage members, roles, and data access across the organization."
        )}
        actions={
          canManage ? <><UserCsvImport onSaved={() => void reload()} /><button className="button button-primary" onClick={() => setEditing("new")}>
            <Plus size={17} />
            {text("Thêm thành viên", "Add member")}
          </button></> : null
        }
      />

      {canManage ? <StudyExport /> : null}
      {loading ? <LoadingState /> : null}
      {error ? <ErrorState message={error} onRetry={reload} /> : null}
      {!loading && !error && data ? (
        <div className="user-admin-layout">
          <section className="panel user-list-panel">
            <div className="panel-heading">
              <div>
                <span className="eyebrow">{text("Tổ chức", "Organization")}</span>
                <h2>{text("Danh sách thành viên", "Members")}</h2>
              </div>
              <span className="panel-kpi">{data.users.length} {text("người", "people")}</span>
            </div>

            <label className="admin-search">
              <Search size={18} />
              <input
                value={query}
                onChange={(event) => { setQuery(event.target.value); setPage(1); }}
                aria-label={text("Tìm thành viên", "Search members")}
                placeholder={text("Tìm theo tên, email hoặc đơn vị", "Search by name, email, or team")}
              />
            </label>
            <div className="member-filters">
              <select aria-label={text("Lọc vai trò", "Filter role")} value={roleFilter} onChange={event => { setRoleFilter(event.target.value); setPage(1); }}><option value="">{text("Mọi vai trò", "All roles")}</option>{FILTER_ROLES.map(role => <option key={role} value={role}>{roleLabels[role][locale]}</option>)}</select>
              <select aria-label={text("Lọc tài khoản", "Filter accounts")} value={stateFilter} onChange={event => { setStateFilter(event.target.value); setPage(1); }}><option value="">{text("Mọi tài khoản", "All accounts")}</option><option value="active">{text("Hoạt động", "Active")}</option><option value="inactive">{text("Đã khóa", "Disabled")}</option></select>
            </div>

            <div className="user-list-heading" aria-hidden="true">
              <span>{text("Thành viên", "Member")}</span>
              <span>{text("Vai trò", "Role")}</span>
              <span>{text("Đơn vị", "Team")}</span>
              <span>{text("Trạng thái", "Status")}</span>
            </div>
            <div className="user-list">
              {visibleUsers.map((member) => (
                <button
                  key={member.id}
                  type="button"
                  className={selected?.id === member.id ? "selected" : ""}
                  onClick={() => setSelectedId(member.id)}
                >
                  <span className="member-cell">
                    <Avatar name={member.name} color={member.avatarColor} size="medium" />
                    <span>
                      <strong>{member.name}</strong>
                      <small>{member.email}</small>
                      {member.aiSuggestionsHidden ? <small className="ai-hidden-badge">{text("AI ẩn", "AI hidden")}{member.studyCode ? ` · ${member.studyCode}` : ""}</small> : null}
                    </span>
                  </span>
                  <span className={`role-label role-${member.role}`}>
                    <ShieldCheck size={14} />
                    {roleLabels[member.role][locale]}
                  </span>
                  <span>{member.team || text("Chưa có đơn vị", "No team assigned")}</span>
                  <span className={member.active === false ? "inactive-label" : "active-label"}>{member.active === false ? text("Đã khóa", "Disabled") : text("Hoạt động", "Active")}</span>
                </button>
              ))}
            </div>
            {!filteredUsers.length ? <div className="inline-empty">{text("Không tìm thấy thành viên phù hợp.", "No matching members found.")}</div> : null}
            <Pagination page={displayPage} totalPages={totalPages} total={filteredUsers.length} limit={8} onPageChange={setPage} />
          </section>

          {selected ? (
            <aside className="panel user-permission-panel">
              <div className="permission-profile">
                <Avatar name={selected.name} color={selected.avatarColor} size="large" />
                <span>
                  <h2>{selected.name}</h2>
                  <small>{selected.email}</small>
                </span>
              </div>
              {canManage ? <button className="button button-secondary button-small" onClick={() => setEditing(selected)}><Pencil size={16} />{text("Sửa thành viên", "Edit member")}</button> : null}
              {canManage && selected.id !== user?.id ? <div className="member-actions">
                <button type="button" className="button button-secondary" disabled={busy} onClick={() => void memberAction(selected, "status")}>{selected.active === false ? <UnlockKeyhole size={16} /> : <LockKeyhole size={16} />}{selected.active === false ? text("Mở khóa", "Enable account") : text("Khóa tài khoản", "Disable account")}</button>
                <button type="button" className="button button-secondary" disabled={busy || selected.active === false} onClick={() => void memberAction(selected, "reset")}><Mail size={16} />{text("Gửi link đổi mật khẩu", "Send reset link")}</button>
              </div> : null}
              <div className="config-divider" />
              <dl className="permission-meta">
                <div>
                  <dt>{text("Vai trò", "Role")}</dt>
                  <dd>{roleLabels[selected.role][locale]}</dd>
                </div>
                <div>
                  <dt>{text("Phạm vi dữ liệu", "Data scope")}</dt>
                  <dd>{selected.role === "requester"
                    ? text("Hồ sơ cá nhân", "Own requests")
                    : selected.role === "agent"
                      ? text("Đơn vị phụ trách", "Assigned team")
                      : text("Trong tổ chức", "Organization-wide")}</dd>
                </div>
                <div>
                  <dt>{text("Chức danh", "Job title")}</dt>
                  <dd>{jobTitle(selected.title || "", locale) || text("Chưa cập nhật", "Not provided")}</dd>
                </div>
              </dl>
              {selected.role !== "requester" && selected.id !== user?.id && (canManage || user?.role === "manager") ? <>
                <div className="config-divider" />
                {canManage ? <AiStudySettings member={selected} canChange onSaved={() => void reload()} /> : null}
              </> : null}
              <div className="config-divider" />
              <section className="permission-section">
                <h3>{text("Quyền hiệu lực", "Effective permissions")}</h3>
                {permissionsByRole[selected.role].map((permission) => (
                  <div key={permission.en} className={permission.enabled ? "enabled" : ""}>
                    {permission.enabled ? <Check size={16} aria-hidden="true" /> : <Minus size={16} aria-hidden="true" />}
                    <span>{permission[locale]}</span>
                  </div>
                ))}
              </section>
              <div className="permission-note">
                <Check size={18} />
                <span>{text("Dữ liệu được cách ly theo tổ chức.", "Data is isolated by organization.")}</span>
              </div>
            </aside>
          ) : null}
        </div>
      ) : null}
      {editing ? <UserEditor member={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void reload(); }} /> : null}
    </div>
  );
}
