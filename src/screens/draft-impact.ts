import { formatDate } from '../domain/dates';
import { getLocale } from '../i18n';
import type { PatientDecline } from '../domain/patient-availability';
import type { Slot } from '../domain/model';
import type { CallOffer } from '../domain/call-suggestions';

type Impact = CallOffer['impact'];

function compareImpact(a: Impact, b: Impact) {
  return a.laterDay - b.laterDay || a.unscheduled - b.unscheduled || a.delayed - b.delayed ||
    (a.earlierSameDay + (a.earlierDate ?? 0)) - (b.earlierSameDay + (b.earlierDate ?? 0));
}

export function bestForecastOffer(slots: readonly Slot[], impactFor: (slot: Slot) => Impact | undefined): CallOffer | undefined {
  let pending = false;
  let best: CallOffer | undefined;
  for (const slot of slots) {
    const impact = impactFor(slot);
    if (!impact) { pending = true; continue; }
    if (!impact.delayed && !impact.earlierSameDay && !impact.earlierDate) return { ...slot, impact };
    if (!best || compareImpact(impact, best.impact) < 0) best = { ...slot, impact };
  }
  return pending ? undefined : best;
}

export function draftImpactTone(impact: Impact) {
  if (impact.unscheduled) return 'unscheduled';
  if (impact.laterDate) return 'later-day';
  if (impact.laterSameDay) return 'same-day';
  if (impact.earlierSameDay || impact.earlierDate) return 'earlier';
  return 'unchanged';
}

export function describeDraftImpact(impact: Impact, turkish: boolean) {
  const patients = (count: number) => `${count} active patient${count === 1 ? '' : 's'}`;
  const changes: string[] = [];
  const { unscheduled, laterDate, laterSameDay, earlierSameDay, earlierDate } = impact;
  if (unscheduled) changes.push(turkish
    ? `${unscheduled} aktif hasta için aranan tarihlerde yeni bir taslak saat bulunamaz.`
    : `No replacement draft time is available for ${patients(unscheduled)} within the search period.`);
  if (laterDate) changes.push(turkish
    ? `${laterDate} aktif hastanın taslak randevusu daha sonraki bir güne kayar.`
    : `Draft appointments move to a later day for ${patients(laterDate)}.`);
  if (laterSameDay) changes.push(turkish
    ? `${laterSameDay} aktif hastanın taslak saati aynı gün içinde daha geç bir saate kayar.`
    : `Draft appointments move later on the same day for ${patients(laterSameDay)}.`);
  if (earlierDate) changes.push(turkish
    ? `${earlierDate} aktif hastanın taslak randevusu daha erken bir güne alınır.`
    : `Draft appointments move to an earlier day for ${patients(earlierDate)}.`);
  if (earlierSameDay) changes.push(turkish
    ? `${earlierSameDay} aktif hastanın taslak saati aynı gün içinde öne alınır.`
    : `Draft appointments move earlier on the same day for ${patients(earlierSameDay)}.`);
  if (changes.length) return changes.join(' ');
  return turkish ? 'Diğer aktif hastaların taslak saatleri korunur.' : 'Other active patients keep their draft times.';
}

export function formatDecline(decline: PatientDecline, patientName: string) {
  const date = formatDate(decline.date, { day: 'numeric', month: 'short' });
  const period = decline.start && decline.end ? ', ' + decline.start + '–' + decline.end : '';
  return getLocale() === 'tr' ? `${patientName} · ${date}${period} uygun değil.` : `${patientName} · Unavailable on ${date}${period}.`;
}
