import { expect, test, type FrameLocator, type Page } from '@playwright/test';
import { emptyRecords, type Patient, type Records } from '../src/domain/model';

const preview = '/preview/s24-ultra.html?mockup=balanced-draft#/today';
const date = '2026-11-24';
const revision = 7100;
const trialKey = 'dentglide-balanced-draft-trial-' + revision;
const fullOpening = '08:30–09:45';
const overrideLabel = 'Bu randevu için 75 dk kullan';
const firstBackground = 'Sabah randevularını tercih ediyor.\nGirişte zili çalacak.';
const manualBackground = 'Geliş saatini önceden bildirecek.';

function patient(id: string, name: string, status: Patient['status'], length?: number): Patient {
  return { id, name, status, createdOn: '2026-10-01', email: '', phone: '', priority: 'Normal', priorityNote: '',
    nextAction: '', summary: '', ...(length === undefined ? {} : { initialNextSession: { purpose: 'Kontrol', durationMinutes: length } }) };
}

async function openToday(page: Page, { allTooLong = false, allBlocked = false, start = '08:30' } = {}) {
  const records: Records = {
    ...emptyRecords(),
    patients: [
      { ...patient('nil', 'NİL KAYA', 'Active', allTooLong ? 105 : 60), summary: firstBackground },
      patient('ada', 'ADA DENİZ', 'Active'), patient('bora', 'BORA KAYA', 'Active'),
      patient('emel', 'EMEL SU', 'Active', 105),
      patient('ceren', 'CEREN AK', 'Assigned', allTooLong ? 105 : 75), patient('derya', 'DERYA AK', 'Assigned'),
      { ...patient('blocked', 'ENGEL AK', 'Active', 45), summary: manualBackground },
      patient('assigned-blocked', 'GÜL AK', 'Assigned', 45),
      patient('passive', 'İLKE AK', 'Passive', 45), patient('scheduled', 'SELİN TAŞ', 'Active', 45),
    ],
    tasks: [{ id: 'block', patientId: 'blocked', title: 'Malzeme iste', notes: '', blocks: true, completedOn: null }],
    waits: [{ id: 'lab', patientId: 'assigned-blocked', type: 'Laboratory return', status: 'Waiting', title: 'Laboratuvar',
      startedOn: '2026-10-12', reviewOn: null, endedOn: null, blocks: true, notes: '' }],
    appointments: [{ id: 'next-booking', kind: 'Visit', patientId: 'scheduled', status: 'Scheduled', date,
      start: '09:45', end: '11:00', title: 'Kontrol', notes: '', procedure: '', exceptions: [] }],
    bookingDurations: { presets: [60, 90, 120], defaultMinutes: 90 },
    workingHours: [], hoursOverrides: [
      { date, windows: [{ start, end: '11:00' }] },
      { date: '2026-11-25', windows: [{ start: '08:30', end: '10:00' }] },
    ],
  };
  if (allBlocked) {
    records.tasks = records.patients.map(p => ({
      id: 'hold-' + p.id, patientId: p.id, title: 'Malzeme iste', notes: '', blocks: true, completedOn: null,
    }));
  }
  await page.clock.setFixedTime(new Date('2026-11-23T08:00:00+03:00'));
  await page.addInitScript(snapshot => {
    localStorage.setItem('dentglide-language', 'tr');
    sessionStorage.setItem('dentglide-phantom-phone-snapshot-v1', JSON.stringify(snapshot));
  }, { revision, records: JSON.stringify(records) });
  await page.goto(preview);
  return page.frameLocator('iframe');
}

async function openFirstOpening(phone: FrameLocator) {
  const openings = phone.locator('details.today-openings');
  await openings.locator('summary').click();
  await openings.locator('a[href*="date=' + date + '"]').click();
  return phone.getByRole('region', { name: 'Hasta önerileri' });
}

