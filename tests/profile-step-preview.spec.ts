import { expect, test, type FrameLocator, type Page } from '@playwright/test';
import { emptyRecords, type Patient, type Records } from '../src/domain/model';

const shell = '/preview/s24-ultra.html?mockup=balanced-draft#';
const revision = 7131;
const trialKey = 'dentglide-balanced-draft-trial-' + revision;
const original = { purpose: 'Planlanan işlem', durationMinutes: 180 };
const assignedOrder = ['ZEYNEP DENİZ', 'BİLGE SU', 'CEREN AK', 'ADA DENİZ'];

function patient(id: string, name: string, status: Patient['status'], assignedOn?: string): Patient {
  return { id, name, status, assignedOn, createdOn: '2026-10-01', email: '', phone: '',
    priority: 'Normal', priorityNote: '', nextAction: '', summary: '' };
}

function records(): Records {
  return {
    ...emptyRecords(),
    patients: [
      patient('booked', 'DEFNE IŞIK', 'Active'), patient('ready', 'DENİZ AY', 'Active'),
      patient('blocked', 'ECE SU', 'Active'), patient('passive', 'İPEK AK', 'Passive'),
      patient('undated', 'ADA DENİZ', 'Assigned'), patient('recent', 'CEREN AK', 'Assigned', '2026-11-19'),
      { ...patient('with-plan', 'BİLGE SU', 'Assigned', '2026-10-12'), initialNextSession: original },
      patient('first', 'ZEYNEP DENİZ', 'Assigned', '2026-10-02'),
    ],
    appointments: [
      { id: 'previous', kind: 'Visit', patientId: 'booked', date: '2026-11-20', start: '11:00', end: '12:00',
        status: 'Completed', procedure: '', title: 'Ölçü', notes: '', exceptions: [], nextSession: original },
      { id: 'reserved', kind: 'Visit', patientId: 'booked', date: '2026-12-08', start: '13:00', end: '16:00',
        status: 'Scheduled', procedure: 'Kontrol', title: 'Kayıtlı seans', notes: 'Randevu kaydı', exceptions: [] },
    ],
    tasks: ['blocked', 'first'].map(id => ({ id: 'task-' + id, patientId: id, title: 'Malzeme iste',
      notes: '', blocks: true, completedOn: null })),
  };
}

async function openPhone(page: Page, route: string, data = records()) {
  await page.clock.setFixedTime(new Date('2026-12-04T08:00:00+03:00'));
  await page.addInitScript(snapshot => {
    localStorage.setItem('dentglide-language', 'tr');
    sessionStorage.setItem('dentglide-phantom-phone-snapshot-v1', JSON.stringify(snapshot));
  }, { revision, records: JSON.stringify(data) });
  await page.goto(shell + route);
  return page.frameLocator('iframe');
}

const trial = (page: Page): Promise<Records> => page.evaluate(key => JSON.parse(sessionStorage.getItem(key)!), trialKey);
const nextSteps = (phone: FrameLocator) => phone.locator('.patient-profile-next-steps');
const queueNames = (phone: FrameLocator) => phone.getByRole('list', { name: 'Atanan hastalar' }).locator('strong');

