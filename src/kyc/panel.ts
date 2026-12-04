/** The KYC dialog: national code → birth date + mobile → SMS OTP → create / update the HubSpot contact (or company by legal ID). */
import { HS_PROP, OTP_LENGTH } from "../shared/config";
import type { HsRef, KycKind } from "../shared/messages";
import { errorMessage, toLatinDigits } from "../shared/text";
import { send } from "./background-client";
import { digits, parseMobile, validNationalCode, type Payload } from "./helpers";
import { panelHtml } from "./panel-template";
import { companyPayload, personPayload } from "./payloads";

type Step = "check" | "details" | "otp";
type Tone = "" | "err" | "ok";

interface KindInfo { label: string; title: string; length: number }
const KINDS: Record<KycKind, KindInfo> = {
  person: { label: "کد ملی", title: "احراز هویت مخاطب حقیقی", length: 10 },
  company: { label: "شناسه ملی", title: "احراز هویت شرکت (حقوقی)", length: 11 },
};

const GO_LABEL: Record<Step, string> = { check: "بررسی", details: "احراز هویت و ارسال کد", otp: "تایید و ایجاد" };
const MSG_ICON: Record<"err" | "ok", string> = {
  err: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2m1 15h-2v-2h2zm0-4h-2V7h2z"/></svg>',
  ok: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2m-2 15-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8z"/></svg>',
};
const RESEND_LABEL = "ارسال مجدد کد";
const INPUT_IDS = ["code", "birth", "mobile", "otp"] as const;
const KEEP_IF_FILLED = [HS_PROP.nationalCode, HS_PROP.birthDate, HS_PROP.fatherName];

export class KycPanel {
  readonly host: HTMLDivElement = Object.assign(document.createElement("div"), { id: "kyc-root" });
  private readonly shadow: ShadowRoot = this.host.attachShadow({ mode: "open" });

  private kind: KycKind = "person";
  private step: Step = "check"; // check → details (birth date + mobile) → otp
  private pending: Payload | null = null; // Zohal-verified payload
  private pendingKey = ""; // code|birth the payload was verified for
  private otpMobile = ""; // mobile the OTP was sent to
  private existing: HsRef | null = null; // contact found by mobile → update flow
  private cooldownLeft = 0;
  private cooldownTimer = 0;

  constructor(private readonly onClose: () => void = () => undefined) {
    this.shadow.innerHTML = panelHtml(OTP_LENGTH);
    this.wire();
    this.setKind("person");
  }

  // ───────────── tiny DOM helpers ─────────────
  private $<T extends HTMLElement = HTMLElement>(id: string): T {
    const el = this.shadow.getElementById(id);
    if (!el) throw new Error(`KYC panel element #${id} is missing`);
    return el as T;
  }
  private input = (id: string): HTMLInputElement => this.$<HTMLInputElement>(id);
  private invalid(id: string, on = true): void {
    this.$(id).setAttribute("aria-invalid", on ? "true" : "false");
  }
  private say(text: string, type: Tone = ""): void {
    const m = this.$("msg");
    m.className = type;
    m.textContent = "";
    if (!text) return;
    if (type) m.insertAdjacentHTML("afterbegin", MSG_ICON[type]);
    m.append(Object.assign(document.createElement("span"), { textContent: text }));
  }
  /** Message + a link that opens the record in a new tab (this page is not navigated). */
  private sayLink(text: string, ref: HsRef, linkText: string, type: Tone): void {
    this.say(text, type);
    const a = Object.assign(document.createElement("a"), { href: ref.url, target: "_blank", rel: "noopener", textContent: ` ${linkText}` });
    a.style.cssText = "color:inherit;font-weight:700;text-decoration:underline;white-space:nowrap";
    this.$("msg").lastElementChild?.append(a);
  }

  // resend button: the background worker enforces a 60 s cooldown, so show it instead of failing on click
  private paintResend(): void {
    const btn = this.$<HTMLButtonElement>("resend");
    btn.textContent = this.cooldownLeft > 0 ? `${RESEND_LABEL} (${this.cooldownLeft} ثانیه)` : RESEND_LABEL;
    btn.disabled = this.cooldownLeft > 0 || this.$("go").classList.contains("loading");
  }
  private startCooldown(sec = 60): void {
    clearInterval(this.cooldownTimer);
    this.cooldownLeft = sec;
    this.paintResend();
    this.cooldownTimer = window.setInterval(() => {
      this.cooldownLeft = Math.max(0, this.cooldownLeft - 1);
      if (!this.cooldownLeft) clearInterval(this.cooldownTimer);
      this.paintResend();
    }, 1000);
  }
  private busy(on: boolean): void {
    const go = this.$<HTMLButtonElement>("go");
    go.disabled = on;
    go.classList.toggle("loading", on);
    this.paintResend();
  }

