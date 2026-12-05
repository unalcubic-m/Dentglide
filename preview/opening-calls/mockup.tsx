import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, CalendarBlank, CheckCircle, Clock, Flask, Info, WarningCircle } from '@phosphor-icons/react';
import { HoldButton } from './HoldButton';
import { afterPatientClosed, navigationTargets, restoreNavigation, startOpening, visitPatient, type Screen } from './patient-navigation';
import {
  alternatives, availableTimes, book, date, dayLabel, decline, draft, eligiblePatients, endTime,
  initialPatientId, initialState, newOpening, offerImpact, origin, patients, patientStatus, type ScenarioState,
} from './scenario';
import '../../src/theme.css';
import './mockup.css';

type Demo = { screen: Screen; previous?: Screen; message?: string };
const standaloneKey = 'dentglide-preview-opening-calls-v1';
export const fullCallKey = 'dentglide-preview-opening-calls-full-v1';
const initial: Demo = {
  screen: startOpening(initialState, origin, initialPatientId),
};
const clock = (time: string) => time.replace(':', '.');
const range = (time: string) => `${clock(time)}–${clock(endTime(time))}`;

export function readCallDemo(storageKey: string): Demo {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null') as Demo | null;
    if (saved?.screen && Array.isArray(saved.screen.data?.declines) && Array.isArray(saved.screen.data.bookings)) {
      return { ...saved, screen: restoreNavigation(saved.screen), previous: saved.previous && restoreNavigation(saved.previous) };
    }
  } catch { /* The preview also works with browser storage disabled. */ }
  return initial;
}

type Option = ReturnType<typeof alternatives>[number];
function Impact({ option, heading }: { option?: Option; heading: string }) {
  if (!option) return <div className="call-impact" data-tone="neutral"><Info size={19} aria-hidden />
    <div><strong>Aynı gün başka saat yok</strong><p>Sonradan açılan boşluklar ayrıca değerlendirilir.</p></div></div>;
  const { delayed, laterDay } = option.impact;
  const Icon = laterDay ? WarningCircle : delayed ? Info : CheckCircle;
  return <div className="call-impact" data-tone={laterDay ? 'warning' : delayed ? 'neutral' : 'good'}>
    <Icon size={19} aria-hidden /><div><strong>{heading} · {clock(option.time)}</strong>
      <p>{laterDay
        ? `${laterDay} aktif hastanın taslak randevusu pazartesiye kalır.${delayed > laterDay ? ` ${delayed - laterDay} hasta aynı gün daha geç bir saate kayar.` : ''}`
        : delayed ? `${delayed} aktif hastanın taslak saati aynı gün içinde değişir.`
        : 'Diğer aktif hastaların taslak saatleri gecikmez.'}</p>
    </div>
  </div>;
}

