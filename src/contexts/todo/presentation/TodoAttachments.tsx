import { GlobeSimpleIcon } from '@phosphor-icons/react/dist/csr/GlobeSimple'
import { CheckIcon } from '@phosphor-icons/react/dist/csr/Check'
import { PencilSimpleIcon } from '@phosphor-icons/react/dist/csr/PencilSimple'
import { XIcon } from '@phosphor-icons/react/dist/csr/X'
import { useId, useLayoutEffect, useRef, useState } from 'react'
import { TodoImageGallery } from './TodoImageGallery'
import { useI18n } from '../../../presentation/i18n/useI18n'
import { GitHubMarkIcon } from '../../../presentation/shared/components/GitHubMarkIcon'
import { httpLink, type TodoDraft } from '../domain/ProjectTodoList'
import type { TodoSession } from './TodoSession'

export function TodoAttachments({
  item,
  session,
  expanded,
  editing,
  onChange
}: {
  item: TodoDraft
  session: TodoSession
  expanded: boolean
  editing: boolean
  onChange: (item: TodoDraft) => void
}) {
  const { t } = useI18n()
  const [editUrl, setEditUrl] = useState<string | null>(null)
  const restore = useRef<string | null>(null)
  const attachments = useRef<HTMLDivElement>(null)
  if (!expanded && editUrl !== null) setEditUrl(null)
  useLayoutEffect(() => {
    if (expanded && restore.current) {
      const edit = Array.from(
        attachments.current?.querySelectorAll<HTMLButtonElement>('[data-edit-link]') ?? []
      ).find((button) => button.dataset.editLink === restore.current)
      edit?.focus({ preventScroll: true })
    }
    restore.current = null
  }, [expanded, editUrl, item.links])
  if (!item.images.length && !item.links.length) return null

  return (
    <div className="todo-attachments" ref={attachments}>
      {item.images.length > 0 && (
        <TodoImageGallery
          ids={item.images}
          session={session}
          expanded={expanded}
          onRemove={
            editing
              ? (id) => onChange({ ...item, images: item.images.filter((v) => v !== id) })
              : undefined
          }
        />
      )}
      {item.links.map((link) => {
        const url = new URL(link)
        if (expanded && editUrl === link)
          return (
            <LinkEditor
              key={link}
              url={link}
              onDismiss={(returnFocus) => {
                restore.current = returnFocus ? link : null
                setEditUrl(null)
              }}
              onSave={(value) => {
                restore.current = value
                setEditUrl(null)
                if (value !== link)
                  onChange({
                    ...item,
                    links: [...new Set(item.links.map((old) => (old === link ? value : old)))]
                  })
              }}
            />
          )
        return (
          <div className="todo-link-row" key={link}>
            <a
              href={link}
              target="_blank"
              rel="noreferrer"
              aria-label={link}
              title={link}
              draggable
              data-todo-link={link}
              onClick={(event) => event.stopPropagation()}
            >
              <SiteIcon hostname={url.hostname} />
              <span className="todo-link-address">{url.host}</span>
            </a>
            <button
              className="todo-link-edit"
              type="button"
              data-edit-link={link}
              aria-label={t('todo.editLink')}
              aria-description={link}
              title={t('todo.editLink')}
              onClick={() => setEditUrl(link)}
            >
              <PencilSimpleIcon aria-hidden="true" size={14} />
            </button>
            {editing && (
              <button
                className="todo-asset-remove"
                type="button"
                aria-label={t('todo.removeLink')}
                onClick={() => onChange({ ...item, links: item.links.filter((v) => v !== link) })}
              >
                <XIcon aria-hidden="true" size={12} />
              </button>
            )}
          </div>
        )
      })}
    </div>
  )
}

function LinkEditor({
  url,
  onSave,
  onDismiss
}: {
  url: string
  onSave: (url: string) => void
  onDismiss: (returnFocus: boolean) => void
}) {
  const { t } = useI18n()
  const [value, setValue] = useState(url)
  const [invalid, setInvalid] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const errorId = useId()
  useLayoutEffect(() => {
    input.current?.focus({ preventScroll: true })
    input.current?.select()
  }, [])
  function save() {
    const next = httpLink(value.trim())
    if (next) onSave(next)
    else {
      setInvalid(true)
      input.current?.focus()
    }
  }
  return (
    <div
      className="todo-link-editor"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) onDismiss(false)
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' && event.key !== 'Enter') return
        event.stopPropagation()
        if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
        event.preventDefault()
        if (event.key === 'Escape') onDismiss(true)
        else save()
      }}
    >
      <input
        ref={input}
        type="url"
        aria-label={t('todo.linkAddress')}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? errorId : undefined}
        value={value}
        onChange={(e) => {
          setValue(e.target.value)
          setInvalid(false)
        }}
      />
      <button
        type="button"
        aria-label={t('todo.saveLink')}
        title={t('todo.saveLink')}
        onClick={save}
      >
        <CheckIcon aria-hidden="true" size={15} />
      </button>
      {invalid && (
        <span role="alert" id={errorId}>
          {t('todo.invalidLink')}
        </span>
      )}
    </div>
  )
}

function SiteIcon({ hostname }: { hostname: string }) {
  const site = hostname.replace(/^www\./, '').replace(/\.$/, '')
  const isGitHub = site === 'github.com' || site.endsWith('.github.com')
  const initial = site.match(/^[a-z]/i)?.[0].toUpperCase()
  return (
    <span className="todo-link-icon" aria-hidden="true">
      {isGitHub ? <GitHubMarkIcon size={14} /> : (initial ?? <GlobeSimpleIcon size={13} />)}
    </span>
  )
}
