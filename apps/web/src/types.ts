export type Role = "requester" | "agent" | "manager" | "org_admin" | "platform_admin";
export type CaseStatus = "new" | "triaged" | "in_progress" | "waiting" | "resolved" | "closed";
export type Priority = "low" | "normal" | "high" | "urgent";

export interface User {
  id: string;
  organizationId: string;
  organizationName: string;
  organizationSlug: string;
  name: string;
  email: string;
  role: Role;
  team: string;
  title: string;
  avatarColor: string;
  active?: boolean;
  personnelManager?: boolean;
  mustChangePassword?: boolean;
  aiSuggestionsHidden?: boolean;
  studyCode?: string | null;
  mfaEnabled?: boolean;
  securityRequired?: boolean;
}

export interface TimelineEvent {
  _id: string;
  type: string;
  label: string;
  actorName: string;
  createdAt: string;
}

export interface CaseComment {
  _id: string;
  authorName: string;
  body: string;
  internal: boolean;
  createdAt: string;
}

export interface CaseRecord {
  mergedIntoId?: string | null;
  mergedCases?: Array<{ _id: string; code: string; title: string; status: CaseStatus }>;
  _id: string;
  code: string;
  title: string;
  description: string;
  serviceKey: string;
  category: string;
  priority: Priority;
  status: CaseStatus;
  channel: string;
  requesterId: string;
  requesterName: string;
  createdByName?: string;
  cycles?: Array<{ cycleNumber: number; startedAt: string; resolvedAt?: string; dueAt: string; breached: boolean; satisfaction?: number | null; satisfactionComment?: string }>;
  assigneeId?: string;
  assigneeName?: string;
  team: string;
  dueAt: string;
  resolvedAt?: string;
  closedAt?: string;
  reopenCount?: number;
  satisfaction?: number | null;
  satisfactionComment?: string;
  satisfactionAt?: string;
  createdAt: string;
  updatedAt: string;
  customFields?: Record<string, string>;
  propertyCode?: string;
  unitCode?: string;
  assetCode?: string;
  intakeVerification?: {
    status: "pending" | "verified" | "rejected";
    reporterName?: string;
    reporterPhone?: string;
    verifiedAt?: string | null;
    verifiedByName?: string;
    note?: string;
  };
  ai: {
    processingStatus?: "queued" | "running" | "complete" | "failed" | "cancelled";
    classification: string;
    routingMismatch?: boolean;
    confidence: number;
    summary: string;
    riskScore: number;
    riskFactors: string[];
    suggestedPriority?: "" | Priority;
    priorityReasons?: string[];
    similarCaseIds: string[];
    sharedIncidentCandidate?: boolean;
    analyzedAt: string;
    reviewStatus: "pending" | "confirmed" | "corrected";
    reviewedAt?: string;
    reviewedByName?: string;
    humanCorrectedLabel?: string;
    assistant?: IntakeSuggestion;
    assistantReview?: { changed: string[]; reviewedAt: string };
  };
  events: TimelineEvent[];
  comments: CaseComment[];
}

/** What the intake assistant proposes. Staff confirm or change every value. */
export interface IntakeSuggestion {
  propertyCode?: string | null;
  unitCode?: string | null;
  title: string;
  serviceKey: string | null;
  modelServiceKey: string | null;
  needsServiceChoice: boolean;
  assetCode: string | null;
  priority: Priority;
  priorityReasons: string[];
  priorityDisagreement: boolean;
  questions: string[];
}

export interface ServiceDefinition {
  _id: string;
  key: string;
  name: string;
  description: string;
  category: string;
  team: string;
  slaHours: number;
  autoAssign?: boolean;
  active?: boolean;
  requiredFields: string[];
}

export interface Attachment {
  uploaderId?: string;
  internal?: boolean;
  _id: string;
  caseId: string;
  uploaderName: string;
  originalName: string;
  mimeType: string;
  size: number;
  createdAt: string;
}

export interface NotificationRecord {
  _id: string;
  type: string;
  title: string;
  message: string;
  relatedCaseId?: string;
  read: boolean;
  readAt?: string;
  actionUrl?: string;
  createdAt: string;
}

export interface Incident {
  _id: string;
  __v: number;
  propertyCode?: string;
  appointmentAt?: string | null;
  ownerId?: string | null;
  ownerName?: string;
  resolution?: string;
  rootCause?: string;
  code: string;
  title: string;
  summary: string;
  severity: "low" | "medium" | "high" | "critical";
  status: "monitoring" | "investigating" | "mitigated" | "resolved";
  team: string;
  affectedCount: number;
  detectedAt: string;
  caseIds: Array<Pick<CaseRecord, "_id" | "code" | "title" | "status" | "priority" | "unitCode">>;
  signal: {
    clusterScore: number;
    growthRate: number;
    keywords: string[];
  };
}

export interface KnowledgeArticle {
  audience?: "all" | "staff";
  archived?: boolean;
  updatedAt?: string;
  _id: string;
  title: string;
  content: string;
  category: string;
  tags: string[];
  sourceLabel: string;
  version: string;
  effectiveAt: string;
  expiresAt?: string | null;
  sourceUrl?: string;
  status?: "draft" | "published";
  authorId?: string;
  reviewedByName?: string;
}

export interface DashboardData {
  metrics: {
    open: number;
    openTrend: number | null;
    openTrendLabel: string;
    atRisk: number;
    atRiskTrend: number | null;
    atRiskTrendLabel: string;
    resolved: number;
    resolvedTrend: number | null;
    resolvedTrendLabel: string;
    activeIncidents: number;
    activeIncidentsTrend: number | null;
    activeIncidentsTrendLabel: string;
    averageResolutionHours: number;
  };
  statusDistribution: Array<{ name: CaseStatus; value: number }>;
  workloadBy?: "property" | "team";
  teamWorkload: Array<{ team: string; open: number; risk: number }>;
  recentCases: CaseRecord[];
  highRiskCases: CaseRecord[];
  incidents: Incident[];
  priorityCases: CaseRecord[];
  totalCases: number;
}
