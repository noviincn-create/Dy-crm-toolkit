/** Turns Zohal inquiry results into HubSpot property payloads. */
import { HS_PROP } from "../shared/config";
import { pad } from "../shared/text";
import { parseJalali } from "../shared/jalali";
import { zohal } from "./background-client";
import { compact, type Payload } from "./helpers";

const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);

export const SALUTATION = { male: "جناب آقای", female: "سرکار خانم" } as const;

/** Zohal gender: 1 = man, 0 = woman. Never guesses when the value is missing or unknown. */
export function salutationFor(raw: unknown): string {
  const v = raw === null || raw === undefined ? "" : String(raw).trim().toLowerCase();
  if (v === "1" || v === "true" || v === "male") return SALUTATION.male;
  if (v === "0" || v === "false" || v === "female") return SALUTATION.female;
  throw new Error(`جنسیت نامعتبر یا نامشخص از زحل دریافت شد (${String(raw)}).`);
}

export async function personPayload(code: string, birthRaw: string): Promise<Payload> {
  const b = parseJalali(birthRaw);
  if (!b) throw new Error("تاریخ تولد معتبر نیست (مثال: 1377/06/30).");

  const jalali = `${b.jy}/${pad(b.jm)}/${pad(b.jd)}`;
  const p = await zohal("national_identity_inquiry", { national_code: code, birth_date: jalali, gender: true });
  if (!p.matched) throw new Error("کد ملی و تاریخ تولد با هم مطابقت ندارند.");

  return compact({
    salutation: salutationFor(p.gender),
    firstname: p.first_name,
    lastname: p.last_name,
    [HS_PROP.fatherName]: p.father_name,
    [HS_PROP.nationalCode]: code,
    [HS_PROP.birthDate]: jalali,
  });
}

export async function companyPayload(code: string): Promise<Payload> {
  const c = await zohal("company_inquiry", { national_id: code });
  if (!c.name) throw new Error("نام شرکت در پاسخ زحل وجود ندارد.");

  const notes: Array<[string, unknown]> = [
    ["نوع شرکت", c.company_type],
    ["شماره ثبت", c.register_number],
    ["تاریخ ثبت", c.register_date],
    ["تاریخ پایان فعالیت", c.activity_end_date],
    ["فکس", c.fax_number],
    ["ایمیل", c.email_address],
  ];
  return compact({
    name: c.name,
    [HS_PROP.nationalId]: code,
    address: str(c.address)?.slice(0, 250),
    zip: c.postal_code,
    phone: c.phone_number,
    description: notes.filter(([, v]) => v).map(([k, v]) => `${k}: ${String(v)}`).join("\n"),
  });
}
