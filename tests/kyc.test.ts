// KYC flow (jsdom): floating button -> dialog; check -> details -> OTP -> HubSpot contact created + welcome SMS,
// duplicate guards and the update-by-mobile flow. chrome.runtime.sendMessage is mocked.
// Usage: tsx tests/kyc.test.ts dist/content/kyc.js
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

const CODE = fs.readFileSync(process.argv[2] || 'dist/content/kyc.js', 'utf8');
let fails = 0;
const ok = (c: boolean, m: string) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (f: () => any, ms = 4000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = f(); if (v) return v; await sleep(20); } return null; };

const nine = '049937089';
const r = [...nine].reduce((s, d, i) => s + Number(d) * (10 - i), 0) % 11;
const CODE10 = nine + (r < 2 ? r : 11 - r);

function boot(handlers: Record<string, (m: any) => any>) {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://app.hubspot.com/contacts/1234/objects/0-1/views/all/list', runScripts: 'outside-only', pretendToBeVisual: true });
  const w: any = dom.window;
  const sent: any[] = [];
  w.chrome = { runtime: { sendMessage: async (m: any) => { sent.push(m); const h = handlers[m.type]; return h ? h(m) : {}; } } };
  w.eval(CODE);
  return { w, sent };
}
const base = {
  zohal: () => ({ status: 200, json: { result: 1, response_body: { data: { matched: true, first_name: 'علی', last_name: 'رضایی', father_name: 'حسن', gender: true } } } }),
  hsFindByCode: () => ({ found: null }),
  hsFindMobile: () => ({ found: null }),
  hsNameTaken: () => ({ found: null }),
  hsSave: (m: any) => ({ id: m.id ?? '77', url: 'https://app.hubspot.com/contacts/1234/record/0-1/' + (m.id ?? '77'), created: !m.id }),
};

async function open(w: any) {
  const fab = await waitFor(() => w.document.getElementById('kyc-fab'));
  const dialog = w.document.getElementById('kyc-dialog');
  const host = dialog?.querySelector('#kyc-root');
  const $ = (id: string) => host.shadowRoot.getElementById(id);
  const type = (id: string, v: string) => { const el = $(id) as HTMLInputElement; el.value = v; el.dispatchEvent(new w.Event('input', { bubbles: true })); };
  return { fab, dialog, host, $, type };
}

