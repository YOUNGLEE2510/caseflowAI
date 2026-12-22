import { config } from "../config.js";
import type { Transporter } from "nodemailer";


interface EmailPayload {
  to: string | string[];
  subject: string;
  html: string;
  text?: string;
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!);
}

function safeUrl(value: string) {
  return escapeHtml(plainSafeUrl(value));
}

function plainSafeUrl(value: string) {
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) ? url.toString() : "#";
  } catch {
    return "#";
  }
}

const smtpConfigured =
  Boolean(config.SMTP_HOST) &&
  Boolean(config.SMTP_PORT) &&
  Boolean(config.SMTP_USER) &&
  Boolean(config.SMTP_PASS) &&
  Boolean(config.SMTP_FROM);

export const canReceiveMail = (address: string) => !/(\.(local|localhost|test|invalid|example)|@example\.(com|net|org))$/i.test(address.trim());

let transporter: Transporter | null = null;

async function getTransporter() {
  if (transporter) return transporter;
  if (!smtpConfigured) return null;

  try {
    const nodemailer = await import("nodemailer");
    transporter = nodemailer.createTransport({
      host: config.SMTP_HOST,
      port: Number(config.SMTP_PORT),
      secure: Number(config.SMTP_PORT) === 465,
      connectionTimeout: 15000,
      greetingTimeout: 15000,
      socketTimeout: 30000,
      auth: config.SMTP_USER ? { user: config.SMTP_USER, pass: config.SMTP_PASS } : undefined
    });
    return transporter;
  } catch (error) {
    console.warn("[Email] Nodemailer not available, using log-only mode.");
    return null;
  }
}

export async function sendEmail(payload: EmailPayload): Promise<{ sent: boolean; mode: "smtp" | "log" | "skipped" }> {
  const recipients = Array.isArray(payload.to) ? payload.to : [payload.to];

  const transport = await getTransporter();

  if (!transport) {
    console.log(`[Email LOG] Delivery disabled for ${recipients.length} recipient(s): ${payload.subject}`);
    return { sent: false, mode: "log" };
  }

  const deliverable = recipients.filter(canReceiveMail);
  if (!deliverable.length) {
    console.log(`[Email SMTP] Skipped ${recipients.length} undeliverable demo address(es): ${payload.subject}`);
    return { sent: true, mode: "skipped" };
  }

  try {
    await transport.sendMail({
      from: config.SMTP_FROM,
      to: deliverable.join(", "),
      subject: payload.subject,
      html: payload.html,
      text: payload.text || payload.html.replace(/<[^>]+>/g, "")
    });
    console.log(`[Email SMTP] Sent to ${deliverable.length} recipient(s): ${payload.subject}`);
    return { sent: true, mode: "smtp" };
  } catch (error) {
    console.error("[Email SMTP] Send failed:", error);
    return { sent: false, mode: "smtp" };
  }
}


export function emailCaseAssigned(caseCode: string, title: string, assigneeName: string, url: string) {
  caseCode = escapeHtml(caseCode); title = escapeHtml(title); assigneeName = escapeHtml(assigneeName); url = safeUrl(url);
  return {
    subject: `[CaseFlow] Bạn được giao hồ sơ ${caseCode}`,
    html: `
      <div style="font-family: system-ui, sans-serif; max-width: 560px; margin: 0 auto;">
        <h2 style="color: #155c4d;">Bạn có hồ sơ mới cần xử lý</h2>
        <p>Xin chào <strong>${assigneeName}</strong>,</p>
        <p>Hồ sơ <strong>${caseCode}</strong> — "${title}" đã được giao cho bạn.</p>
        <a href="${url}" style="display: inline-block; padding: 10px 20px; background: #155c4d; color: white; text-decoration: none; border-radius: 6px;">Mở hồ sơ</a>
        <p style="color: #666; font-size: 13px; margin-top: 24px;">— CaseFlow Service Intelligence</p>
      </div>
    `
  };
}

const CASE_STATUS_LABELS: Record<string, string> = {
  new: "Mới", triaged: "Đã phân loại", in_progress: "Đang xử lý", waiting: "Chờ phản hồi", resolved: "Đã giải quyết", closed: "Đã đóng"
};

const DESCRIPTIVE_EVENTS = new Set(["assigned", "title_changed", "merged", "auto_closed", "intake_verified"]);

export function describeCaseEvent(kind: string, label: string | undefined, status: string) {
  if (kind === "created") return "Yêu cầu của bạn đã được tiếp nhận.";
  if (label && DESCRIPTIVE_EVENTS.has(kind)) return `${label}.`;
  if (status === "waiting") return "Nhân viên đang chờ bạn bổ sung thông tin.";
  if (status === "resolved") return "Yêu cầu đã được xử lý. Bạn kiểm tra kết quả rồi xác nhận đóng, hoặc mở lại nếu chưa ổn.";
  if (status === "in_progress") return "Yêu cầu của bạn đang được xử lý.";
  if (status === "closed") return "Hồ sơ đã được đóng.";
  return "Hồ sơ của bạn vừa được cập nhật.";
}

