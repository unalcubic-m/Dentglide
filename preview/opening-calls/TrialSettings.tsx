import LanguageSelect from '../../src/components/LanguageSelect';
import { ButtonLink, PageHeader } from '../../src/components/ui';
import { t } from '../../src/i18n';
import { bookingAlgorithmSettingsTitle } from '../../src/screens/BookingAlgorithmSettings';

export function TrialSettings() {
  return <>
    <PageHeader title={t('Settings')} back="/work" />
    <div className="setup-panel"><LanguageSelect /></div>
    <ButtonLink to="/data/notifications" secondary>{t('Notifications')}</ButtonLink>
    <ButtonLink to="/data/event-buffer" secondary>{t('Calendar event buffer')}</ButtonLink>
    <ButtonLink to="/data/durations" secondary>{t('Appointment durations')}</ButtonLink>
    <ButtonLink to="/data/appointment-algorithm" secondary>{bookingAlgorithmSettingsTitle()}</ButtonLink>
    <ButtonLink to="/data/availability" secondary>{t('Availability alerts')}</ButtonLink>
  </>;
}
