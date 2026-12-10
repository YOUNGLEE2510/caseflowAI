import {
  ArrowRight,
  CheckCircle2,
  Clock3,
  Inbox,
  Plus,
  Search,
  Siren,
  Sparkles,
  TriangleAlert
} from "lucide-react";
import { Link } from "react-router-dom";
import { useAuth } from "../auth";
import { lazy, Suspense } from "react";
import {
  EmptyState,
  ErrorState,
  LoadingState,
  SkeletonList,
  PriorityBadge,
  StatusBadge
} from "../components/ui";
import { useApiData } from "../hooks/useApiData";
import { useLocale } from "../i18n";
import type { CaseRecord, DashboardData } from "../types";
import { OperationsProgress } from "../components/OperationsProgress";
import { RecommendationPanel } from "../components/RecommendationPanel";
import { AiHiddenNotice } from "../components/AiHiddenNotice";
import { UnitWorkSummary } from "../components/UnitWorkSummary";
import { dueInfo } from "../utils/due";

const DashboardCharts = lazy(async () => ({ default: (await import("../components/DashboardCharts")).DashboardCharts }));

function uniqueCases(primary: CaseRecord[], secondary: CaseRecord[]) {
  const records = new Map<string, CaseRecord>();
  for (const item of [...primary, ...secondary]) {
    if (!["resolved", "closed"].includes(item.status)) records.set(item._id, item);
  }
  return [...records.values()].slice(0, 7);
}

function metricTrend(value: number | null, lowerIsBetter: boolean) {
  if (value === null || value === 0) return "flat";
  return (lowerIsBetter ? value < 0 : value > 0) ? "up" : "down";
}

/** Page frame shown while /dashboard loads: real heading and actions, placeholders only where data goes. */
function OverviewSkeleton({ requester }: { requester: boolean }) {
  const { locale, text } = useLocale();
  if (requester) {
    return (
      <div className="page-stack requester-home" aria-busy="true">
        <Link to="/cases/new" className="button button-primary requester-create">
          <Plus size={18} />
          {text("Báo sự cố mới", "Report an issue")}
        </Link>
        <SkeletonList rows={3} label={text("Đang tải hồ sơ của bạn", "Loading your cases")} />
      </div>
    );
  }
  return (
    <div className="page-stack operations-overview" aria-busy="true">
      <header className="overview-hero">
        <div className="overview-hero-copy">
          <p className="overview-date">{new Intl.DateTimeFormat(locale === "vi" ? "vi-VN" : "en-GB", { dateStyle: "full" }).format(new Date())}</p>
          <h1>{text("Tổng quan", "Overview")}</h1>
        </div>
        <Link to="/cases/new" className="button button-primary">
          <Plus size={17} />
          {text("Tạo yêu cầu", "New request")}
        </Link>
      </header>
      <section className="metric-grid" aria-hidden="true">
        {[0, 1, 2, 3].map(index => <article className="metric-card" key={index}>
          <span className="skeleton-line skeleton-short" />
          <span className="skeleton-line skeleton-short" style={{ height: 28 }} />
          <span className="skeleton-line skeleton-long" />
        </article>)}
      </section>
      <SkeletonList rows={5} label={text("Đang tổng hợp tình trạng vận hành", "Preparing your overview")} />
    </div>
  );
}

