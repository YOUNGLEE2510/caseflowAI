import { useEffect, useState } from "react";
import { ArrowRight, Eye, EyeOff, ShieldCheck } from "lucide-react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../auth";
import { api, apiUrl } from "../api";
import { BrandLogo } from "../components/BrandLogo";
import { LocaleSwitcher } from "../components/LocaleSwitcher";
import { ThemeSwitcher } from "../components/ThemeSwitcher";
import { Modal } from "../components/Modal";
import { useLocale } from "../i18n";
import { useConfirmation } from "../components/ConfirmationProvider";

const defaultOrganizationSlug = "caseflow-rental";

export function LoginPage() {
  const { user, login, loginWithGoogle } = useAuth();
  const { text } = useLocale();
  const confirm = useConfirmation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [organizationSlug, setOrganizationSlug] = useState(defaultOrganizationSlug);
  const [organizations, setOrganizations] = useState<Array<{ name: string; slug: string }>>([]);
  const [organizationsLoaded, setOrganizationsLoaded] = useState(false);
  const [providers, setProviders] = useState({ google: false });
  useEffect(() => {
    let active = true;
    void api<{ google: boolean }>("/auth/providers")
      .then(value => { if (active) setProviders(value); }).catch(() => undefined);
    return () => { active = false; };
  }, []);
  useEffect(() => {
    let active = true;
    void api<{ organizations: Array<{ name: string; slug: string }> }>("/auth/organizations?domain=rental").then(response => {
      if (!active) return;
      setOrganizations(response.organizations);
      const requested = searchParams.get("organization")?.trim().toLowerCase();
      // An unlisted organization can still be opened by its code (?organization=…).
      const selected = requested || (response.organizations.find(item => item.slug === defaultOrganizationSlug) || response.organizations[0])?.slug;
      if (selected) setOrganizationSlug(selected);
    }).catch(() => undefined).finally(() => { if (active) setOrganizationsLoaded(true); });
    return () => { active = false; };
  }, [searchParams]);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [resetOpen, setResetOpen] = useState(false);
  const [resetLoading, setResetLoading] = useState(false);
  const [resetMessage, setResetMessage] = useState("");
  const googleCode = searchParams.get("googleCode");
  const oauthError = searchParams.get("oauthError");
  const oauthProvider = "Google";

  useEffect(() => {
    if (user) navigate("/overview", { replace: true });
  }, [user, navigate]);

  useEffect(() => {
    if (!googleCode) return;
    let current = true;
    setLoading(true);
    setError("");
    void loginWithGoogle(googleCode)
      .then(() => { if (current) navigate("/overview", { replace: true }); })
      .catch(() => {
        if (current) {
          setError(text("Không thể hoàn tất đăng nhập Google. Tài khoản Google phải khớp với email đã được cấp trong tổ chức.", "Unable to complete Google sign-in. Your Google account must match an active organization account."));
          navigate("/login", { replace: true });
        }
      })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [googleCode, loginWithGoogle, navigate, text]);

  useEffect(() => {
    if (!oauthError) return;
    const message = oauthError === "not_configured"
      ? text(`Đăng nhập ${oauthProvider} chưa được cấu hình cho môi trường này.`, `${oauthProvider} sign-in has not been configured for this environment.`)
      : oauthError === "google_cancelled"
      ? text("Bạn đã hủy đăng nhập Google.", "You cancelled Google sign-in.")
      : oauthError === "no_account"
      ? text("Email Google này chưa được cấp tài khoản CaseFlow, hoặc tài khoản đã liên kết với tài khoản Google khác. Liên hệ ban quản lý.", "This Google email has no CaseFlow account, or the account is linked to another Google account. Contact property management.")
      : text(`Không thể đăng nhập bằng ${oauthProvider}. Vui lòng thử lại hoặc dùng mật khẩu.`, `${oauthProvider} sign-in could not be completed. Please try again or use your password.`);
    setError(message);
  }, [oauthError, oauthProvider, text]);


  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    // Until the organization list arrives the code is only the default guess: wait for it.
    if (!organizationsLoaded || loading) return;
    setLoading(true);
    setError("");
    try {
      await login(organizationSlug, email, password, remember);
      navigate("/overview", { replace: true });
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : text("Không thể đăng nhập.", "Unable to sign in."));
    } finally {
      setLoading(false);
    }
  }

  async function requestPasswordReset(event: React.FormEvent) {
    event.preventDefault();
    if (!await confirm({ title: text("Gửi hướng dẫn đổi mật khẩu?", "Send password reset instructions?"), message: email })) return;
    setResetLoading(true);
    setResetMessage("");
    try {
      const result = await api<{ message: string }>("/auth/password-reset/request", {
        method: "POST",
        body: JSON.stringify({ organizationSlug, email })
      });
      setResetMessage(result.message);
    } catch (requestError) {
      setResetMessage(requestError instanceof Error ? requestError.message : text("Không thể gửi yêu cầu. Vui lòng thử lại.", "Unable to send the request. Please try again."));
    } finally {
      setResetLoading(false);
    }
  }

  const steps = [
    { title: text("Tiếp nhận", "Intake"), detail: text("Qua ứng dụng, mã QR trong căn hoặc lễ tân ghi hộ.", "In the app, by the QR code in the unit, or logged by the front desk.") },
    { title: text("Phân loại", "Triage"), detail: text("AI gợi ý nhóm dịch vụ và mức ưu tiên, nhân viên xác nhận.", "AI suggests the service group and priority; staff confirm.") },
    { title: text("Xử lý", "Resolution"), detail: text("Giao đúng bộ phận, hạn tính theo giờ phục vụ.", "Routed to the right team, with deadlines counted in service hours.") },
    { title: text("Đóng yêu cầu", "Closure"), detail: text("Cư dân xác nhận kết quả và đánh giá.", "The resident confirms the result and rates it.") },
  ];

  function startGoogleLogin() {
    const query = new URLSearchParams({ organization: organizationSlug, remember: String(remember) });
    window.location.assign(apiUrl(`/auth/google?${query.toString()}`));
  }

  return (
    <div className="signin">
      <aside className="signin-story" aria-label={text("Giới thiệu CaseFlow", "About CaseFlow")}>
        <BrandLogo size={38} tagline={text("Vận hành căn hộ", "Apartment operations")} />
        <div className="signin-lede">
          <p className="signin-eyebrow">{text("Quản lý yêu cầu dịch vụ cho căn hộ cho thuê", "Service requests for rental apartments")}</p>
          <h2>{text("Mỗi phản ánh có người nhận, có hạn xử lý và có kết quả.", "Every request gets an owner, a deadline and an outcome.")}</h2>
        </div>
        <ol className="signin-steps">
          {steps.map((step, index) => <li key={step.title}>
            <span className="signin-step-number" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
            <span className="signin-step-body"><strong>{step.title}</strong><small>{step.detail}</small></span>
          </li>)}
        </ol>
        <p className="signin-principle">{text("AI gợi ý, con người quyết định.", "AI suggests, people decide.")}</p>
      </aside>

      <main className="signin-main">
        <div className="signin-tools"><LocaleSwitcher /><ThemeSwitcher /></div>
        <section className="login-panel signin-panel">
          <div className="signin-heading">
            <span className="signin-mobile-logo"><BrandLogo size={36} tagline={text("Vận hành căn hộ", "Apartment operations")} /></span>
            <h1>{text("Đăng nhập", "Sign in")}</h1>
            <p>{text("Dùng tài khoản do đơn vị vận hành cấp cho cư dân và nhân viên.", "Use the account your property operator issued to residents and staff.")}</p>
          </div>

          <form onSubmit={handleSubmit} className="form-stack">
            <label className="field">
              <span>{text("Đơn vị vận hành", "Property operator")}</span>
              {organizations.length > 1 && organizations.some(item => item.slug === organizationSlug) ? <select value={organizationSlug} onChange={event => setOrganizationSlug(event.target.value)} required aria-label={text("Đơn vị vận hành", "Property operator")}>
                {organizations.map(item => <option key={item.slug} value={item.slug}>{item.name}</option>)}
              </select> : organizations.length || !organizationsLoaded ? <input
                className="organization-fixed"
                readOnly
                value={organizations.find(item => item.slug === organizationSlug)?.name || (organizationsLoaded ? organizationSlug : text("Đang tải…", "Loading…"))}
                aria-label={text("Đơn vị vận hành", "Property operator")}
              /> : <input
                value={organizationSlug}
                onChange={(event) => setOrganizationSlug(event.target.value.toLowerCase())}
                autoComplete="organization"
                placeholder="caseflow-rental"
                pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
                required
              />}
            </label>
            <label className="field">
              <span>{text("Email tài khoản", "Account email")}</span>
              <input
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                autoComplete="email"
                required
              />
            </label>
            <div className="field">
              <label htmlFor="login-password">{text("Mật khẩu", "Password")}</label>
              <span className="password-field">
                <input
                  id="login-password"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="current-password"
                  required
                />
                <button
                  type="button"
                  className="icon-button"
                  onClick={() => setShowPassword((value) => !value)}
                  title={showPassword ? text("Ẩn mật khẩu", "Hide password") : text("Hiện mật khẩu", "Show password")}
                  aria-label={showPassword ? text("Ẩn mật khẩu", "Hide password") : text("Hiện mật khẩu", "Show password")}
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </span>
            </div>

            <div className="login-form-meta">
              <label className="remember-field">
                <input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} />
                <span>{text("Ghi nhớ đăng nhập", "Keep me signed in")}</span>
              </label>
              <button type="button" className="text-link" onClick={() => { setResetMessage(""); setResetOpen(true); }}>{text("Quên mật khẩu?", "Forgot password?")}</button>
            </div>

            {error ? <div className="form-error" role="alert">{error}</div> : null}
            <button className="button button-primary login-button" disabled={loading || !organizationsLoaded}>
              {loading ? <span className="spinner spinner-light" /> : <ArrowRight size={18} />}
              <span>{loading ? text("Đang đăng nhập", "Signing in") : text("Đăng nhập", "Sign in")}</span>
            </button>
          </form>

          {/* Google sign-in appears only when the deployment has it configured. */}
          {providers.google ? <div className="login-provider-separator" aria-hidden="true"><span>{text("hoặc", "or")}</span></div> : null}
          {providers.google ? <button className="button login-google" type="button" onClick={startGoogleLogin} title={!providers.google ? text("Chưa cấu hình đăng nhập Google", "Google sign-in is not configured") : undefined} disabled={loading || !organizationSlug.trim() || !providers.google}>
            <img className="provider-mark" src="/google-logo.png" width="20" height="20" alt="" />
            <span>{text("Tiếp tục với Google", "Continue with Google")}</span>
          </button> : null}

          <p className="signin-note">
            <ShieldCheck size={16} aria-hidden="true" />
            <span>{text("Phiên đăng nhập có thời hạn và được ghi vào nhật ký kiểm toán. Chưa có tài khoản? Liên hệ ban quản lý căn hộ.", "Sessions are time-limited and recorded in the audit log. No account yet? Contact property management.")}</span>
          </p>
        </section>
        <footer className="signin-footer">© 2026 CaseFlow</footer>
        {resetOpen ? <Modal title={text("Đặt lại mật khẩu", "Reset password")} onClose={() => setResetOpen(false)}>
          <form className="form-stack" onSubmit={requestPasswordReset}>
            <p className="modal-copy">{text("Nhập mã đơn vị vận hành và email tài khoản. Nếu thông tin hợp lệ, hướng dẫn đặt lại mật khẩu sẽ được gửi qua email.", "Enter your property operator code and account email. If the details are valid, password reset instructions will be emailed to you.")}</p>
            <label className="field"><span>{text("Mã đơn vị vận hành", "Property operator code")}</span><input value={organizationSlug} onChange={(event) => setOrganizationSlug(event.target.value.toLowerCase())} required /></label>
            <label className="field"><span>{text("Email tài khoản", "Account email")}</span><input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></label>
            {resetMessage ? <p className="form-notice" role="status">{resetMessage}</p> : null}
            <footer className="editor-actions">
              <button type="button" className="button button-secondary" onClick={() => setResetOpen(false)}>{text("Hủy", "Cancel")}</button>
              <button className="button button-primary" disabled={resetLoading}>{resetLoading ? text("Đang gửi", "Sending") : text("Gửi hướng dẫn", "Send instructions")}</button>
            </footer>
          </form>
        </Modal> : null}
      </main>
    </div>
  );
}