const patientChoice = (phone: FrameLocator, name: string) => phone.getByRole('button', { name: 'Hasta ' + name, exact: true });
const summary = (phone: FrameLocator) => phone.locator('#booking-slot-summary');
const trial = (page: Page): Promise<Records> => page.evaluate(key => JSON.parse(sessionStorage.getItem(key)!), trialKey);

test.describe('patient suggestions for a specific Today opening', () => {
  test.describe.configure({ timeout: 100_000 });
  test.use({ viewport: { width: 789, height: 901 }, timezoneId: 'Europe/Istanbul', actionTimeout: 17_000 });

  test('Today shows the number of eligible patients whose saved or default duration fits each opening', async ({ page }) => {
    const phone = await openToday(page);
    const openings = phone.locator('details.today-openings');
    await expect(openings.locator('summary')).toContainText('Süresi uyan 2 hasta');
    await openings.locator('summary').click();
    await expect(openings.getByRole('link', { name: /08:30–09:45/ })).toContainText('Süresi uyan 2 hasta');
    await expect(openings.getByRole('link', { name: /08:30–10:00/ })).toContainText('Süresi uyan 5 hasta');
  });

  test('blocked and booked patients cannot inflate an opening with zero fitting candidates', async ({ page }) => {
    const phone = await openToday(page, { allTooLong: true });
    const openings = phone.locator('details.today-openings');
    await expect(openings.locator('summary')).toContainText('Süresi uyan hasta yok');
    await openings.locator('summary').click();
    await expect(openings.getByRole('link', { name: /08:30–09:45/ })).toContainText('Süresi uyan hasta yok');
  });

  test('the carousel prioritizes fit, cycles between eligible patients, and keeps the independent patient search', async ({ page }) => {
    const phone = await openToday(page);
    const candidates = await openFirstOpening(phone);
    const initialUrl = page.url();
    const list = candidates.getByRole('combobox', { name: 'Listeden hasta seç' });
    const patientOptions = list.locator('option:not([disabled])');
    await expect(patientOptions).toHaveCount(6);
    const options = await patientOptions.allTextContents();
    for (const [i, name] of ['NİL KAYA', 'CEREN AK', 'ADA DENİZ', 'BORA KAYA', 'EMEL SU', 'DERYA AK'].entries()) {
      expect(options[i]).toContain(name);
    }
    await expect(patientChoice(phone, 'Hasta seçin')).toBeVisible();
    await candidates.getByRole('button', { name: 'NİL KAYA adlı hastayı seç' }).click();
    await expect(patientChoice(phone, 'NİL KAYA')).toBeVisible();
    await expect(candidates).toContainText('60 dk · Kayıtlı seans süresi');
    await expect(summary(phone)).toContainText('08:30–09:30');
    await candidates.getByRole('button', { name: 'Sonraki hasta' }).click();
    await expect(patientChoice(phone, 'CEREN AK')).toBeVisible();
    await expect(candidates).toContainText('Tam sığıyor');
    await expect(summary(phone)).toContainText(fullOpening);
    await candidates.getByRole('button', { name: 'Sonraki hasta' }).click();
    await expect(patientChoice(phone, 'ADA DENİZ')).toBeVisible();
    await expect(candidates).toContainText('90 dk · Varsayılan süre');
    await expect(candidates).toContainText('15 dk aşıyor');
    await expect(phone.getByRole('button', { name: 'Randevu oluştur', exact: true })).toBeDisabled();
    await candidates.getByRole('button', { name: 'Önceki hasta' }).click();
    await expect(patientChoice(phone, 'CEREN AK')).toBeVisible();
    await expect(summary(phone)).toContainText(fullOpening);
    await expect(page).toHaveURL(initialUrl);
    await patientChoice(phone, 'CEREN AK').click();
    const picker = phone.getByRole('dialog', { name: 'Hasta seçin' });
    for (const name of ['ENGEL AK', 'GÜL AK', 'İLKE AK', 'SELİN TAŞ']) {
      await picker.getByRole('searchbox').fill(name);
      await expect(picker.getByRole('button').filter({ hasText: name })).toBeVisible();
    }
    expect((await trial(page)).appointments).toHaveLength(1);
  });

  test('patient background follows the previewed suggestion and the manually selected patient', async ({ page }) => {
    const phone = await openToday(page);
    const candidates = await openFirstOpening(phone);
    const heading = phone.getByText('Hasta hakkında', { exact: true });
    const suggestedNote = phone.getByText(firstBackground, { exact: true });
    const manualNote = phone.getByText(manualBackground, { exact: true });
    await expect(patientChoice(phone, 'Hasta seçin')).toBeVisible();
    await expect(heading).toBeVisible();
    await expect(suggestedNote).toBeVisible();

    await candidates.getByRole('button', { name: 'Sonraki hasta' }).click();
    await expect(patientChoice(phone, 'CEREN AK')).toBeVisible();
    await expect(heading).toHaveCount(0);
    await expect(suggestedNote).toHaveCount(0);

    await patientChoice(phone, 'CEREN AK').click();
    const picker = phone.getByRole('dialog', { name: 'Hasta seçin' });
    await picker.getByRole('searchbox').fill('ENGEL AK');
    await picker.getByRole('button').filter({ hasText: 'ENGEL AK' }).click();
    await expect(patientChoice(phone, 'ENGEL AK')).toBeVisible();
    await expect(heading).toBeVisible();
    await expect(manualNote).toBeVisible();
    await expect(suggestedNote).toHaveCount(0);

    await candidates.getByRole('combobox', { name: 'Listeden hasta seç' }).selectOption('nil');
    await expect(suggestedNote).toBeVisible();
    await expect(manualNote).toHaveCount(0);
  });

  test('a manually selected patient has a background even when the opening has no suggestions', async ({ page }) => {
    const phone = await openToday(page, { allBlocked: true });
    const candidates = await openFirstOpening(phone);
    await expect(candidates).toContainText('Bu boşluk için önerilecek hasta yok.');
    await expect(phone.getByText('Hasta hakkında', { exact: true })).toHaveCount(0);
    await patientChoice(phone, 'Hasta seçin').click();
    const picker = phone.getByRole('dialog', { name: 'Hasta seçin' });
    await picker.getByRole('searchbox').fill('ENGEL AK');
    await picker.getByRole('button').filter({ hasText: 'ENGEL AK' }).click();
    await expect(patientChoice(phone, 'ENGEL AK')).toBeVisible();
    await expect(phone.getByText(manualBackground, { exact: true })).toBeVisible();
  });

  test('duration overrides reset between patients, including equal estimates and a previously selected preset', async ({ page }) => {
    const phone = await openToday(page);
    const candidates = await openFirstOpening(phone);
    const list = candidates.getByRole('combobox', { name: 'Listeden hasta seç' });
    await list.selectOption('ada');
    await phone.getByRole('button', { name: overrideLabel, exact: true }).click();
    await expect(summary(phone)).toContainText(fullOpening);
    await expect(phone.getByText('Bu randevu için 75 dk seçildi.', { exact: true })).toBeVisible();
    await expect(phone.getByRole('button', { name: '75 dk', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await candidates.getByRole('button', { name: 'Sonraki hasta' }).click();
    await expect(patientChoice(phone, 'BORA KAYA')).toBeVisible();
    await expect(phone.getByRole('button', { name: '90 dk', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(phone.getByText('Bu randevu için 75 dk seçildi.', { exact: true })).toHaveCount(0);
    await expect(phone.getByRole('button', { name: 'Randevu oluştur', exact: true })).toBeDisabled();
    await phone.getByRole('button', { name: '60 dk', exact: true }).click();
    await expect(summary(phone)).toContainText('08:30–09:30');
    await candidates.getByRole('button', { name: 'Önceki hasta' }).click();
    await expect(patientChoice(phone, 'ADA DENİZ')).toBeVisible();
    await expect(phone.getByRole('button', { name: '90 dk', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(phone.getByRole('button', { name: 'Randevu oluştur', exact: true })).toBeDisabled();
    expect((await trial(page)).appointments).toHaveLength(1);
  });

  test('Book saves a one-visit override exactly up to the neighboring appointment and preserves the longer saved estimate', async ({ page }) => {
    const phone = await openToday(page);
    const candidates = await openFirstOpening(phone);
    await candidates.getByRole('combobox', { name: 'Listeden hasta seç' }).selectOption('emel');
    await expect(patientChoice(phone, 'EMEL SU')).toBeVisible();
    await expect(phone.getByText('Kayıtlı seans süresi · 105 dk', { exact: true })).toBeVisible();
    const initial = await trial(page);
    await phone.getByRole('button', { name: overrideLabel, exact: true }).click();
    await expect(summary(phone)).toContainText(fullOpening);
    await expect(summary(phone).locator('time')).toHaveAttribute('datetime', date);
    expect(await trial(page)).toEqual(initial);
    await phone.getByRole('button', { name: 'Randevu oluştur', exact: true }).click();
    await expect(page).toHaveURL(/#\/appointments\/(?!new)[^?]+/);
    const saved = await trial(page);
    expect(saved.patients).toEqual(initial.patients);
    expect(saved.appointments).toHaveLength(2);
    expect(saved.appointments).toContainEqual(initial.appointments[0]);
    expect(saved.appointments).toContainEqual(expect.objectContaining({
      patientId: 'emel', kind: 'Visit', status: 'Scheduled', date, start: '08:30', end: '09:45', exceptions: [],
    }));
  });

  test('the exact-duration override can use an opening off the usual 15-minute grid', async ({ page }) => {
    const phone = await openToday(page, { start: '08:32' });
    const candidates = await openFirstOpening(phone);
    await candidates.getByRole('combobox', { name: 'Listeden hasta seç' }).selectOption('ada');
    await phone.getByRole('button', { name: 'Bu randevu için 73 dk kullan', exact: true }).click();
    await expect(summary(phone)).toContainText('08:32–09:45');
    await phone.getByRole('button', { name: 'Randevu oluştur', exact: true }).click();
    await expect(page).toHaveURL(/#\/appointments\/(?!new)[^?]+/);
    expect((await trial(page)).appointments).toContainEqual(expect.objectContaining({
      patientId: 'ada', date, start: '08:32', end: '09:45', exceptions: [],
    }));
  });

  test('an intervening booking invalidates the exact opening before save', async ({ page }) => {
    const phone = await openToday(page);
    const candidates = await openFirstOpening(phone);
    await candidates.getByRole('combobox', { name: 'Listeden hasta seç' }).selectOption('ada');
    await phone.getByRole('button', { name: overrideLabel, exact: true }).click();
    await expect(summary(phone)).toContainText(fullOpening);
    const newBusy: Records['appointments'][number] = { id: 'concurrent', kind: 'Block', status: 'Blocked time', date,
      patientId: null, start: '09:15', end: '09:30', title: 'Kapalı', procedure: '', notes: '', exceptions: [] };
    await page.evaluate(({ key, appointment }) => {
      const latest = JSON.parse(sessionStorage.getItem(key)!);
      latest.appointments.push(appointment);
      sessionStorage.setItem(key, JSON.stringify(latest));
    }, { key: trialKey, appointment: newBusy });
    await phone.getByRole('button', { name: 'Randevu oluştur', exact: true }).click();
    await expect(phone.getByRole('alert')).toContainText('Bu saat artık uygun değil');
    await expect(page).toHaveURL(/#\/appointments\/new/);
    const saved = await trial(page);
    expect(saved.appointments).toHaveLength(2);
    expect(saved.appointments).toContainEqual(newBusy);
    expect(saved.appointments.some(visit => visit.patientId === 'ada')).toBe(false);
  });
});