test.describe('next steps in the phone-data mockup', () => {
  test.use({ viewport: { width: 789, height: 901 }, timezoneId: 'Europe/Istanbul' });

  test('the completion prompt inherits the general duration for the next session', async ({ page }) => {
    const data = records();
    data.bookingDurations = { defaultMinutes: 105, firstVisitMinutes: 45, presets: [45, 105] };
    const visit = data.appointments.find(item => item.id === 'reserved')!;
    visit.date = '2026-12-04';
    visit.start = '07:00';
    visit.end = '07:45';
    const phone = await openPhone(page, '/appointments/reserved', data);
    await phone.getByRole('button', { name: 'Tamamlandı', exact: true }).click();
    const prompt = phone.getByRole('dialog', { name: 'Sonraki seans' });
    await expect(prompt.getByRole('checkbox', { name: /Varsayılan süreyi kullan.*105 dk/ })).toBeChecked();
    await prompt.getByLabel('Seansın amacı').fill('İkinci prova');
    await prompt.getByRole('button', { name: 'Kaydet', exact: true }).click();
    await expect(prompt).not.toBeVisible();
    expect((await trial(page)).appointments.find(item => item.id === 'reserved')).toMatchObject({
      status: 'Completed', start: '07:00', end: '07:45',
      nextSession: { purpose: 'İkinci prova', durationMinutes: 105, usesDefault: true },
    });
  });

  test('editing a booked patient’s next step preserves the entire scheduled appointment', async ({ page }) => {
    const phone = await openPhone(page, '/patients/booked');
    const edit = nextSteps(phone).getByRole('link', { name: /Planlanan işlem · 180 dk.*Düzenle/ });
    await expect(edit).toBeVisible();
    const before = await trial(page);
    await edit.click();
    await expect(phone.getByLabel('Seansın amacı')).toHaveValue(original.purpose);
    await expect(phone.getByText('Randevu saatini değiştirmek için randevu kaydını ayrıca düzenleyin.')).toBeVisible();
    await phone.getByLabel('Seansın amacı').fill('Prova');
    await phone.getByRole('button', { name: '90 dk', exact: true }).click();
    await phone.getByRole('button', { name: 'Kaydet', exact: true }).click();
    await expect(nextSteps(phone).getByRole('link', { name: /Prova · 90 dk.*Düzenle/ })).toBeVisible();
    await page.reload();
    await expect(nextSteps(phone)).toContainText('Prova · 90 dk');
    const expected = before.appointments.map(item => item.id === 'previous'
      ? { ...item, nextSession: { purpose: 'Prova', durationMinutes: 90 } } : item);
    expect(await trial(page)).toEqual({ ...before, appointments: expected });
    await phone.getByRole('link', { name: /Kayıtlı seans/ }).click();
    await expect(page).toHaveURL(/#\/appointments\/reserved/);
  });

  test('recording a first step from the Atanan queue keeps the patient assigned and in the same position', async ({ page }) => {
    const phone = await openPhone(page, '/planning?view=assigned');
    await expect(queueNames(phone)).toHaveText(assignedOrder);
    const before = await trial(page);
    await phone.getByRole('link', { name: /^ZEYNEP DENİZ Atanma tarihi/ }).click();
    await phone.getByRole('link', { name: 'Hasta profili' }).click();
    const profileFromQueue = /#\/patients\/first\?from=assigned&view=profile$/;
    await expect(page).toHaveURL(profileFromQueue);
    await nextSteps(phone).getByRole('link', { name: /Sonraki adım ekle/ }).click();
    await expect(phone.getByLabel('Seansın amacı')).toBeEmpty();
    await phone.getByLabel('Seansın amacı').fill('İlk görüşme');
    await phone.getByRole('button', { name: '60 dk', exact: true }).click();
    await phone.getByRole('button', { name: 'Kaydet', exact: true }).click();
    await expect(nextSteps(phone).getByRole('link', { name: /İlk görüşme · 60 dk.*Düzenle/ })).toBeVisible();
    await expect(page).toHaveURL(profileFromQueue);
    await nextSteps(phone).getByRole('link', { name: /İlk görüşme · 60 dk.*Düzenle/ }).click();
    await phone.getByLabel('Seansın amacı').fill('Kaydedilmemiş değişiklik');
    await phone.getByRole('button', { name: 'Vazgeç', exact: true }).click();
    await expect(page).toHaveURL(profileFromQueue);
    const patients = before.patients.map(item => item.id === 'first'
      ? { ...item, initialNextSession: { purpose: 'İlk görüşme', durationMinutes: 60 } } : item);
    expect(await trial(page)).toEqual({ ...before, patients });
    await phone.getByRole('link', { name: 'Geri', exact: true }).click();
    await expect(phone.getByRole('link', { name: 'Hasta profili' })).toBeVisible();
    await phone.getByRole('link', { name: 'Geri', exact: true }).click();
    await expect(queueNames(phone)).toHaveText(assignedOrder);
  });

  test('the Planlama checklist groups and orders missing steps and updates after entering the first assigned step', async ({ page }) => {
    const phone = await openPhone(page, '/planning');
    await phone.getByRole('button', { name: 'Sonraki seans bilgisi eksik hastalar' }).click();
    const active = phone.getByRole('list', { name: 'Aktif · Randevuya hazır', exact: true });
    const assigned = phone.getByRole('list', { name: 'Atanan', exact: true });
    await expect(active.locator('strong')).toHaveText(['DENİZ AY']);
    await expect(assigned.locator('strong')).toHaveText(['ZEYNEP DENİZ', 'CEREN AK', 'ADA DENİZ']);
    await expect(phone.getByRole('status').filter({ hasText: /5 hasta/ })).toBeVisible();
    await assigned.getByRole('link', { name: /^ZEYNEP DENİZ/ }).click();
    await phone.getByLabel('Seansın amacı').fill('İlk kontrol');
    await phone.getByRole('button', { name: 'Kaydet', exact: true }).click();
    await expect(page).toHaveURL(/#\/planning\?view=missing-next-session$/);
    await expect(assigned.locator('strong')).toHaveText(['CEREN AK', 'ADA DENİZ']);
    await expect(phone.getByRole('status').filter({ hasText: /4 hasta/ })).toBeVisible();
    expect((await trial(page)).patients.find(item => item.id === 'first')).toMatchObject({
      status: 'Assigned', assignedOn: '2026-10-02', initialNextSession: { purpose: 'İlk kontrol', durationMinutes: 90 },
    });
    await page.goto(shell + '/planning?view=assigned');
    await expect(queueNames(phone)).toHaveText(assignedOrder);
  });

  test('blocked patients have one checklist row with their open reasons and patient replies are folded last', async ({ page }) => {
    const data = records();
    data.patients.push(patient('reply', 'LEYLA AY', 'Active'),
      { ...patient('planned', 'DURU GÜL', 'Active'), initialNextSession: original });
    const completedVisit = data.appointments.find(item => item.id === 'previous');
    if (completedVisit?.kind === 'Visit') delete completedVisit.nextSession;
    const wait = (id: string, patientId: string, type: Records['waits'][number]['type'], title: string): Records['waits'][number] => ({
      id, patientId, type, title, status: 'Waiting', startedOn: '2026-12-01',
      endedOn: null, reviewOn: null, blocks: true, notes: '',
    });
    data.waits = [
      wait('lab', 'blocked', 'Laboratory return', 'Altyapı provası'),
      wait('consult', 'blocked', 'Consultation', 'Cerrahi görüş'),
      wait('reply', 'reply', 'Patient reply', 'Telefonla dönüş'),
      wait('assigned-reply', 'undated', 'Patient reply', 'İlk görüşme için dönüş'),
      wait('booked-lab', 'booked', 'Laboratory return', 'Kayıtlı randevulu hasta'),
      wait('planned-lab', 'planned', 'Laboratory return', 'Seansı bilinen hasta'),
      wait('passive-lab', 'passive', 'Laboratory return', 'Pasif hasta'),
      { ...wait('resolved', 'ready', 'Consultation', 'Yanıt geldi'), status: 'Resolved', endedOn: '2026-12-03' },
      { ...wait('nonblocking', 'ready', 'Other', 'Bilgi amaçlı takip'), blocks: false },
    ];
    data.tasks.push(
      { ...data.tasks[0], id: 'reply-task', patientId: 'reply', title: 'Parça sipariş et' },
      { ...data.tasks[0], id: 'completed-task', patientId: 'ready', title: 'Tamamlanan iş', completedOn: '2026-12-03' },
    );
    const checklist = '/planning?view=missing-next-session';
    const phone = await openPhone(page, checklist, data);
    const main = phone.getByRole('main');
    const replySection = main.locator('details').filter({ has: phone.locator('summary').filter({ hasText: 'Hasta yanıtı' }) });
    await expect(main.getByRole('status')).toHaveText(/6 hasta/);
    await expect(main.getByRole('list', { name: 'Aktif · Randevuya hazır', exact: true }).locator('strong')).toHaveText(['DENİZ AY']);
    await expect(main.getByRole('link', { name: /^ZEYNEP DENİZ/ })).toContainText(/Görev.*Malzeme iste/);
    const blocked = main.getByRole('link', { name: /^ECE SU/ });
    await expect(blocked).toHaveCount(1);
    await expect(blocked).toContainText(/Laboratuvar.*Altyapı provası/);
    await expect(blocked).toContainText(/Konsültasyon.*Cerrahi görüş/);
    await expect(blocked).toContainText(/Görev.*Malzeme iste/);
    await expect(main.getByText(/Yanıt geldi|Tamamlanan iş|Bilgi amaçlı takip/)).toHaveCount(0);
    await expect(main.getByRole('link', { name: /DEFNE IŞIK|DURU GÜL|İPEK AK/ })).toHaveCount(0);
    await expect(replySection.locator('summary')).toContainText('2');
    await expect(replySection).not.toHaveAttribute('open', '');
    await expect(main.getByRole('link', { name: /^LEYLA AY/ })).toHaveCount(0);
    await expect(main.getByRole('link', { name: /^ADA DENİZ/ })).toHaveCount(0);
    await replySection.locator('summary').click();
    const reply = main.getByRole('link', { name: /^LEYLA AY/ });
    await expect(reply).toHaveCount(1);
    await expect(reply).toContainText(/Hasta yanıtı.*Telefonla dönüş/);
    await expect(reply).toContainText(/Görev.*Parça sipariş et/);
    const assignedReply = main.getByRole('link', { name: /^ADA DENİZ/ });
    await expect(assignedReply).toHaveCount(1);
    await expect(assignedReply).toContainText(/Hasta yanıtı.*İlk görüşme için dönüş/);
    const listOrder = await main.getByRole('list', { name: /Aktif|Atanan|Hasta yanıtı/ })
      .evaluateAll(nodes => nodes.map(node => node.getAttribute('aria-label')));
    expect(listOrder).toEqual(['Aktif · Randevuya hazır', 'Aktif · Beklemede', 'Atanan', 'Hasta yanıtı bekleyen']);

    const before = await trial(page);
    await blocked.click();
    await phone.getByLabel('Seansın amacı').fill('Üst yapı kontrolü');
    await phone.getByRole('button', { name: 'Kaydet', exact: true }).click();
    await expect(page).toHaveURL(/#\/planning\?view=missing-next-session$/);
    await expect(main.getByRole('status')).toHaveText(/5 hasta/);
    await expect(blocked).toHaveCount(0);
    const after = await trial(page);
    expect(after.waits).toEqual(before.waits);
    expect(after.tasks).toEqual(before.tasks);
    expect(after.appointments).toEqual(before.appointments);
    expect(after.patients.find(item => item.id === 'blocked')).toMatchObject({ status: 'Active', initialNextSession: { purpose: 'Üst yapı kontrolü' } });
  });
});
