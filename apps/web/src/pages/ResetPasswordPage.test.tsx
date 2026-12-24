import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { ResetPasswordPage } from "./ResetPasswordPage";

vi.mock("../api", () => ({ api: vi.fn() }));
vi.mock("lucide-react", async load => Object.fromEntries(Object.keys(await load<object>()).map(name => [name, () => null])));
vi.mock("react-router-dom", () => ({
  Link: ({ children, to }: { children: React.ReactNode; to: string }) => <a href={to}>{children}</a>,
  useSearchParams: () => [new URLSearchParams({ organization: "caseflow", token: "a".repeat(64) })]
}));
vi.mock("../components/LocaleSwitcher", () => ({ LocaleSwitcher: () => null }));
vi.mock("../components/ThemeSwitcher", () => ({ ThemeSwitcher: () => null }));
vi.mock("../components/ConfirmationProvider", () => ({ useConfirmation: () => vi.fn() }));
vi.mock("../i18n", () => ({ useLocale: () => ({ locale: "vi", text: (vi: string) => vi }) }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let root: Root | undefined;
let container: HTMLDivElement;
afterEach(async () => { if (root) await act(async () => root!.unmount()); container?.remove(); });

it("keeps the button off and says why until both passwords match", async () => {
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  await act(async () => root!.render(<ResetPasswordPage />));
  const [password, confirmation] = [...container.querySelectorAll<HTMLInputElement>("input")];
  const button = container.querySelector<HTMLButtonElement>(".login-button")!;
  const type = (input: HTMLInputElement, value: string) => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const state = () => [button.disabled, container.querySelector("#password-mismatch")?.textContent ?? null];
  expect(state()).toEqual([true, null]);
  await type(password, "MatKhauMoi1");
  expect(state()).toEqual([true, null]);
  await type(confirmation, "MatKhauMoi2");
  expect(state()).toEqual([true, "Hai mật khẩu mới chưa khớp."]);
  expect(confirmation.getAttribute("aria-describedby")).toBe("password-mismatch");
  await type(confirmation, "MatKhauMoi1");
  expect(state()).toEqual([false, null]);
});
