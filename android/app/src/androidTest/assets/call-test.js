// Loaded only by PatientCallBookingTest, on a fresh test origin in Android System WebView.
(() => {
  const read = () => JSON.parse(callTest.read());
  const records = () => JSON.parse(read().records);
  const assignedTrial = new URLSearchParams(location.search).has('assigned');
  function futureDate(days) {
    const date = new Date();
    date.setDate(date.getDate() + days);
    return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
  }
  if (!read()) {
    const sample = { version: 1, patients: [{
      id: 'trial-patient', name: 'SAMPLE ONLY', status: 'Active', email: '', phone: '', priority: 'Normal',
      priorityNote: '', createdOn: '2020-01-01', confirmedTreatmentStartOn: '2020-01-01', summary: '', nextAction: '',
      initialNextSession: { purpose: 'Trial visit', durationMinutes: 30 },
    }], appointments: [], treatments: [], waits: [], alerts: [], notes: [], tasks: [], timeOff: [],
    workingHours: Array.from({ length: 7 }, (_, day) => ({ day, start: '09:00', end: '17:00' })) };
    if (assignedTrial) {
      const template = sample.patients[0];
      sample.patients = ['ADA', 'BEA', 'CY'].map((name, i) => ({
        ...template, name, id: name.toLowerCase(), status: i === 2 ? 'Assigned' : 'Active',
        assignedOn: i === 2 ? '2020-01-03' : undefined, confirmedTreatmentStartOn: '2020-01-0' + (i + 1),
      }));
      sample.workingHours = [];
      sample.hoursOverrides = [1, 2].map(days => ({ date: futureDate(days), windows: [{ start: '09:00', end: '10:00' }] }));
    }
    // Start with a version-1 snapshot that predates patient availability.
    callTest.write(0, JSON.stringify(sample));
  }
  localStorage.setItem('dentglide-language', 'en');
  const methods = (...names) => names.map(name => ({name, rtype: 'promise'}));
  const listener = { name: 'addListener', rtype: 'callback' };
  window.androidBridge = {};
  window.Capacitor = {
    PluginHeaders: [
      {name: 'DentglideRecords', methods: methods('configuration', 'inspectFolder', 'readRecords', 'writeRecords')},
      {name: 'DentglideCalendar', methods: [...methods('requestAccess', 'events', 'publishingSettings', 'removeListener'), listener]},
      {name: 'App', methods: [...methods('getLaunchUrl', 'removeListener'), listener]},
    ],
    nativeCallback: async () => 'test-listener',
    nativePromise: async (_plugin, method, options) => {
      switch (method) {
        case 'configuration': return {folder: 'trial', legacy: false};
        case 'inspectFolder': return {name: 'Fictional trial', records: read().records};
        case 'readRecords': return read();
        case 'writeRecords': callTest.write(options.revision, options.records); return;
        case 'requestAccess': case 'events': return {access: 'granted', events: []};
        case 'publishingSettings': return {enabled: false};
        case 'getLaunchUrl': case 'removeListener': return;
        default: throw new Error('Unexpected test bridge call: ' + method);
      }
    },
  };

  const until = async (label, check) => {
    const end = Date.now() + 15000;
    do {
      const value = check();
      if (value) return value;
      await new Promise(resolve => setTimeout(resolve, 100));
    } while (Date.now() < end);
    throw new Error(label + ': ' + document.body.innerText.slice(-750));
  };
  const button = label => Array.from(document.querySelectorAll('button')).find(b => !b.disabled && b.textContent.trim() === label);
  const nextDay = () => document.querySelector('.patient-time-navigation button:last-of-type[data-impact]');
  const previousDay = () => document.querySelector('.patient-time-navigation button:first-of-type[data-impact]');
  const selected = () => document.querySelector('#booking-slot-summary')?.innerText;
  const click = async (label, get) => (await until(label, get)).click();

  async function exerciseCalendarOpening() {
    const date = futureDate(1);
    location.hash = '/calendar?date=' + date;
    const column = await until('Open tomorrow in the calendar', () => document.querySelector('[data-date="' + date + '"] .calendar-column-times'));
    const rect = column.getBoundingClientRect();
    if (!rect.height) throw new Error('Calendar column has no touch area');
    const point = new Touch({ identifier: 1, target: column, clientX: rect.x + rect.width / 2, clientY: rect.y + rect.height / 2 });
    function dispatch(type, touches) {
      column.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, changedTouches: [point], touches }));
    }
    dispatch('touchstart', [point]);
    await until('Select an opening by holding the calendar', () => column.querySelector('.calendar-selected-range'));
    dispatch('touchend', []);
    await click('Choose new appointment for the opening', () => document.querySelector('.calendar-range-actions[open] a[href*="opening=1"]'));
    await until('Show the opening and its eligible patient', () => button('Save appointment') && document.querySelector('.opening-call-person')?.textContent.includes('SAMPLE ONLY'));
    if (read().revision !== 1) throw new Error('Opening a calendar call wrote to the database');
    callTest.finish('ok');
  }

  async function exerciseAssignedOffer() {
    await click('Open tomorrow’s one-hour gap', () => document.querySelector('details.today-openings a[href*="date=' + futureDate(1) + '"]'));
    async function activeDraftDates() {
      const draft = await until('Open the recalculated draft', () => document.querySelector('details.opening-call-draft'));
      draft.open = true;
      return until('Read both active draft dates', () => {
        const rows = Array.from(draft.querySelectorAll('.small-row')).filter(row => ['ADA', 'BEA'].includes(row.querySelector('span')?.textContent));
        return rows.length === 2 && rows.map(row => row.querySelector('small').textContent.split(' · ')[0]);
      });
    }
    const before = await activeDraftDates();
    if (before[0] !== before[1]) throw new Error('The fixture did not place both active patients on the original day');
    const picker = await until('List eligible patients', () => document.querySelector('.opening-patient-menu select'));
    picker.value = 'cy';
    picker.dispatchEvent(new Event('change', { bubbles: true }));
    const guarded = await until('Warn about moving an active draft to another date', () =>
      document.querySelector('.opening-call-impact[data-warning="true"]') && document.querySelector('.opening-call .call-hold'));
    guarded.click();
    if (button('Save appointment') || records().appointments.length) throw new Error('A tap bypassed the assigned-patient safeguard');
    guarded.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: ' ' }));
    await until('Hold for one second', () => guarded.dataset.phase === 'ready');
    guarded.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: ' ' }));
    if (records().appointments.length) throw new Error('Offering the time booked the patient');
    await click('Save the accepted assigned offer', () => button('Save appointment'));
    await until('Book selected patient and activate', () => records().appointments[0]?.patientId === 'cy'
      && records().patients.find(p => p.id === 'cy').status === 'Active');
    await until('Recalculate the unfilled part of the gap', () => document.querySelector('.opening-call h2')?.textContent === 'Remaining openings');
    const after = await activeDraftDates();
    if (after.filter(date => date !== before[0]).length !== 1) throw new Error('The later-day warning did not match the draft after booking');
    await click('Undo accepted booking', () => button('Undo'));
    await until('Restore appointment and patient state', () => records().appointments.length === 0
      && records().patients.find(p => p.id === 'cy').status === 'Assigned');
    callTest.finish('ok');
  }

  async function exercise() {
    if (!records().patientDeclines?.length) {
      await click('Open planning suggestion', () => document.querySelector('a.draft-slot-link[href*="trial-patient"]'));
      await until('Calculate arrow impacts', nextDay);
      const original = selected();
      await click('Open color key', () => button('Color key'));
      await until('Five key entries', () => document.querySelectorAll('dialog[open] li').length === 5);
      document.querySelector('dialog[open] button[aria-label="Close"]').click();
      await click('Browse next day', nextDay);
      await until('Different day selected', () => selected() !== original);
      await click('Return to previous day', previousDay);
      await until('Restore original time', () => selected() === original);
      if (read().revision !== 1) throw new Error('Browsing changed the stored snapshot');
      await click('Record refused time', () => button('Unavailable at this time'));
      await until('Write patient refusal to SQLite', () => records().patientDeclines?.length === 1);
      location.reload();
      return;
    }
    await until('Recalculate after reopening', nextDay);
    const declined = records().patientDeclines[0];
    const slot = document.querySelector('#booking-slot-summary');
    if (slot.querySelector('time').dateTime === declined.date && slot.innerText.includes(declined.start + '–' + declined.end))
      throw new Error('The previously declined appointment was suggested after reload');
    location.hash = '/today';
    await click('Open the same day from Today', () =>
      document.querySelector('details.today-openings a[href*="date=' + declined.date + '"]'));
    await click('Book an available time from the call queue', () => button('Save appointment'));
    await until('Save accepted visit', () => records().appointments.length === 1);
    const visit = records().appointments[0];
    if (visit.patientId !== declined.patientId || (visit.date === declined.date && visit.start < declined.end && visit.end > declined.start))
      throw new Error('Saved the wrong patient or a declined time');
    callTest.finish('ok');
  }
  const run = assignedTrial ? exerciseAssignedOffer : new URLSearchParams(location.search).has('calendar') ? exerciseCalendarOpening : exercise;
  document.addEventListener('DOMContentLoaded', () => run()
    .catch(error => callTest.finish(String(error))), {once: true});
})();
