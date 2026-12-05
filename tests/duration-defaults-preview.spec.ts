import { expect, test, type FrameLocator, type Page } from '@playwright/test';
import { minutes } from '../src/domain/dates';
import { emptyRecords, type Patient, type Records } from '../src/domain/model';

const preview = '/preview/s24-ultra.html?mockup=balanced-draft#';
const settingsRoute = '/data/durations';
const monday = '2026-12-07';
const revision = 7150;
const trialKey = 'dentglide-balanced-draft-trial-' + revision;

function patient(id: string, name: string, status: Patient['status']): Patient {
  return { id, name, status, createdOn: '2026-10-01', phone: '', email: '', priority: 'Normal',
    priorityNote: '', nextAction: '', summary: '' };
}

function snapshot(): Records {
  const visit = { kind: 'Visit', date: '2026-11-23', status: 'Completed', start: '11:00', end: '12:00',
    title: 'Kontrol', procedure: '', notes: '' } as const;
  return {
    ...emptyRecords(),
    bookingDurations: { presets: [60, 85, 90, 120], defaultMinutes: 85 },
    patients: [
      patient('ongoing', 'ADA DENİZ', 'Active'),
      patient('first', 'BERİL AK', 'Assigned'),
      { ...patient('fixed', 'CEM SU', 'Assigned'), initialNextSession: { purpose: 'Prova', durationMinutes: 90 } },
      patient('returning', 'DERYA AK', 'Assigned'),
      patient('noted', 'EMEL AK', 'Assigned'),
      patient('long', 'FİDAN GÜL', 'Active'),
      patient('booked', 'GÜL KAYA', 'Active'),
    ],
    appointments: [
      { ...visit, id: 'past', patientId: 'returning', exceptions: [] },
      { ...visit, id: 'plan', patientId: 'long', nextSession: { purpose: 'Ölçü', durationMinutes: 125 }, exceptions: [] },
      { ...visit, id: 'booking', patientId: 'booked', status: 'Scheduled', date: monday,
        start: '09:45', end: '10:30', exceptions: [] },
    ],
    notes: [{ id: 'visit-note', patientId: 'noted', appointmentId: null, type: 'Clinical visit',
      date: '2026-11-22', title: 'İlk muayene', body: 'Tamamlandı.', nextPlan: '' }],
    hoursOverrides: [{ date: monday, windows: [{ start: '08:30', end: '11:15' }] }],
  };
}

async function openSettings(page: Page) {
  await page.clock.setFixedTime(new Date('2026-12-04T08:00:00+03:00'));
  await page.addInitScript(data => {
    localStorage.setItem('dentglide-language', 'tr');
    sessionStorage.setItem('dentglide-phantom-phone-snapshot-v1', JSON.stringify(data));
  }, { revision, records: JSON.stringify(snapshot()) });
  await page.goto(preview + settingsRoute);
  return page.frameLocator('iframe');
}

const generalInput = (phone: FrameLocator) => phone.getByRole('spinbutton', { name: 'Genel seans süresi', exact: true });
const firstInput = (phone: FrameLocator) => phone.getByRole('spinbutton', { name: 'İlk randevu süresi', exact: true });
const inheritFirst = (phone: FrameLocator) => phone.getByRole('checkbox', { name: 'Genel süreyi kullan', exact: true });
const trial = (page: Page): Promise<Records> => page.evaluate(key => JSON.parse(sessionStorage.getItem(key)!), trialKey);

async function saveSettings(phone: FrameLocator, general: number, first?: number) {
  await generalInput(phone).fill(String(general));
  await inheritFirst(phone).setChecked(first === undefined);
  if (first !== undefined) await firstInput(phone).fill(String(first));
  await phone.getByRole('button', { name: 'Süreleri kaydet', exact: true }).click();
  await expect(phone.getByText('Randevu süreleri kaydedildi.', { exact: true })).toBeVisible();
}

async function choosePatient(phone: FrameLocator, name: string) {
  await phone.getByRole('button', { name: /^Hasta / }).click();
  const picker = phone.getByRole('dialog', { name: 'Hasta seçin' });
  await picker.getByRole('searchbox').fill(name);
  await picker.getByRole('button').filter({ hasText: name }).click();
}

function draftLink(phone: FrameLocator, id: string) {
  return phone.locator('a[href*="draft=balanced"][href*="patient=' + id + '&"]');
}

