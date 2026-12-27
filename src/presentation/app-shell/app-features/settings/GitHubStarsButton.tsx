import { Button } from '@animate-ui/react/primitives/buttons/button'
import {
  GithubStars,
  GithubStarsIcon,
  GithubStarsLogo,
  GithubStarsNumber,
  GithubStarsParticles
} from '@animate-ui/react/primitives/github-stars'
import { ReducedMotionContext } from '@animate-ui/react/utils/motion'
import { StarIcon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import type { ComponentProps } from 'react'
import { SettingsQuery, useSettingsQuery } from './SettingsQuery'

import { applicationRepository } from '../../../../platform/ipc/applicationRepositoryChannels'
import { useI18n } from '../../../i18n/useI18n'
import { TooltipLabel } from '../../../shared/components/Tooltip'
import { usePrefersReducedMotion } from '../../../shared/hooks/usePrefersReducedMotion'

const repositoryStars = new WeakMap<() => Promise<number>, SettingsQuery<number | null>>()
const unavailable = new SettingsQuery<number | null>(async () => null)

function starsFor(query: (() => Promise<number>) | undefined) {
  if (!query) return unavailable
  let stars = repositoryStars.get(query)
  if (!stars) {
    stars = new SettingsQuery(async () => {
      const result = await query()
      return Number.isSafeInteger(result) && result >= 0 ? result : null
    })
    repositoryStars.set(query, stars)
  }
  return stars
}

export function GitHubStarsButton() {
  const { t } = useI18n()
  const query = window.cleancode?.getApplicationRepositoryStars
  const state = useSettingsQuery(starsFor(query), Boolean(query))
  const reducedMotion = usePrefersReducedMotion()
  const count = state.status === 'ready' ? (state.data ?? null) : null

  const label =
    count === null ? t('settings.about.githubStar') : t('settings.about.githubStars', { count })
  // Keep the link and press primitive mounted while only its count content changes.
  // Number, fill, particles and press spring run in the upstream package.
  const button = (
    <Button asChild data-slot="github-stars-button">
      <a
        className="github-stars-button"
        href={`https://github.com/${applicationRepository}`}
        target="_blank"
        rel="noreferrer"
        aria-label={label}
        aria-busy={Boolean(query) && state.status === 'loading'}
      >
        <GithubStarsLogo width={16} height={16} aria-hidden="true" />
        {count === null ? (
          <>
            <span>{t('settings.about.githubStarFallback')}</span>
            <Star className="github-stars-button__star" />
          </>
        ) : (
          <GithubStars asChild value={count}>
            <span className="github-stars-button__content" aria-hidden="true">
              <GithubStarsNumber className="github-stars-button__number" />
              <GithubStarsParticles className="github-stars-button__particles">
                <GithubStarsIcon
                  icon={Star}
                  className="github-stars-button__star"
                  color="var(--cc-github-star)"
                />
              </GithubStarsParticles>
            </span>
          </GithubStars>
        )}
      </a>
    </Button>
  )
  return (
    <ReducedMotionContext value={reducedMotion ? 'always' : 'never'}>
      <TooltipLabel content={label}>{button}</TooltipLabel>
    </ReducedMotionContext>
  )
}

function Star(props: Omit<ComponentProps<typeof HugeiconsIcon>, 'icon'>) {
  return <HugeiconsIcon icon={StarIcon} size={18} strokeWidth={2} {...props} />
}