(async () => {
  // ── new contact ──
  {
    const { w, sent } = boot(base);
    const { fab, dialog, $, type } = await open(w);
    ok(!!fab && dialog.hidden, 'floating button mounted, dialog hidden');
    fab.click();
    ok(!dialog.hidden, 'button opens the dialog');

    type('code', '1111111111'); $('go')!.click();
    ok(/معتبر نیست/.test($('msg')!.textContent || ''), 'invalid national code rejected');

    type('code', CODE10); $('go')!.click();
    ok(!!(await waitFor(() => !($('birthRow') as HTMLElement).hidden)), 'check -> details step');
    ok(sent.some((m) => m.type === 'hsFindByCode' && m.kind === 'person' && m.code === CODE10), 'HubSpot searched by national code');

    type('birth', '۱۳۷۷/۰۶/۳۰'); type('mobile', '۰۹۱۲۱۲۳۴۵۶۷'); $('go')!.click();
    ok(!!(await waitFor(() => !($('otpRow') as HTMLElement).hidden)), 'details -> OTP step');
    const z = sent.find((m) => m.type === 'zohal');
    ok(z && z.body.national_code === CODE10 && z.body.birth_date === '1377/06/30', 'Zohal called with Latin digits and padded Jalali date');
    ok(sent.some((m) => m.type === 'hsFindMobile' && m.mobile === '9121234567') && sent.some((m) => m.type === 'hsNameTaken'), 'mobile + name duplicate guards ran before the SMS');
    ok(sent.some((m) => m.type === 'otpSend' && m.mobile === '9121234567'), 'OTP requested');

    type('otp', '123456'); $('go')!.click();
    const save = await waitFor(() => sent.find((m) => m.type === 'hsSave'));
    ok(save && !save.id && save.kind === 'person', 'contact created (no id)');
    ok(save.props.firstname === 'علی' && save.props.lastname === 'رضایی' && save.props.salutation === 'جناب آقای' && save.props.national_code === CODE10
      && save.props.birth_date_fa === '1377/06/30' && save.props.father_name === 'حسن' && save.props.mobilephone === '09121234567', 'HubSpot properties from Zohal data');
    ok(!!(await waitFor(() => sent.find((m) => m.type === 'welcome' && m.firstname === 'علی'))), 'welcome SMS sent after creation');
    ok(!!(await waitFor(() => /ایجاد شد/.test($('msg')!.textContent || ''))) && !!$('msg')!.querySelector('a[href*="record/0-1/77"]'), 'success message with record link');
  }

  // ── duplicate by national code ──
  {
    const { w, sent } = boot({ ...base, hsFindByCode: () => ({ found: { id: '5', name: 'قدیمی', url: 'https://app.hubspot.com/contacts/1234/record/0-1/5', props: {} } }) });
    const { fab, $, type } = await open(w);
    fab.click(); type('code', CODE10); $('go')!.click();
    ok(!!(await waitFor(() => /از قبل وجود دارد/.test($('msg')!.textContent || ''))) && ($('birthRow') as HTMLElement).hidden, 'existing national code: stops with link');
    ok(!sent.some((m) => m.type === 'zohal' || m.type === 'otpSend'), 'no Zohal / SMS cost for an existing contact');
  }

  // ── mobile owned by another national code ──
  {
    const { w, sent } = boot({ ...base, hsFindMobile: () => ({ found: { id: '9', name: 'دیگری', url: 'u', props: { national_code: '0000000000' } } }) });
    const { fab, $, type } = await open(w);
    fab.click(); type('code', CODE10); $('go')!.click(); await waitFor(() => !($('birthRow') as HTMLElement).hidden);
    type('birth', '1377/06/30'); type('mobile', '09121234567'); $('go')!.click();
    ok(!!(await waitFor(() => /کد ملی دیگری/.test($('msg')!.textContent || ''))) && !sent.some((m) => m.type === 'otpSend'), 'mobile of a different person: blocked before SMS');
  }

  // ── mobile owned by the same person -> update, keep filled fields ──
  {
    const { w, sent } = boot({ ...base, hsFindMobile: () => ({ found: { id: '9', name: 'علی قدیمی', url: 'https://app.hubspot.com/contacts/1234/record/0-1/9', props: { father_name: 'قبلی' } } }) });
    const { fab, $, type } = await open(w);
    fab.click(); type('code', CODE10); $('go')!.click(); await waitFor(() => !($('birthRow') as HTMLElement).hidden);
    type('birth', '1377/06/30'); type('mobile', '09121234567'); $('go')!.click(); await waitFor(() => !($('otpRow') as HTMLElement).hidden);
    ok(!sent.some((m) => m.type === 'hsNameTaken'), 'name guard skipped when updating');
    type('otp', '123456'); $('go')!.click();
    const save = await waitFor(() => sent.find((m) => m.type === 'hsSave'));
    ok(save && save.id === '9' && save.props.firstname === 'علی' && !('father_name' in save.props) && save.props.national_code === CODE10, 'existing contact updated; filled father_name kept');
    ok(!sent.some((m) => m.type === 'welcome'), 'no welcome SMS on update');
  }

  // ── company ──
  {
    const { w, sent } = boot({ ...base, zohal: () => ({ status: 200, json: { result: 1, response_body: { data: { name: 'نوین نت', address: 'مشهد', postal_code: '9189936636', company_type: 'سهامی خاص' } } } }) });
    const { fab, host, $, type } = await open(w);
    fab.click();
    (host.shadowRoot.querySelector('.kinds button[data-k="company"]') as HTMLElement).click();
    type('code', '14001234567'); $('go')!.click();
    const save = await waitFor(() => sent.find((m) => m.type === 'hsSave'));
    ok(save && save.kind === 'company' && save.props.name === 'نوین نت' && save.props.national_id === '14001234567' && /سهامی خاص/.test(save.props.description), 'company created from Zohal data');
  }

  console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
  process.exit(fails ? 1 : 0);
})();
