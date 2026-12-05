import { useCallback, useMemo, useState, type ComponentType } from 'react';
import { useBalancedDraft, type AdjustDraft, type BalancedDraftState } from '../components/useBalancedDraft';
import { getLocale, t } from '../i18n';
import { AppointmentForm, type AppointmentFormProps, type BookingNavigationProps, type BookingTimePanelProps, type OpeningDurationChoiceProps } from './Appointment';
import { DraftStatus } from './BalancedDraft';
import type { BookingAlgorithm } from '../domain/model';
import { bookingAlgorithmLabel } from './BookingAlgorithmSettings';
import PatientCallPanel from './PatientCallPanel';
import PatientTimeNavigation from './PatientTimeNavigation';
import { OpeningPatients } from './OpeningPatients';

function OpeningDurationChoice({ estimate, minutes, applied, available, busy, onUse }: OpeningDurationChoiceProps) {
  const tr = getLocale() === 'tr';
  const source = estimate.source === 'saved'
    ? tr ? 'Kayıtlı seans süresi' : 'Saved session duration'
    : tr ? 'Varsayılan seans süresi' : 'Default session duration';
  return <div className="slot-feedback" role="status">
    <p>{source} · {estimate.durationMinutes} {tr ? 'dk' : 'min'}</p>
    {applied && available ? <p>{tr ? `Bu randevu için ${minutes} dk seçildi.` : `${minutes} min selected for this appointment.`}</p>
      : !available && !busy ? <p>{t('This opening is no longer available. Use Change time to find another time on this date.')}</p>
      : <button type="button" className="button secondary" disabled={busy || !available} onClick={onUse}>
        {tr ? `Bu randevu için ${minutes} dk kullan` : `Use ${minutes} min for this appointment`}
      </button>}
  </div>;
}

const openingTools = { Patients: OpeningPatients, DurationChoice: OpeningDurationChoice };

export type AppointmentPlanningTools = {
  adjustDraft?: AdjustDraft;
  TimePanel: ComponentType<BookingTimePanelProps & { draft: BalancedDraftState; save: AppointmentFormProps['save'] }>;
  Navigation?: ComponentType<BookingNavigationProps & { draft: BalancedDraftState }>;
};

export const patientCallPlanningTools: AppointmentPlanningTools = {
  TimePanel: PatientCallPanel, Navigation: PatientTimeNavigation,
};

export function PlannedAppointmentForm({ algorithm, draft, planningTools, ...props }: AppointmentFormProps & {
  algorithm: BookingAlgorithm; draft: BalancedDraftState; planningTools?: AppointmentPlanningTools;
}) {
  const turkish = getLocale() === 'tr';
  const [request, setRequest] = useState<{ id: string; minutes: number }>();
  const estimates = useMemo(() => request && { [request.id]: { minutes: request.minutes } }, [request]);
  const revised = useBalancedDraft(props.records, props.now, props.calendarAccess, algorithm === 'balanced' && !!request, estimates, props.useDurationDefaults, planningTools?.adjustDraft);
  const requestDuration = useCallback((id: string, minutes?: number) => {
    setRequest(previous => {
      if (!id || minutes === undefined) return undefined;
      return previous?.id === id && previous.minutes === minutes ? previous : { id, minutes };
    });
  }, []);
  function forPatient(patientId: string, length?: number) {
    if (!patientId) return { notice: <p className="form-hint" role="status">{turkish
      ? 'Taslak saatini görmek için hasta seçin.' : 'Choose a patient to see their draft time.'}</p> };
    if (length !== undefined && (request?.id !== patientId || request.minutes !== length)) {
      return { notice: <p className="form-hint" role="status">{t('Calculating the balanced draft…')}</p> };
    }
    const chosenDraft = length === undefined ? draft : revised;
    if (chosenDraft.status !== 'ready') return { notice: <DraftStatus draft={chosenDraft} /> };
    const slot = chosenDraft.plan?.entries.find(entry => entry.patient.id === patientId)?.suggestion;
    if (!slot) return { notice: <p className="form-hint" role="status">{t('No suitable draft slot')}. {turkish
      ? 'Saati elle seçebilirsiniz.' : 'You can choose a time manually.'}</p> };
    return { slot };
  }
  function draftFor(patientId: string, duration: number) {
    return request?.id === patientId && request.minutes === duration ? revised : draft;
  }
  const Navigation = planningTools?.Navigation;
  return <AppointmentForm {...props}
    openingTools={openingTools} protectAssignedBookings={planningTools === patientCallPlanningTools}
    renderTimePanel={planningTools && (panel => <planningTools.TimePanel key={panel.patientId} {...panel} save={props.save}
      draft={draftFor(panel.patientId, panel.duration)} />)}
    renderNavigation={Navigation && (nav => <Navigation key={nav.patientId + ':' + nav.duration} {...nav}
      draft={draftFor(nav.patientId, nav.duration)} />)}
    selectedRange={props.fromBalancedDraft ? undefined : props.selectedRange}
    selectedDate={props.fromBalancedDraft ? undefined : props.selectedDate}
    suggestionPolicy={{ heading: bookingAlgorithmLabel(algorithm), preferFirst: algorithm === 'first',
      forPatient: algorithm === 'balanced' ? forPatient : undefined,
      requestDuration: algorithm === 'balanced' ? requestDuration : undefined }} />;
}