export function OverviewPage() {
  const { user } = useAuth();
  const { locale, text } = useLocale();
  const { data, loading, error, reload } = useApiData<DashboardData>("/dashboard");

  if (loading) return <OverviewSkeleton requester={user?.role === "requester"} />;
  if (error || !data) return <ErrorState message={error || text("Không có dữ liệu.", "No data available.")} onRetry={reload} />;

  if (user?.role === "requester") {
    const recentCases = data.recentCases.slice(0, 6);
    // A resolved request is also waiting for the resident: they confirm or reopen it.
    const count = (name: string) => data.statusDistribution.find((item) => item.name === name)?.value || 0;
    const waitingCount = count("waiting") + count("resolved");
    const displayName = user.name.split(" ").at(-1);

    return (
      <div className="page-stack requester-home">
        <section className="requester-welcome">
          <h1>{text(`Chào ${displayName},`, `Hi ${displayName},`)}</h1>
          <p>{text("Bạn cần hỗ trợ sự cố gì tại căn hộ hôm nay?", "What apartment issue can we help you with today?")}</p>
        </section>

        <Link to="/cases/new" className="button button-primary requester-create">
          <Plus size={18} />
          {text("Báo sự cố mới", "Report an issue")}
        </Link>

        <Link to="/knowledge" className="requester-ai-card">
          <Sparkles size={20} />
          <span>
            <strong>{text("Tra cứu hướng dẫn xử lý trước khi gửi", "Check troubleshooting guides first")}</strong>
            <small>{text("Tìm quy trình xử lý đã được đơn vị vận hành phê duyệt.", "Search procedures approved by your property operator.")}</small>
          </span>
          <ArrowRight size={18} />
        </Link>

        <section className="requester-section">
          <header>
            <h2>{text("Hồ sơ của bạn", "Your cases")}</h2>
            <Link to="/cases" className="text-link">{text("Xem tất cả", "View all")}</Link>
          </header>
          <div className="requester-summary-grid">
            <article className="summary-tile-clickable">
              <Link to="/cases" className="summary-tile-link">
                <strong>{data.metrics.open}</strong>
                <span>{text("Yêu cầu chưa hoàn tất", "Open requests")}</span>
              </Link>
            </article>
            <Link to="/cases?status=awaiting_requester" className="requester-summary-warning">
              <strong>{waitingCount}</strong>
              <span>{text("Chờ bạn phản hồi", "Waiting for you")}</span>
            </Link>
          </div>
        </section>

        <section className="requester-section">
          <header>
            <h2>{text("Cập nhật gần đây", "Recent updates")}</h2>
          </header>
          {recentCases.length > 0 ? (
            <div className="requester-case-list">
              {recentCases.map((item) => (
                <Link to={`/cases/${item._id}`} key={item._id}>
                  <span className="case-code">{item.code}</span>
                  <strong>{item.title}</strong>
                  <StatusBadge status={item.status} />
                </Link>
              ))}
            </div>
          ) : (
            <EmptyState
              title={text("Chưa có hồ sơ nào", "No cases yet")}
              detail={text("Hồ sơ bạn gửi sẽ hiển thị tại đây", "Cases you submit will appear here")}
            />
          )}
        </section>
      </div>
    );
  }

  const metrics = [
    {
      label: text("Hồ sơ đang mở", "Open cases"),
      value: data.metrics.open,
      delta: data.metrics.openTrend,
      detail: text("tại thời điểm truy vấn", "at time of query"),
      icon: Inbox,
      trend: metricTrend(data.metrics.openTrend, true),
      to: "/cases?status=open"
    },
    {
      label: text("Nguy cơ trễ SLA", "At risk of SLA breach"),
      value: data.metrics.atRisk,
      delta: data.metrics.atRiskTrend,
      detail: text("theo dự báo gần nhất", "latest available prediction"),
      icon: TriangleAlert,
      trend: metricTrend(data.metrics.atRiskTrend, true),
      to: "/cases?queue=at_risk",
      tone: data.metrics.atRisk > 0 ? "warning" : undefined
    },
    {
      label: text("Đã giải quyết", "Resolved"),
      value: data.metrics.resolved,
      delta: data.metrics.resolvedTrend,
      detail: text("trong 30 ngày", "in the last 30 days"),
      icon: CheckCircle2,
      trend: metricTrend(data.metrics.resolvedTrend, false),
      to: "/cases?status=resolved"
    },
    {
      label: text("Sự cố đang mở", "Active incidents"),
      value: data.metrics.activeIncidents,
      delta: data.metrics.activeIncidentsTrend,
      detail: text("tại thời điểm truy vấn", "at time of query"),
      icon: Siren,
      trend: metricTrend(data.metrics.activeIncidentsTrend, true),
      to: "/incidents"
    }
  ];
  const priorityCases = uniqueCases(data.highRiskCases, data.recentCases);
  const statusCount = (status: string) => data.statusDistribution.find(item => item.name === status)?.value || 0;
  const canSeeAnalytics = Boolean(user && ["manager", "org_admin", "platform_admin"].includes(user.role));
  // Housekeeping works from the unit board, not the request queue: show it first for them, and
  // for any staff member whose request queue is empty.
  const housekeeping = /buồng phòng|housekeeping/i.test(user?.team || "");
  const showUnitWork = Boolean(user && (housekeeping || data.metrics.open === 0));
  const hour = new Date().getHours();
  const greeting = hour < 11 ? text("Chào buổi sáng", "Good morning") : hour < 14 ? text("Chào buổi trưa", "Good afternoon")
    : hour < 18 ? text("Chào buổi chiều", "Good afternoon") : text("Chào buổi tối", "Good evening");
  const givenName = user?.name.trim().split(/\s+/).at(-1) || "";
  const briefing = [
    { count: data.metrics.atRisk, to: "/cases?queue=at_risk", label: text("có nguy cơ trễ hạn", "at risk of missing the deadline") },
    { count: statusCount("new"), to: "/cases?status=new", label: text("chờ tiếp nhận", "awaiting triage") },
    { count: statusCount("waiting"), to: "/cases?status=waiting", label: text("chờ phản hồi", "waiting for a reply") },
  ].filter(item => item.count > 0);

  return (
    <div className="page-stack operations-overview">
      <header className="overview-hero">
        <div className="overview-hero-copy">
          <p className="overview-date">{new Intl.DateTimeFormat(locale === "vi" ? "vi-VN" : "en-GB", { dateStyle: "full" }).format(new Date())}</p>
          <h1>{text("Tổng quan", "Overview")}</h1>
          <p className="overview-brief">
            {greeting}{givenName ? `, ${givenName}` : ""}.{" "}
            {briefing.length ? <>
              {text("Hôm nay có", "Today there are")}{" "}
              {briefing.map((item, index) => <span key={item.to}>
                {index > 0 ? (index === briefing.length - 1 ? text(" và ", " and ") : ", ") : ""}
                <Link to={item.to}><b>{item.count}</b> {text("hồ sơ", item.count === 1 ? "case" : "cases")} {item.label}</Link>
              </span>)}.
            </> : text("Không có hồ sơ nào cần xử lý gấp.", "Nothing needs urgent attention.")}
          </p>
        </div>
        <Link to="/cases/new" className="button button-primary">
          <Plus size={17} />
          {text("Tạo yêu cầu", "New request")}
        </Link>
      </header>

      {showUnitWork && housekeeping ? <UnitWorkSummary /> : null}
      <section className="metric-grid" aria-label={text("Chỉ số tổng quan", "Overview metrics")}>
        {metrics.map((metric) => {
          const Icon = metric.icon;
          return (
            <article className={`metric-card${"to" in metric && metric.to && metric.value ? " metric-card-link" : ""}${"tone" in metric && metric.tone ? ` metric-card-${metric.tone}` : ""}`} key={metric.label}>
              <div className="metric-card-heading">
                <span className="metric-icon"><Icon size={16} /></span>
                <span>{metric.label}</span>
              </div>
              {"to" in metric && metric.to && metric.value ? <Link to={metric.to} className="metric-card-anchor"><strong>{metric.value}</strong></Link> : <strong>{metric.value}</strong>}
              <div className="metric-card-footer">
                {metric.delta !== null ? <span className={`metric-delta metric-delta-${metric.trend}`}>
                  {metric.delta > 0 ? "+" : ""}{new Intl.NumberFormat(locale === "vi" ? "vi-VN" : "en-GB", { maximumFractionDigits: 1 }).format(metric.delta)}%
                </span> : null}
                <small>{metric.detail}</small>
              </div>
            </article>
          );
        })}
      </section>



      <nav className="work-queue-shortcuts" aria-label={text("Hàng đợi nhanh", "Quick queues")}>
        <Link to="/cases?status=new"><Inbox size={18} /><span>{text("Chờ tiếp nhận", "Awaiting triage")}</span><b className="queue-count">{statusCount("new")}</b><ArrowRight size={16} /></Link>
        <Link to="/cases?status=in_progress"><Clock3 size={18} /><span>{text("Đang xử lý", "In progress")}</span><b className="queue-count">{statusCount("in_progress")}</b><ArrowRight size={16} /></Link>
        <Link to="/cases?status=waiting"><TriangleAlert size={18} /><span>{text("Chờ phản hồi", "Waiting for a response")}</span><b className="queue-count">{statusCount("waiting")}</b><ArrowRight size={16} /></Link>
      </nav>

      {showUnitWork && !housekeeping ? <UnitWorkSummary /> : null}
      <section className="priority-queue-panel">
        <div className="panel-heading">
          <div>
            <h2>{text("Cần xử lý trước", "Needs attention")}</h2>
          </div>
          <Link to="/cases" className="button button-secondary button-small">
            <Search size={16} />
            {text("Xem hàng đợi", "Open queue")}
          </Link>
        </div>

        {priorityCases.length ? (
          <div className="table-scroll">
            <table className="data-table priority-table">
              <thead>
                <tr>
                  <th>{text("Mã hồ sơ", "Case ID")}</th>
                  <th>{text("Tiêu đề", "Subject")}</th>
                  <th>{text("Người yêu cầu", "Requester")}</th>
                  <th>{text("Trạng thái", "Status")}</th>
                  <th>{text("Ưu tiên", "Priority")}</th>
                  <th>{text("Hạn xử lý", "Due")}</th>
                </tr>
              </thead>
              <tbody>
                {priorityCases.map((item) => {
                  const location = [item.propertyCode, item.unitCode].filter(Boolean).join(" · ");
                  const due = dueInfo(item, locale, text);
                  return (
                    <tr key={item._id}>
                      <td><Link to={`/cases/${item._id}`} className="case-link">{item.code}</Link></td>
                      <td>
                        <Link to={`/cases/${item._id}`} className="case-title-cell">
                          <strong title={item.title}>{item.title}</strong>
                          {["manager", "org_admin", "platform_admin"].includes(user?.role || "") && item.ai?.sharedIncidentCandidate ? (
                            <span>{text("Có phản ánh liên quan — kiểm tra sự cố chung", "Related requests — review shared incident")}</span>
                          ) : null}
                          {location ? <small>{location}</small> : null}
                        </Link>
                      </td>
                      <td>{item.requesterName}</td>
                      <td><StatusBadge status={item.status} /></td>
                      <td><PriorityBadge priority={item.priority} /></td>
                      <td>{due ? <span className={`due-cell due-${due.tone}`}><b>{due.label}</b>{due.detail ? <small>{due.detail}</small> : null}</span> : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="inline-empty">
            <Clock3 size={18} /> {text("Không có hồ sơ cần ưu tiên.", "No cases need immediate attention.")}
          </div>
        )}
        <footer className="table-footer">
          <span>{text(`Hiển thị ${priorityCases.length} hồ sơ ưu tiên`, `Showing ${priorityCases.length} priority cases`)}</span>
        </footer>
      </section>
      {canSeeAnalytics ? <OperationsProgress hideAi={Boolean(user?.aiSuggestionsHidden)} /> : null}
      {user?.aiSuggestionsHidden ? <AiHiddenNotice /> : ["manager", "org_admin", "platform_admin"].includes(user?.role || "") && <RecommendationPanel overview />}
      <Suspense fallback={<LoadingState label={text("Đang tải biểu đồ", "Loading charts")} />}><DashboardCharts data={data} /></Suspense>
    </div>
  );
}