export function CallMockup({ back, entryTime, onScenarioChange }: {
  back?: string; entryTime?: string; onScenarioChange?: (data: ScenarioState) => void;
}) {
  const storageKey = back ? fullCallKey : standaloneKey;
  const [demo, setDemo] = useState<Demo>(() => {
    const saved = readCallDemo(storageKey);
    if (!entryTime || saved.screen.opening === entryTime) return saved;
    return { ...saved, screen: startOpening(saved.screen.data, entryTime, initialPatientId) };
  });
  useEffect(() => {
    try { localStorage.setItem(storageKey, JSON.stringify(demo)); } catch { /* Keep session state in memory. */ }
  }, [demo, storageKey]);
  useEffect(() => { onScenarioChange?.(demo.screen.data); }, [demo.screen.data, onScenarioChange]);
  const { previous, message } = demo;
  const screen = restoreNavigation(demo.screen);
  const { data, opening, offer, patientId, reviewing } = screen;
  const patient = patients.find(item => item.id === patientId);
  const previousOffers = data.declines.flatMap(row =>
    row.patientId === patientId && row.time && row.time !== offer ? [clock(row.time)] : []);
  const choices = eligiblePatients(data, opening);
  const originalBooked = data.bookings.find(item => item.time === opening);
  const remaining = availableTimes(data);
  const nextOffer = patient ? alternatives(data, patient.id, offer)[0] : undefined;
  const currentOption = patient && offer !== opening
    ? alternatives(data, patient.id, opening).find(option => option.time === offer) : undefined;
  const unconfirmedLaterDay = patient?.status === 'Atanan' && !screen.heldForLaterDay && !reviewing
    ? offerImpact(data, patient.id, offer)?.laterDay ?? 0 : 0;
  const drafted = draft(data);
  const targets = navigationTargets(screen);

  function navigate(next: Screen) {
    setDemo({ ...demo, screen: next });
  }
  function record(next: Screen, feedback: string) {
    setDemo({ screen: next, previous: screen, message: feedback });
  }
  function declineOffer(wholeDay: boolean) {
    if (!patient) return;
    const updated = decline(data, patient.id, wholeDay ? null : offer);
    if (wholeDay) {
      record(afterPatientClosed(screen, updated), `${patient.name} için ${dayLabel} uygun değil.`);
    } else {
      record({ ...screen, data: updated, reviewing: true }, `${patient.name} için ${range(offer)} uygun değil.`);
    }
  }
  function confirmBooking() {
    if (!patient) return;
    const updated = book(data, patient.id, offer);
    record(afterPatientClosed(screen, updated), `${patient.name} · ${clock(offer)} randevusu kaydedildi.`);
  }
  function showAlternative(option: Option) {
    const label = `${clock(option.time)} saatini öner`;
    const guarded = patient?.status === 'Atanan' && option.impact.laterDay > 0;
    const select = () => navigate({ ...screen, offer: option.time, reviewing: false, heldForLaterDay: guarded });
    if (guarded) {
      return <HoldButton key={patient.id + option.time} label={label} onConfirm={select} />;
    }
    return <button className="call-secondary" onClick={select}>{label}</button>;
  }

  const Body = back ? 'div' : 'main';
  return <div className={back ? 'call-embedded' : 'call-shell'}>
    {!back && <header className="call-brandbar"><span className="brand"><img className="brand-icon" src="/dentglide-icon.svg" alt="" /><strong>Dentglide</strong></span>
      <small><Flask size={16} aria-hidden /> Önizleme</small></header>}
    <Body className="call-main">
      {back && <a className="back" href={'#' + back}><ArrowLeft aria-hidden />Geri</a>}
      <div className="call-intro"><p><CalendarBlank size={16} aria-hidden /> {dayLabel}</p><h1>Boşluk doldurma</h1></div>
      <div className="call-opening"><Clock size={26} aria-hidden /><div><small>{originalBooked ? 'Doldurulan boşluk' : 'Doldurulacak boşluk'}</small>
        <strong>{range(opening)}</strong></div><span>30 dk</span></div>

      {message && <div className="call-feedback"><p role="status">{message}</p>{previous &&
        <button type="button" onClick={() => setDemo({ screen: previous, message: 'İşlem geri alındı.' })}>Geri al</button>}</div>}

      <section className="call-card" aria-label="Hasta önerileri">
        <header className="call-card-head"><h2>Hasta önerileri</h2>
          {!!choices.length && <label className="call-choice"><span>Listeden seç ▾</span>
            <select aria-label="Listeden hasta seç" value={choices.some(item => item.id === patientId) ? patientId : ''}
              onChange={event => navigate(visitPatient(screen, { id: event.target.value }))}>
              <option value="" disabled>Hasta seçin</option>
              {choices.map(item => <option key={item.id} value={item.id}>{item.name} · {item.status}</option>)}
            </select></label>}</header>
        {originalBooked ? <p>Bu boşluk için randevu kaydedildi.</p>
          : !patient ? <p>Bu boşluk için önerilebilecek başka hasta yok.</p>
          : <>
            <div className="call-person"><span className="call-avatar" aria-hidden>{patient.name.split(' ').map(part => part[0]).slice(0, 2).join('')}</span>
              <div><h3 aria-live="polite" aria-atomic="true">{patient.name}</h3><p>{patient.visit}</p></div>
              <span className="call-status" data-kind={patient.status}>{patient.status}</span></div>
            <div className="call-patient-nav" role="group" aria-label="Bu boşluk için hasta seçimi">
              {(['previous', 'next'] as const).map(direction => {
                const destination = targets[direction];
                const label = direction === 'previous' ? 'Önceki hasta' : 'Sonraki hasta';
                const name = patients.find(row => row.id === destination?.id)?.name;
                const Icon = direction === 'previous' ? ArrowLeft : ArrowRight;
                return <button type="button" key={direction} aria-label={label}
                  aria-describedby={name ? 'call-to-' + direction : undefined} disabled={!destination}
                  onClick={() => destination && navigate(visitPatient(screen, destination))}>
                  <Icon size={17} aria-hidden /><span>{label}{name && <small id={'call-to-' + direction}>{name}</small>}</span>
                </button>;
              })}
            </div>
            {!!previousOffers.length && <small>Bugün uygun olmayan saatler: {previousOffers.join(', ')}</small>}
            <div className="call-offer"><small>{reviewing ? 'Uygun olmayan son teklif' : 'Hastaya teklif edilen saat'}</small><strong>{range(offer)}</strong></div>
            <Impact option={reviewing || !currentOption ? nextOffer : currentOption}
              heading={reviewing ? 'Aynı gün alternatif saat' : currentOption ? 'Bu teklifin taslağa etkisi' : 'İlk saat uymazsa'} />
            <div className="call-actions" data-reviewing={reviewing}>
              {reviewing
                ? nextOffer && showAlternative(nextOffer)
                : <>{unconfirmedLaterDay > 0
                  ? <HoldButton key={patient.id + opening} label="Randevuyu kaydet" fullWidth
                    reason={`${unconfirmedLaterDay} aktif hasta pazartesiye kalır.`} onConfirm={confirmBooking} />
                  : <button className="call-primary" onClick={confirmBooking}>Randevuyu kaydet</button>}
                  <button className="call-secondary" onClick={() => declineOffer(false)}>Bu saat uygun değil</button></>}
              <button className="call-secondary" onClick={() => declineOffer(true)}>O gün uygun değil</button>
            </div>
          </>}
      </section>
      {back && data.bookings.length > 0 && <a className="button secondary" href={'#/calendar?date=' + date}><CalendarBlank aria-hidden />Takvimde gör</a>}

      <details className="call-tools"><summary>Taslak takvim</summary>
        {drafted.map(row => <div className="call-row" key={row.patientId}>
          <span>{patients.find(item => item.id === row.patientId)?.name}</span><small>{row.date === date ? 'Cuma' : 'Pazartesi'} · {clock(row.time)}</small></div>)}
      </details>
      <details className="call-tools"><summary>Önizleme seçenekleri</summary>
        <p>Bu örnekteki hastalar ve randevular kurgusaldır.</p>
        {remaining.length > 0 && <label className="call-row">Boşluk seç
          <select aria-label="Boşluk seç" value={remaining.includes(opening) ? opening : ''}
            onChange={event => navigate(startOpening(data, event.target.value))}>
            <option value="" disabled>Seçin</option>{remaining.map(time => <option key={time} value={time}>{range(time)}</option>)}
          </select></label>}
        {!data.extraOpening && <button onClick={() => {
          const updated = { ...data, extraOpening: true };
          record(startOpening(updated, newOpening), `${clock(newOpening)} için yeni bir boşluk açıldı.`);
        }}>{clock(newOpening)} boşluğu aç</button>}
        {data.bookings.map(row => <div className="call-row" key={row.patientId}>
          <span>{patients.find(item => item.id === row.patientId)?.name}</span>
          <small>{patientStatus(data, row.patientId)} · {clock(row.time)}</small></div>)}
        <button onClick={() => setDemo(initial)}>Örneği baştan dene</button>
      </details>
    </Body>
  </div>;
}