test.describe('duration defaults in the phone-data preview', () => {
  test.describe.configure({ timeout: 120_000 });
  test.use({ viewport: { width: 789, height: 901 }, timezoneId: 'Europe/Istanbul' });

  test('new bookings and the balanced draft share the settings and preserve saved patient minutes', async ({ page }) => {
    const phone = await openSettings(page);
    await expect(generalInput(phone)).toHaveValue('85');
    await expect(inheritFirst(phone)).toBeChecked();
    const before = await trial(page);
    await saveSettings(phone, 120, 45);
    await page.reload();
    await expect(generalInput(phone)).toHaveValue('120');
    await expect(firstInput(phone)).toHaveValue('45');

    await page.goto(preview + '/appointments/new');
    await expect(phone.getByRole('button', { name: '2 sa', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await choosePatient(phone, 'BERİL AK');
    await expect(phone.getByRole('button', { name: '45 dk', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await choosePatient(phone, 'CEM SU');
    await expect(phone.getByRole('button', { name: '90 dk', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await choosePatient(phone, 'ADA DENİZ');
    await expect(phone.getByRole('button', { name: '2 sa', exact: true })).toHaveAttribute('aria-pressed', 'true');

    await page.goto(preview + '/planning');
    for (const [id, duration] of [['ongoing', 120], ['first', 45], ['fixed', 90],
      ['returning', 120], ['noted', 120], ['long', 125]] as const) {
      const link = draftLink(phone, id);
      await expect(link).toContainText(duration + ' dk');
      const params = new URLSearchParams((await link.getAttribute('href'))!.split('?')[1]);
      expect(minutes(params.get('end')!) - minutes(params.get('start')!)).toBe(duration);
    }
    const after = await trial(page);
    expect(after.patients).toEqual(before.patients);
    expect(after.appointments).toEqual(before.appointments);
    expect(after.bookingDurations?.presets).toEqual(before.bookingDurations?.presets);
  });

  test('the 75-minute opening and shorter openings use the same estimates, with an exact one-visit override', async ({ page }) => {
    const phone = await openSettings(page);
    await saveSettings(phone, 120, 45);
    await page.goto(preview + '/today');
    const openings = phone.locator('details.today-openings');
    await openings.locator('summary').click();
    const morning = openings.getByRole('link', { name: /08:30–09:45/ });
    await expect(morning).toContainText('Süresi uyan 1 hasta');
    await expect(openings.getByRole('link', { name: /10:30–11:15/ })).toContainText('Süresi uyan 1 hasta');
    await morning.click();
    const suggestions = phone.getByRole('region', { name: 'Hasta önerileri' });
    const list = suggestions.getByRole('combobox', { name: 'Listeden hasta seç' });
    await list.selectOption('first');
    await expect(suggestions).toContainText('45 dk');
    await expect(phone.locator('#booking-slot-summary')).toContainText('08:30–09:15');
    await list.selectOption('fixed');
    await expect(suggestions).toContainText('90 dk · Kayıtlı seans süresi');
    await expect(suggestions).toContainText('15 dk aşıyor');
    const before = await trial(page);
    await phone.getByRole('button', { name: 'Bu randevu için 75 dk kullan', exact: true }).click();
    await phone.getByRole('button', { name: 'Randevu oluştur', exact: true }).click();
    await expect(page).toHaveURL(/#\/appointments\/(?!new)/);
    const after = await trial(page);
    expect(after.appointments).toEqual(expect.arrayContaining(before.appointments));
    expect(after.appointments).toContainEqual(expect.objectContaining({ patientId: 'fixed', date: monday, start: '08:30', end: '09:45' }));
    expect(after.patients.find(item => item.id === 'fixed')?.initialNextSession)
      .toEqual({ purpose: 'Prova', durationMinutes: 90 });
  });

  test('new inherited session plans follow later settings while old saved estimates keep their exact value', async ({ page }) => {
    const phone = await openSettings(page);
    await saveSettings(phone, 105, 45);
    await page.goto(preview + '/patients/first/next-session?from=patient');
    await expect(phone.getByRole('checkbox', { name: /Varsayılan süreyi kullan/ })).toBeChecked();
    await phone.getByLabel('Seansın amacı').fill('İlk kontrol');
    await phone.getByRole('button', { name: 'Kaydet', exact: true }).click();
    await expect(phone.locator('.patient-profile-next-steps')).toContainText('İlk kontrol · 45 dk');
    await page.goto(preview + settingsRoute);
    await saveSettings(phone, 65);
    await page.goto(preview + '/patients/first');
    await expect(phone.locator('.patient-profile-next-steps')).toContainText('İlk kontrol · 65 dk');
    await page.goto(preview + '/patients/fixed/next-session?from=patient');
    await expect(phone.getByRole('checkbox', { name: /Varsayılan süreyi kullan/ })).not.toBeChecked();
    await expect(phone.getByRole('button', { name: '90 dk', exact: true })).toHaveAttribute('aria-pressed', 'true');
    const saved = await trial(page);
    expect(saved.patients.find(p => p.id === 'fixed')?.initialNextSession).toEqual({ purpose: 'Prova', durationMinutes: 90 });
    expect(saved.appointments.find(appt => appt.id === 'plan')).toMatchObject({
      nextSession: { purpose: 'Ölçü', durationMinutes: 125 },
    });
  });

  test('removing a quick button preserves the general default, and closures use their own duration', async ({ page }) => {
    const phone = await openSettings(page);
    await phone.getByText('Hızlı süreler', { exact: true }).click();
    await phone.getByRole('button', { name: '85 dk süresini kaldır' }).click();
    await phone.getByText('Kapalı zaman', { exact: true }).click();
    await phone.getByRole('spinbutton', { name: 'Kapalı zaman süresi' }).fill('50');
    await phone.getByRole('button', { name: 'Süreleri kaydet', exact: true }).click();
    await expect(phone.getByText('Randevu süreleri kaydedildi.', { exact: true })).toBeVisible();
    await page.reload();
    await expect(generalInput(phone)).toHaveValue('85');
    expect((await trial(page)).bookingDurations?.presets).toEqual([60, 90, 120]);
    await page.goto(preview + '/appointments/new?kind=block');
    await expect(phone.getByLabel('Başlangıç saati', { exact: true })).toHaveValue('09:00');
    await expect(phone.getByLabel('Bitiş saati', { exact: true })).toHaveValue('09:50');
  });
});
