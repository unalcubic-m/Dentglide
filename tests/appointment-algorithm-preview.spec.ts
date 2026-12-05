import { expect, test, type FrameLocator, type Page } from '@playwright/test';
import { emptyRecords, type Patient, type Records } from '../src/domain/model';

const preview = '/preview/s24-ultra.html?mockup=balanced-draft';
const settings = '/data/appointment-algorithm';
const monday = '2026-11-23';
const tuesday = '2026-11-24';
const wednesday = '2026-11-25';
const thursday = '2026-11-26';
const revision = 7001;

function patient(id: string, name: string, createdOn: string): Patient {
  return { id, name, createdOn, status: 'Active', priority: 'Normal', email: '', phone: '', priorityNote: '', summary: '', nextAction: '' };
}

async function seedTrial(page: Page, includeAssigned = false) {
  const records: Records = { ...emptyRecords(),
    patients: [patient('a', 'ADA DENİZ', '2026-10-01'), patient('b', 'BORA KAYA', '2026-11-10'),
      patient('c', 'CEREN GÜL', '2026-10-12')],
    waits: [{ id: 'reply', patientId: 'c', type: 'Patient reply', status: 'Waiting', title: 'Yanıt',
      startedOn: '2026-11-20', reviewOn: null, endedOn: null, blocks: true, notes: '' }],
    bookingDurations: { presets: [60, 90, 120], defaultMinutes: 90 },
    workingHours: [], hoursOverrides: [
      { date: monday, windows: [{ start: '09:00', end: '12:00' }, { start: '13:00', end: '14:30' }] },
      { date: tuesday, windows: [{ start: '09:15', end: '10:45' }, { start: '14:00', end: '15:30' }] },
      { date: wednesday, windows: [{ start: '11:00', end: '13:00' }] },
      { date: thursday, windows: [{ start: '09:00', end: '12:00' }, { start: '13:00', end: '14:30' }] },
    ],
  };
  if (includeAssigned) {
    records.patients.push({ ...patient('d', 'DERYA AK', '2026-11-01'), status: 'Assigned', assignedOn: '2026-10-30' });
  }
  await page.clock.setFixedTime(new Date('2026-11-23T08:00:00+03:00'));
  await page.addInitScript(snapshot => {
    localStorage.setItem('dentglide-language', 'tr');
    sessionStorage.setItem('dentglide-phantom-phone-snapshot-v1', JSON.stringify(snapshot));
  }, { revision, records: JSON.stringify(records) });
  await page.goto(preview);
  return page.frameLocator('iframe');
}

async function choosePatient(phone: FrameLocator, name: string) {
  await phone.getByRole('button', { name: /^Hasta / }).click();
  const picker = phone.getByRole('dialog', { name: 'Hasta seçin' });
  await picker.getByRole('searchbox').fill(name);
  await picker.getByRole('button').filter({ hasText: name }).click();
}

async function expectSlot(phone: FrameLocator, date: string, time: string) {
  const selected = phone.locator('#booking-slot-summary');
  await expect(selected.locator('time')).toHaveAttribute('datetime', date);
  await expect(selected).toContainText(time);
}