export function emailCaseUpdate(input: { code: string; title: string; status: string; summary: string; description?: string; reply?: string; url: string }) {
  const status = CASE_STATUS_LABELS[input.status] || input.status;
  const reply = input.reply && input.reply.length > 300 ? `${input.reply.slice(0, 300).trimEnd()}…` : input.reply;
  const description = input.description && input.description.length > 500 ? `${input.description.slice(0, 500).trimEnd()}…` : input.description;
  const url = plainSafeUrl(input.url);
  return {
    subject: `[CaseFlow] Hồ sơ ${input.code}: ${reply ? "có phản hồi mới" : status.toLowerCase()}`,
    text: [`Hồ sơ ${input.code}: ${input.title}`, `Trạng thái: ${status}`, ...(description ? [`Nội dung yêu cầu: ${description}`] : []), "", input.summary, ...(reply ? ["", `"${reply}"`] : []), "", `Xem chi tiết: ${url}`].join("\n"),
    html: `
      <div style="font-family: system-ui, sans-serif; max-width: 560px; margin: 0 auto;">
        <h2 style="color: #155c4d;">${escapeHtml(input.title)}</h2>
        <p style="color: #666;">Hồ sơ <strong>${escapeHtml(input.code)}</strong> · Trạng thái: <strong>${escapeHtml(status)}</strong></p>
        ${description ? `<p style="margin-bottom: 4px; color: #666;">Nội dung yêu cầu</p><p style="margin-top: 0; white-space: pre-wrap;">${escapeHtml(description)}</p>` : ""}
        <p><strong>${escapeHtml(input.summary)}</strong></p>
        ${reply ? `<blockquote style="margin: 0 0 16px; padding: 8px 12px; border-left: 3px solid #155c4d; background: #f4f6f5; white-space: pre-wrap;">${escapeHtml(reply)}</blockquote>` : ""}
        <a href="${escapeHtml(url)}" style="display: inline-block; padding: 10px 20px; background: #155c4d; color: white; text-decoration: none; border-radius: 6px;">Xem hồ sơ trên web</a>
        <p style="color: #666; font-size: 13px; margin-top: 24px;">— CaseFlow Service Intelligence</p>
      </div>
    `
  };
}

export function emailSlaWarning(caseCode: string, title: string, assigneeName: string, riskScore: number, url: string) {
  caseCode = escapeHtml(caseCode); title = escapeHtml(title); assigneeName = escapeHtml(assigneeName); url = safeUrl(url);
  riskScore = Number.isFinite(riskScore) ? Math.min(1, Math.max(0, riskScore)) : 0;
  return {
    subject: `[CaseFlow] ⚠ Cảnh báo SLA cho ${caseCode}`,
    html: `
      <div style="font-family: system-ui, sans-serif; max-width: 560px; margin: 0 auto;">
        <h2 style="color: #b7791f;">⚠ Cảnh báo nguy cơ trễ SLA</h2>
        <p>Xin chào <strong>${assigneeName}</strong>,</p>
        <p>Hồ sơ <strong>${caseCode}</strong> — "${title}" có điểm rủi ro SLA <strong>${Math.round(riskScore * 100)}%</strong>.</p>
        <p>Vui lòng ưu tiên xử lý hồ sơ này để đảm bảo đúng hạn cam kết.</p>
        <a href="${url}" style="display: inline-block; padding: 10px 20px; background: #b7791f; color: white; text-decoration: none; border-radius: 6px;">Xem hồ sơ</a>
        <p style="color: #666; font-size: 13px; margin-top: 24px;">— CaseFlow Service Intelligence</p>
      </div>
    `
  };
}

export function emailPasswordReset(recipientName: string, url: string) {
  const plainName = recipientName;
  const textUrl = plainSafeUrl(url);
  recipientName = escapeHtml(recipientName);
  url = safeUrl(url);
  return {
    subject: "[CaseFlow] Đặt lại mật khẩu",
    text: `Xin chào ${plainName},\n\nMở liên kết sau để đặt lại mật khẩu trong 30 phút: ${textUrl}\n\nNếu bạn không yêu cầu, hãy bỏ qua email này.`,
    html: `
      <div style="font-family: system-ui, sans-serif; max-width: 560px; margin: 0 auto;">
        <h2 style="color: #155c4d;">Đặt lại mật khẩu</h2>
        <p>Xin chào <strong>${recipientName}</strong>,</p>
        <p>Liên kết này có hiệu lực trong 30 phút và chỉ dùng được một lần.</p>
        <a href="${url}" style="display: inline-block; padding: 10px 20px; background: #155c4d; color: white; text-decoration: none; border-radius: 6px;">Đặt lại mật khẩu</a>
        <p style="color: #666; font-size: 13px; margin-top: 24px;">Nếu bạn không yêu cầu đặt lại mật khẩu, hãy bỏ qua email này.</p>
      </div>
    `
  };
}