  private go(next: Step): void {
    this.step = next;
    this.$("birthRow").hidden = this.$("mobileRow").hidden = next === "check";
    this.$("steps").hidden = this.kind === "company";
    this.$("otpRow").hidden = this.$("resend").hidden = next !== "otp";
    this.$("go").textContent = GO_LABEL[next];
    const order: Step[] = ["check", "details", "otp"];
    this.shadow.querySelectorAll<HTMLElement>("#steps li").forEach((li) => {
      const i = order.indexOf(li.dataset.s as Step);
      li.className = i < order.indexOf(next) ? "done" : i === order.indexOf(next) ? "on" : "";
    });
  }

  /** Switches between a person (contact) and a company; resets the flow. */
  setKind(next: KycKind): void {
    this.kind = next;
    this.$("title").textContent = KINDS[next].title;
    this.$("codeLabel").textContent = KINDS[next].label;
    this.shadow.querySelectorAll<HTMLElement>(".kinds button").forEach((b) => b.classList.toggle("on", b.dataset.k === next));
    this.reset();
  }

  /** Clears all fields and returns to the first step. */
  reset(): void {
    for (const id of INPUT_IDS) { this.input(id).value = ""; this.invalid(id, false); }
    this.existing = null;
    clearInterval(this.cooldownTimer);
    this.cooldownLeft = 0;
    this.paintResend();
    this.pending = null;
    this.pendingKey = "";
    this.go("check");
    this.say("");
  }

  focus(): void {
    this.input("code").focus();
  }

  // ───────────── flow ─────────────
  private async check(code: string): Promise<void> {
    this.say("در حال جستجو در HubSpot…");
    const { found } = await send<"hsFindByCode">({ type: "hsFindByCode", kind: this.kind, code });
    if (found) {
      return this.sayLink(`این ${this.kind === "person" ? "مخاطب" : "شرکت"} از قبل وجود دارد: ${found.name}`, found, "باز کردن در HubSpot", "ok");
    }
    if (this.kind === "company") {
      this.say("در حال استعلام از زحل…");
      const payload = await companyPayload(code);
      this.say("در حال ایجاد شرکت در HubSpot…");
      const saved = await send<"hsSave">({ type: "hsSave", kind: "company", props: payload });
      this.reset();
      return this.sayLink(`شرکت «${payload.name}» ایجاد شد.`, { id: saved.id, name: payload.name ?? "", url: saved.url, props: {} }, "باز کردن در HubSpot", "ok");
    }
    this.go("details");
    this.input("birth").focus();
    this.say("مخاطبی با این کد ملی یافت نشد. تاریخ تولد و شماره موبایل را وارد کنید.");
  }

  private async sendOtp(code: string, birthRaw: string): Promise<void> {
    const mobile = parseMobile(this.input("mobile").value);
    if (!mobile) throw new Error("شماره موبایل معتبر نیست (مثال: 09121234567).");

    this.say("در حال بررسی موبایل در HubSpot…");
    const { found: owner } = await send<"hsFindMobile">({ type: "hsFindMobile", mobile });
    this.existing = null;
    if (owner) {
      // The mobile already belongs to a contact: it is updated after OTP + Zohal instead of creating a duplicate,
      // unless that contact already has a DIFFERENT national code (then it is another person).
      const saved = owner.props[HS_PROP.nationalCode];
      if (saved && saved !== code) {
        this.sayLink(`این موبایل متعلق به مخاطبی با کد ملی دیگری است: ${owner.name}`, owner, "باز کردن مخاطب", "err");
        return this.invalid("mobile");
      }
      this.existing = owner;
    }

    const key = `${code}|${digits(birthRaw)}`;
    if (this.pendingKey !== key || !this.pending) { // don't pay for Zohal twice if only the SMS failed
      this.say("در حال استعلام از زحل…");
      this.pending = await personPayload(code, birthRaw);
      this.pendingKey = key;
    }

    if (!this.existing) {
      const { found: same } = await send<"hsNameTaken">({ type: "hsNameTaken", first: this.pending.firstname ?? "", last: this.pending.lastname ?? "" });
      if (same) {
        this.sayLink(`مخاطبی با همین نام و نام خانوادگی قبلاً ثبت شده است: ${same.name}`, same, "باز کردن مخاطب", "err");
        return this.invalid("code");
      }
    }

    this.say("در حال ارسال کد تایید…");
    await send<"otpSend">({ type: "otpSend", mobile });
    this.otpMobile = mobile;
    this.startCooldown();
    this.go("otp");
    this.input("otp").focus();
    if (this.existing) {
      this.$("go").textContent = "تایید و بروزرسانی مخاطب";
      this.say(`کد تایید به 0${mobile} ارسال شد. این موبایل متعلق به «${this.existing.name}» است؛ پس از تایید، نام، کد ملی و تاریخ تولد او بروزرسانی می‌شود.`, "ok");
    } else this.say(`کد تایید به 0${mobile} ارسال شد.`, "ok");
  }

