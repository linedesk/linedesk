// A sub page: what used to open as a large dialog over a settings page (Own phone system, Carrier, Add a number,
// Manage a number) opens as a page of its own in the settings area instead (LIN-957, design principles rule 20). It
// takes the place of the section's content (the settings nav stays), starts with a way back to the section it came
// from, and ends with its actions. Same props as `Dialog`, so a dialog becomes a sub page by changing its name. Where
// there is no settings area around it (the onboarding steps, the agent setup page), it is the dialog as before.
import { useT } from '@linedesk/i18n/react'
import {
  Children,
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react'
import { createPortal } from 'react-dom'
import { Dialog, type DialogProps, onSaveKey } from './form.tsx'
import { Button } from './kit.tsx'
import './sub-page.css'

/**
 * The settings area's content column, where sub pages open (SettingsLayout provides it). undefined: no settings area
 * here (the page opens as a dialog); null: the column is not in the page yet (its first render).
 */
export const SubPageHost = createContext<HTMLElement | null | undefined>(undefined)

/**
 * A page's content column that sub pages open in (SettingsLayout's, and pages without one: Contacts, Outbound calls,
 * Integrations): a sub page in it hides the rest of the column while it is open.
 */
export function SubPageArea({ className, children }: { className?: string; children: ReactNode }) {
  const [host, setHost] = useState<HTMLDivElement | null>(null)
  return (
    <div className={className ? `k-subpage-host ${className}` : 'k-subpage-host'} ref={setHost}>
      <SubPageHost.Provider value={host}>{children}</SubPageHost.Provider>
    </div>
  )
}

export type SubPageProps = DialogProps & {
  /** The section the page belongs to and goes back to, e.g. "Phone numbers". */
  back: string
}

export function SubPage(props: SubPageProps) {
  const host = useContext(SubPageHost)
  if (host === null) return null
  if (!host) {
    const { back: _back, ...dialog } = props
    return <Dialog {...dialog} />
  }
  return createPortal(<SubPageBody {...props} />, host)
}

function SubPageBody({ title, description, icon, onClose, footer, onSubmit, back, children }: SubPageProps) {
  const t = useT()
  const titleId = useId()
  const descId = useId()
  const heading = useRef<HTMLHeadingElement>(null)
  const page = useRef<HTMLElement>(null)
  // A new page: it starts at its top, and the focus where the dialog put it (its first field, else its primary button),
  // else on its heading, so typing starts at once and the hidden page's keys never get it.
  useEffect(() => {
    const body = page.current?.querySelector('.k-subpage-body')
    const start =
      body?.querySelector<HTMLElement>(':is(input, textarea):not(:disabled)') ??
      body?.querySelector<HTMLElement>('.k-btn-primary:not(:disabled)') ??
      heading.current
    start?.focus({ preventScroll: true })
    heading.current?.closest('.sl-page')?.scrollIntoView({ block: 'start' })
  }, [])
  function onKey(e: KeyboardEvent) {
    // Esc goes back, as it closed the dialog; not while a field's own popup (a select's list) takes it.
    if (e.key !== 'Escape' || e.defaultPrevented) return
    e.stopPropagation()
    onClose()
  }
  // A step with nothing above its actions (Import contacts before a file is picked): the card is its actions alone.
  const bodyClass = Children.toArray(children).length ? 'k-subpage-body' : 'k-subpage-body is-bare'
  const content: ReactNode = (
    <>
      {children}
      {footer && <footer className="k-subpage-foot">{footer}</footer>}
    </>
  )
  return (
    <section
      ref={page}
      className="k-subpage"
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      onKeyDown={onKey}
      // In React's tree the page may sit inside a page form: its submit must not reach the page's Save.
      onSubmit={e => e.stopPropagation()}
    >
      <Button
        size="sm"
        variant="ghost"
        icon="left"
        className="k-subpage-back"
        title={t('common.action.closeWithKey', { key: 'esc' })}
        onClick={onClose}
      >
        {back}
      </Button>
      <header className="k-subpage-head">
        {icon}
        <div className="k-subpage-title">
          <h2 id={titleId} ref={heading} tabIndex={-1}>
            {title}
          </h2>
          {description && <p id={descId}>{description}</p>}
        </div>
      </header>
      {onSubmit ? (
        <form className={bodyClass} noValidate onSubmit={onSubmit} onKeyDown={e => onSaveKey(e, true)}>
          {content}
        </form>
      ) : (
        <div className={bodyClass}>{content}</div>
      )}
    </section>
  )
}
