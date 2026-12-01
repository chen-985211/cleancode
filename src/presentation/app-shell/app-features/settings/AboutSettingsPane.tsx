import packageJson from '../../../../../package.json'
import { useI18n } from '../../../i18n/useI18n'
import { GitHubStarsButton } from './GitHubStarsButton'
import { ApplicationUpdateAbout } from '../updates/ApplicationUpdateAbout'

export function AboutSettingsPane() {
  const { t } = useI18n()

  return (
    <section className="about-settings-pane" aria-label={t('settings.about.title')}>
      <div className="about-settings-product">
        <img
          className="about-settings-product__icon"
          src={`${import.meta.env.BASE_URL}app-icon.svg`}
          width={104}
          height={104}
          alt=""
        />
        <h2>{packageJson.productName}</h2>
        <div className="about-settings-version">
          <dl>
            <dt>{t('settings.about.version')}</dt>
            <dd>{packageJson.version}</dd>
          </dl>
          <ApplicationUpdateAbout />
        </div>
        <GitHubStarsButton />
      </div>
    </section>
  )
}