  private async verifyAndSave(): Promise<void> {
    const code = digits(this.input("otp").value);
    if (code.length !== OTP_LENGTH) throw new Error(`کد تایید ${OTP_LENGTH} رقمی را وارد کنید.`);

    this.say("در حال بررسی کد…");
    await send<"otpVerify">({ type: "otpVerify", mobile: this.otpMobile, code });
    const pending = this.pending;
    if (!pending) throw new Error("اطلاعات احراز هویت موجود نیست؛ دوباره از ابتدا شروع کنید.");

    if (this.existing) {
      const existing = this.existing;
      const patch = { ...pending };
      // national code, Jalali birth date and father name that are already filled on the contact are kept as they are
      for (const f of KEEP_IF_FILLED) if (existing.props[f]) delete patch[f];
      this.say("در حال بروزرسانی مخاطب…");
      const saved = await send<"hsSave">({ type: "hsSave", kind: "person", id: existing.id, props: patch });
      const name = [pending.firstname, pending.lastname].filter(Boolean).join(" ") || existing.name;
      this.reset();
      return this.sayLink(`مخاطب «${name}» با اطلاعات زحل بروزرسانی شد.`, { ...existing, url: saved.url }, "باز کردن در HubSpot", "ok");
    }

    this.say("در حال ایجاد مخاطب در HubSpot…");
    const saved = await send<"hsSave">({ type: "hsSave", kind: "person", props: { ...pending, mobilephone: `0${this.otpMobile}` } });
    const name = [pending.firstname, pending.lastname].filter(Boolean).join(" ");
    let note = "";
    try {
      await send<"welcome">({ type: "welcome", mobile: this.otpMobile, firstname: pending.firstname, lastname: pending.lastname });
    } catch (e) {
      note = ` (پیامک خوش‌آمد ارسال نشد: ${errorMessage(e)})`;
    }
    this.reset();
    this.sayLink(`مخاطب «${name}» ایجاد شد.${note}`, { id: saved.id, name, url: saved.url, props: {} }, "باز کردن در HubSpot", "ok");
  }

  private async submit(): Promise<void> {
    if (this.$<HTMLButtonElement>("go").disabled) return;
    const k = KINDS[this.kind];
    const code = digits(this.input("code").value);
    if (code.length !== k.length || (this.kind === "person" && !validNationalCode(code))) {
      this.invalid("code");
      this.input("code").focus();
      return this.say(`${k.label} معتبر نیست.`, "err");
    }

    this.busy(true);
    try {
      if (this.step === "check") await this.check(code);
      else if (this.step === "details") await this.sendOtp(code, this.input("birth").value);
      else await this.verifyAndSave();
    } catch (e) {
      const msg = errorMessage(e);
      this.say(msg, "err");
      if (/موبایل/.test(msg)) this.invalid("mobile");
      else if (/تاریخ تولد/.test(msg)) this.invalid("birth");
      else if (/کد تایید/.test(msg) && this.step === "otp") this.invalid("otp");
    } finally {
      this.busy(false);
    }
  }

  // ───────────── events ─────────────
  private wire(): void {
    this.$("go").onclick = () => void this.submit();
    this.$("close").onclick = () => this.onClose();
    this.shadow.querySelectorAll<HTMLElement>(".kinds button").forEach((b) => { b.onclick = () => this.setKind(b.dataset.k as KycKind); });
    this.$("resend").onclick = async () => {
      this.busy(true);
      try {
        await send<"otpSend">({ type: "otpSend", mobile: this.otpMobile });
        this.startCooldown();
        this.say("کد جدید ارسال شد.", "ok");
      } catch (e) {
        this.say(errorMessage(e), "err");
      } finally {
        this.busy(false);
      }
    };

    // Persian/Arabic digits are converted as you type, and the red "invalid" outline clears on edit
    for (const id of INPUT_IDS) {
      this.input(id).addEventListener("input", () => {
        const el = this.input(id);
        if (/[۰-۹٠-٩]/.test(el.value)) el.value = toLatinDigits(el.value);
        this.invalid(id, false);
      });
    }
    // editing earlier fields sends the user back to the matching step
    this.input("code").addEventListener("input", () => { this.go("check"); this.say(""); });
    for (const id of ["birth", "mobile"]) {
      this.input(id).addEventListener("input", () => { if (this.step === "otp") { this.go("details"); this.say(""); } });
    }

    for (const type of ["keydown", "keyup", "keypress"] as const) {
      // keep typing away from HubSpot hotkeys
      this.shadow.addEventListener(type, (e) => {
        e.stopPropagation();
        if (type === "keydown") {
          const key = (e as KeyboardEvent).key;
          if (key === "Enter") void this.submit();
          else if (key === "Escape") this.onClose();
        }
      });
    }
  }
}