test.describe('Galaxy preview appointment algorithms', () => {
  test.describe.configure({ timeout: 120_000 });
  test.use({ viewport: { width: 789, height: 901 }, timezoneId: 'Europe/Istanbul', actionTimeout: 20_000 });

  test('settings expose all three methods and preserve the selected method across a reload', async ({ page }) => {
    const phone = await seedTrial(page);
    await phone.getByRole('link', { name: 'İşler', exact: true }).click();
    await phone.getByRole('link', { name: 'Ayarlar', exact: true }).click();
    await phone.getByRole('link', { name: 'Randevu algoritması', exact: true }).click();
    await expect(page).toHaveURL(/#\/data\/appointment-algorithm$/);
    await expect(phone.getByRole('heading', { name: 'Randevu algoritması', exact: true })).toBeVisible();
    for (const method of ['Dengeli taslak', 'Her zaman ilk', 'Boşluk bırakan optimum']) {
      await expect(phone.getByRole('radio', { name: method, exact: true })).toBeVisible();
    }
    await expect(phone.getByRole('radio', { name: 'Dengeli taslak', exact: true })).toBeChecked();
    await phone.getByRole('radio', { name: 'Boşluk bırakan optimum', exact: true }).check();
    await page.reload();
    await expect(phone.getByRole('radio', { name: 'Boşluk bırakan optimum', exact: true })).toBeChecked();

    await phone.getByRole('link', { name: 'Bugün', exact: true }).click();
    await phone.getByRole('link', { name: 'Yeni randevu', exact: true }).click();
    await choosePatient(phone, 'ADA DENİZ');
    await expectSlot(phone, monday, '13:00–14:30');
  });

  test('balanced Today booking recalculates after switching equal-duration patients', async ({ page }) => {
    const phone = await seedTrial(page);
    await phone.getByRole('link', { name: 'Bugün', exact: true }).click();
    await phone.getByRole('link', { name: 'Yeni randevu', exact: true }).click();
    await choosePatient(phone, 'ADA DENİZ');
    await expectSlot(phone, tuesday, '09:15–10:45');
    await choosePatient(phone, 'BORA KAYA');
    await expectSlot(phone, tuesday, '14:00–15:30');
    await choosePatient(phone, 'CEREN GÜL');
    await expect(phone.locator('#booking-slot-summary')).not.toContainText('14:00–15:30');
    await expect(phone.getByText(/Saati elle seçebilirsiniz/)).toBeVisible();
    const change = phone.getByRole('button', { name: 'Saati değiştir', exact: true });
    await change.click();
    const picker = phone.getByRole('dialog', { name: 'Saati değiştir' });
    await picker.getByText('Tarih ve saat seçin', { exact: true }).click();
    await expect(picker.getByLabel('Başlangıç saati')).toBeVisible();
  });

  test('generic profile and calendar buttons use the patient’s balanced slot', async ({ page }) => {
    const phone = await seedTrial(page);
    await page.goto(preview + '#/patients/b');
    await phone.getByRole('link', { name: 'Yeni randevu', exact: true }).click();
    await expectSlot(phone, tuesday, '14:00–15:30');

    await phone.getByRole('link', { name: 'Geri', exact: true }).click();
    await phone.getByRole('link', { name: 'Takvim', exact: true }).click();
    await phone.getByRole('link', { name: 'Yeni randevu', exact: true }).click();
    await choosePatient(phone, 'ADA DENİZ');
    await expectSlot(phone, tuesday, '09:15–10:45');
  });

  test('Planla in Atanan hastalar uses the same first-visit slot as the balanced draft', async ({ page }) => {
    const phone = await seedTrial(page, true);
    const previewLink = phone.getByRole('listitem').filter({ hasText: 'DERYA AK' }).locator('a[href*="draft=balanced"]');
    await expect(previewLink).toBeVisible();
    const draft = new URLSearchParams((await previewLink.getAttribute('href'))!.split('?')[1]);
    await expect(previewLink).toHaveAttribute('href', /patient=d/);
    await phone.getByRole('link', { name: /Atanan hastalar/ }).click();
    await phone.getByRole('link', { name: 'DERYA AK için randevu planla' }).click();
    await expect(phone.getByRole('button', { name: 'Hasta DERYA AK' })).toBeVisible();
    await expectSlot(phone, draft.get('date')!, draft.get('start') + '–' + draft.get('end'));
  });

  test('changing the duration replans a patient into a contiguous opening large enough for that visit', async ({ page }) => {
    const phone = await seedTrial(page);
    await page.goto(preview + '#/patients/a');
    await phone.getByRole('link', { name: 'Yeni randevu', exact: true }).click();
    await expectSlot(phone, tuesday, '09:15–10:45');
    await phone.getByRole('button', { name: '2 sa', exact: true }).click();
    await expectSlot(phone, wednesday, '11:00–13:00');
    await phone.getByRole('button', { name: '90 dk', exact: true }).click();
    await expectSlot(phone, tuesday, '09:15–10:45');
  });

  test('a date-only Calendar booking respects its starting date when choosing first or gap-preserving times', async ({ page }) => {
    const phone = await seedTrial(page);
    for (const [method, time] of [['Her zaman ilk', '09:00–10:30'], ['Boşluk bırakan optimum', '13:00–14:30']]) {
      await page.goto(preview + '#' + settings);
      await phone.getByRole('radio', { name: method, exact: true }).check();
      await page.goto(preview + '#/calendar?date=' + thursday);
      await phone.getByRole('link', { name: 'Yeni randevu', exact: true }).click();
      await choosePatient(phone, 'ADA DENİZ');
      await expectSlot(phone, thursday, time);
    }
  });

  test('the selected method applies to planning links and a specific calendar range preserves the chosen time', async ({ page }) => {
    const phone = await seedTrial(page);
    await page.goto(preview + '#' + settings);
    await phone.getByRole('radio', { name: 'Her zaman ilk', exact: true }).check();
    await phone.getByRole('link', { name: 'Planlama', exact: true }).click();
    const row = phone.getByRole('listitem').filter({ hasText: 'BORA KAYA' });
    await row.locator('a[href*="/appointments/new"]').click();
    await expect(phone.getByRole('button', { name: 'Hasta BORA KAYA' })).toBeVisible();
    await expectSlot(phone, monday, '09:00–10:30');

    await page.goto(preview + '#/appointments/new?from=calendar&draft=balanced&patient=b&date=2026-11-24&start=14:00&end=15:30');
    await expectSlot(phone, monday, '09:00–10:30');

    await page.goto(preview + '#/appointments/new?from=calendar&patient=b&date=2026-11-23&start=09:30&end=11:00');
    await expectSlot(phone, monday, '09:30–11:00');
    await phone.getByRole('button', { name: 'Randevu oluştur', exact: true }).click();
    await expect(page).toHaveURL(/#\/appointments\/(?!new)[^?]+/);
    const saved = await page.evaluate(key => JSON.parse(sessionStorage.getItem(key)!).appointments, 'dentglide-balanced-draft-trial-' + revision);
    expect(saved).toContainEqual(expect.objectContaining({ patientId: 'b', date: monday, start: '09:30', end: '11:00' }));
  });
});
