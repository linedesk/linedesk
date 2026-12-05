// The language in the setup pages' top bar (SetupTopBar.tsx, 2026-12-05): someone who just signed up and got the app in
// the wrong language changes it right there, on every step, without looking for Account › Preferences. The same list
// and the same save as there (LanguageSelect, chooseLocale): saved on the account, so it stays after a reload and on
// other devices. A small select with a globe, the language in its own name; the step's typed input stays, since the
// language changes in place (LocaleRoot re-renders, nothing remounts).
import { type ActiveLocale, isUiLocale, PSEUDO_LOCALE } from '@linedesk/i18n'
import { useLocale, useT } from '@linedesk/i18n/react'
import { activate } from '../i18n/index.tsx'
import { type LanguageChoice, LanguageSelect } from '../i18n/LanguageSelect.tsx'
import { chooseLocale } from '../i18n/user.ts'
import { Toast } from '../shell/Toast.tsx'
import { useToast } from '../shell/useToast.ts'

type Deps = {
  activate: (locale: ActiveLocale, options?: { remember?: boolean }) => Promise<void>
  save: (locale: Exclude<ActiveLocale, typeof PSEUDO_LOCALE>) => Promise<void>
  failed: () => void
}

/**
 * Shows the picked language at once, then saves it on the account; when saving fails the language before comes back
 * and `failed` says so. The pseudo-locale (development only) is for this browser, never saved.
 */
export async function pickSetupLanguage(next: LanguageChoice, before: ActiveLocale, deps: Deps): Promise<void> {
  if (next === PSEUDO_LOCALE) return deps.activate(PSEUDO_LOCALE, { remember: false })
  if (!isUiLocale(next) || next === before) return
  void deps.activate(next)
  try {
    await deps.save(next)
  } catch {
    void deps.activate(before, { remember: before !== PSEUDO_LOCALE })
    deps.failed()
  }
}

export function SetupLanguage() {
  const t = useT()
  const locale = useLocale()
  const toaster = useToast()
  return (
    <div className="ob-lang">
      <LanguageSelect
        value={isUiLocale(locale) || locale === PSEUDO_LOCALE ? locale : 'en'}
        onChange={next =>
          void pickSetupLanguage(next, locale, {
            activate,
            save: chooseLocale,
            failed: () => toaster.show(t('account.language.saveFailed')),
          })
        }
        withAutomatic={false}
        size="sm"
        align="end"
        icon="globe"
      />
      {toaster.toast && <Toast toast={toaster.toast} onUndo={() => {}} />}
    </div>
  )
}
