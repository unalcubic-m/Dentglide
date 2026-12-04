import type { CallOffer } from './patient-call-model';

type Impact = CallOffer['impact'];

export function draftImpactTone(impact: Impact) {
  if (impact.unscheduled) return 'unscheduled';
  if (impact.laterDate) return 'later-day';
  if (impact.laterSameDay) return 'same-day';
  if (impact.earlierSameDay) return 'earlier';
  return 'unchanged';
}

export function describeDraftImpact(impact: Impact, turkish: boolean) {
  const patients = (count: number) => `${count} active patient${count === 1 ? '' : 's'}`;
  const changes: string[] = [];
  const { unscheduled, laterDate, laterSameDay, earlierSameDay } = impact;
  if (unscheduled) changes.push(turkish
    ? `${unscheduled} aktif hasta için aranan tarihlerde yeni bir taslak saat bulunamaz.`
    : `No replacement draft time is available for ${patients(unscheduled)} within the search period.`);
  if (laterDate) changes.push(turkish
    ? `${laterDate} aktif hastanın taslak randevusu daha sonraki bir güne kayar.`
    : `Draft appointments move to a later day for ${patients(laterDate)}.`);
  if (laterSameDay) changes.push(turkish
    ? `${laterSameDay} aktif hastanın taslak saati aynı gün içinde daha geç bir saate kayar.`
    : `Draft appointments move later on the same day for ${patients(laterSameDay)}.`);
  if (earlierSameDay) changes.push(turkish
    ? `${earlierSameDay} aktif hastanın taslak saati aynı gün içinde öne alınır.`
    : `Draft appointments move earlier on the same day for ${patients(earlierSameDay)}.`);
  if (changes.length) return changes.join(' ');
  return turkish ? 'Diğer aktif hastaların taslak saatleri korunur.' : 'Other active patients keep their draft times.';
}
